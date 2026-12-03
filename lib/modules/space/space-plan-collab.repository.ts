/**
 * 计划结构化数据访问（P1a：天 / 块 / 块级照片 / Yjs 文档 / 事件 / 在线状态）。
 *
 * 与 `space-plan.repository.ts` 分工：
 *   · space-plan.repository：计划本体（标题/日期/预算/tasks/转换）—— 保持原样，只做加法；
 *   · 本文件：结构化行程 + 协同侧的读写，全部「数据变更 + 事件追加」放在**同一个事务**里，
 *     保证「数据落库 = 广播发生」（docs/plan-p1-collab-spec.md §1/§4）。
 *
 * 关键约定：
 *   · 行级 version 乐观锁：块级 PATCH/DELETE 传 version，WHERE 里带上它 → count=0 即冲突（service 转 409）；
 *   · toggle 是 CAS（只比较 done），不覆盖别人改的 title/时间，也不会因为并发 toggle 丢状态；
 *   · 时间用「墙上时间」：'YYYY-MM-DDTHH:mm' → Date.UTC(...) 落库，读回 toISOString，前端用 getUTC* 渲染
 *     （与 Travel ItineraryItem 的历史约定一致，见 tests/unit/travel-itinerary-time-tz.test.ts）；
 *   · JSON 列（planMeta/事件 payload）走自研适配器 jsonStrings=true，读出可能是字符串 → 容错解析。
 */
import { Prisma } from '@prisma/client'
import { prisma } from '../../db'
import {
  buildPlanUpdateData,
  type PlanMeta,
  type UpdatePlanPatch,
} from './space-plan.repository'
import type { PlanEngineDay, PlanEngineItem, PlanEngineItinerary, PlanItemKind } from './plan-engine'
import {
  detailKey,
  normalizePlanItemDetail,
  type PlanItemDetail,
} from './plan-item-detail.types'

/** 单计划事件一次最多回放多少条（前端 SSE 断线补播的批大小） */
export const PLAN_EVENT_PAGE_MAX = 200
/** 在线状态过期时间（与实时服务 15s 心跳 / 45s 过期一致） */
export const PRESENCE_TTL_SECONDS = 45
/** Yjs 快照体积上限（防大包 DoS；文档正常在几十 KB 以内，与实时服务单帧 4MB 对齐） */
export const DOC_STATE_MAX_BYTES = 4 * 1024 * 1024

// ============================================================
// 记录类型（API 序列化后的形状）
// ============================================================

export interface SpacePlanItemRecord {
  id: number
  dayId: number
  kind: PlanItemKind
  /** ISO 字符串（UTC 字段即墙上时间） */
  startAt: string | null
  endAt: string | null
  title: string
  place: string | null
  /** 地图选点坐标（GCJ-02）；null = 没有坐标，按 place 文本兜底 */
  lat: number | null
  lng: number | null
  /** 金额用分 */
  costCents: number | null
  note: string | null
  /** 交通 / 票务明细（SpacePlanItem.detail JSON；老数据为 null） */
  detail: PlanItemDetail | null
  done: boolean
  doneBy: string | null
  sortOrder: number
  version: number
  updatedBy: string | null
  updatedAt: string
  mediaIds: number[]
}

export interface SpacePlanDayRecord {
  id: number
  planId: number
  /** 'YYYY-MM-DD' */
  date: string | null
  title: string | null
  theme: string | null
  summary: string | null
  sortOrder: number
  version: number
  updatedBy: string | null
  updatedAt: string
  items: SpacePlanItemRecord[]
}

export interface SpacePlanPresenceRecord {
  userId: number
  username: string
  nickname: string | null
  editingItemId: number | null
  cursor: number | null
  lastSeenAt: string
}

export interface SpacePlanDocRecord {
  state: Buffer | null
  revision: number
  lastEvent: number
}

export interface PlanItemEventPayload {
  id: number
  dayId: number
  version: number
  [key: string]: unknown
}

/** 跨天/排序的结果：块的最新行 + 受影响天的最新行（客户端据此校正本地顺序） */
export interface PlanItemMoveResult {
  item: SpacePlanItemRecord | null
  eventId: number | null
  moved: boolean
  /** 源天与目标天（去重）的最新完整行，含块与新的 sortOrder/version */
  days: SpacePlanDayRecord[]
}

/** 旧计划补骨架的结果（regenerate 用：只补空，不覆盖已排好的天） */
export interface PlanSkeletonFillResult {
  days: SpacePlanDayRecord[]
  /** 新插入的天数 */
  createdDays: number
  /** 已有但一条块都没有的「空天」，被补上骨架的条数 */
  filledDays: number
  /** 已经有块、被跳过的天数（不覆盖） */
  skippedDays: number
  /** 实际写入的块数 */
  createdItems: number
  eventId: number | null
  /** 是否因为超过引擎单次上限而只生成了前 N 天 */
  truncated: boolean
}

// ============================================================
// 墙上时间工具（纯函数，可单测）
// ============================================================

const WALL_CLOCK_TAIL = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/

/** 'YYYY-MM-DDTHH:mm'（墙上时间）→ Date（UTC 字段 = 墙上时间）；也接受 ISO；非法返回 null */
export function wallClockToDate(value: string | null | undefined): Date | null {
  if (!value) return null
  const text = String(value).trim()
  const match = WALL_CLOCK_TAIL.exec(text)
  if (match) {
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5])))
    return Number.isNaN(date.getTime()) ? null : date
  }
  const parsed = new Date(text)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

/** Date → ISO（null 透传） */
export function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/**
 * 'YYYY-MM-DD' → Date，用于 @db.Date（纯日历日，无时区语义）。
 *
 * 用**本地 0 点**构造，和读回时用本地字段取值配套：
 *   MySQL DATE 无时区，mysql2 会把 '2026-12-06' 解析成「本地 2026-12-06 00:00」，
 *   写的时候也按本地字段格式化成 '2026-12-06' —— 两端都用本地日历日，
 *   容器 TZ=UTC 与开发机 TZ=+08 结果一致（UTC+8 下如果用 Date.UTC 构造会整体差一天）。
 */
export function ymdToDate(value: string | null | undefined): Date | null {
  if (!value) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value).trim())
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return Number.isNaN(date.getTime()) ? null : date
}

/** @db.Date 读回 → 'YYYY-MM-DD'（用本地字段，与 ymdToDate 的本地 0 点配套） */
export function dayDateToYmd(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** Date → 'YYYY-MM-DD'（用 getUTC*；用于 Timestamp 类字段，如计划的 startDate 由 ISO 日期解析而来） */
export function dateToYmd(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function asInt(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? Math.trunc(n) : null
}

function asText(value: unknown, max: number): string | null {
  if (value === null || value === undefined) return null
  const text = String(value).trim()
  return text ? text.slice(0, max) : null
}

// ============================================================
// 行 → 记录
// ============================================================

const ITEM_SELECT = {
  id: true,
  dayId: true,
  kind: true,
  startAt: true,
  endAt: true,
  title: true,
  place: true,
  lat: true,
  lng: true,
  costCents: true,
  note: true,
  detail: true,
  done: true,
  doneBy: true,
  sortOrder: true,
  version: true,
  updatedBy: true,
  updatedAt: true,
  media: { select: { mediaId: true, sortOrder: true }, orderBy: { sortOrder: 'asc' } },
} satisfies Prisma.SpacePlanItemSelect

type ItemRow = Prisma.SpacePlanItemGetPayload<{ select: typeof ITEM_SELECT }>

const DAY_SELECT = {
  id: true,
  planId: true,
  date: true,
  title: true,
  theme: true,
  summary: true,
  sortOrder: true,
  version: true,
  updatedBy: true,
  updatedAt: true,
  items: { select: ITEM_SELECT, orderBy: { sortOrder: 'asc' } },
} satisfies Prisma.SpacePlanDaySelect

type DayRow = Prisma.SpacePlanDayGetPayload<{ select: typeof DAY_SELECT }>

function serializeItem(row: ItemRow): SpacePlanItemRecord {
  return {
    id: row.id,
    dayId: row.dayId,
    kind: (row.kind ?? 'SPOT') as PlanItemKind,
    startAt: toIsoOrNull(row.startAt),
    endAt: toIsoOrNull(row.endAt),
    title: row.title,
    place: row.place ?? null,
    lat: row.lat ?? null,
    lng: row.lng ?? null,
    costCents: row.costCents ?? null,
    note: row.note ?? null,
    detail: normalizePlanItemDetail(row.detail),
    done: row.done === true,
    doneBy: row.doneBy ?? null,
    sortOrder: row.sortOrder,
    version: row.version ?? 0,
    updatedBy: row.updatedBy ?? null,
    updatedAt: new Date(row.updatedAt).toISOString(),
    mediaIds: row.media.map((m) => m.mediaId),
  }
}

function serializeDay(row: DayRow): SpacePlanDayRecord {
  return {
    id: row.id,
    planId: row.planId,
    date: dayDateToYmd(row.date),
    title: row.title ?? null,
    theme: row.theme ?? null,
    summary: row.summary ?? null,
    sortOrder: row.sortOrder,
    version: row.version ?? 0,
    updatedBy: row.updatedBy ?? null,
    updatedAt: new Date(row.updatedAt).toISOString(),
    items: row.items.map(serializeItem),
  }
}

// ============================================================
// 入参类型
// ============================================================

export interface ItemCreateData {
  dayId: number
  kind: PlanItemKind
  startAt: Date | null
  endAt: Date | null
  title: string
  place: string | null
  lat?: number | null
  lng?: number | null
  costCents: number | null
  note: string | null
  /** 交通 / 票务明细（null = 清空；undefined = 不写） */
  detail?: PlanItemDetail | null
  done?: boolean
  mediaIds?: number[]
}

export interface ItemUpdateData {
  title?: string
  kind?: PlanItemKind
  startAt?: Date | null
  endAt?: Date | null
  place?: string | null
  lat?: number | null
  lng?: number | null
  costCents?: number | null
  note?: string | null
  detail?: PlanItemDetail | null
  done?: boolean
  mediaIds?: number[]
}

export interface PresenceInput {
  userId: number
  username: string
  nickname?: string | null
  editingItemId?: number | null
  cursor?: number | null
}

/** 内部 plan-doc 端点收到的物化行（id/dayId 是 Yjs 里的字符串，可能是临时 id） */
export interface MaterializedDayInput {
  id?: string | null
  date?: string | null
  title?: string | null
  theme?: string | null
  summary?: string | null
}

export interface MaterializedItemInput {
  id?: string | null
  dayId?: string | null
  kind?: string | null
  startAt?: string | null
  endAt?: string | null
  title?: string | null
  place?: string | null
  lat?: number | null
  lng?: number | null
  costCents?: number | null
  note?: string | null
  /** 交通票务明细：JSON 值或 JSON 字符串（Yjs 里按字符串存，兼容老客户端缺省） */
  detail?: unknown
  done?: boolean | null
  doneBy?: string | null
  sortOrder?: number | null
  mediaIds?: number[] | null
}

export interface PlanDocSyncInput {
  planId: number
  /** base64(Y.encodeStateAsUpdate(doc)) */
  yjsState: string
  materialized: {
    days?: MaterializedDayInput[]
    items?: MaterializedItemInput[]
    meta?: PlanMeta | null
  }
  presence?: PresenceInput[]
  source?: string | null
  clientId?: string | null
  sentAt?: string | null
  /** 非实时服务调用时作为事件 actor（内部端点固定 'collab'） */
  actor?: string
}

export interface PlanDocSyncResult {
  revision: number
  eventId: number
  lastEventId: number
  idempotent: boolean
  idMap: { days: Record<string, number>; items: Record<string, number> }
}

// ============================================================
// Repository
// ============================================================

export class PrismaSpacePlanCollabRepository {
  // ---------- 读 ----------

  async findDays(planId: number): Promise<SpacePlanDayRecord[]> {
    const rows = await prisma.spacePlanDay.findMany({
      where: { planId },
      orderBy: { sortOrder: 'asc' },
      select: DAY_SELECT,
    })
    return rows.map(serializeDay)
  }

  async findItem(itemId: number): Promise<SpacePlanItemRecord | null> {
    const row = await prisma.spacePlanItem.findUnique({ where: { id: itemId }, select: ITEM_SELECT })
    return row ? serializeItem(row) : null
  }

  /** 块 + 所属计划 id（做跨空间/跨计划判权；不存在返回 null） */
  async findItemWithPlan(itemId: number): Promise<{ item: SpacePlanItemRecord; planId: number } | null> {
    const row = await prisma.spacePlanItem.findUnique({
      where: { id: itemId },
      select: { ...ITEM_SELECT, day: { select: { planId: true } } },
    })
    if (!row) return null
    const { day, ...rest } = row
    return { item: serializeItem(rest as ItemRow), planId: day.planId }
  }

  async findDayWithPlan(dayId: number): Promise<{ id: number; planId: number } | null> {
    return prisma.spacePlanDay.findUnique({ where: { id: dayId }, select: { id: true, planId: true } })
  }

  async lastEventId(planId: number): Promise<number> {
    const result = await prisma.spacePlanEvent.aggregate({ where: { planId }, _max: { id: true } })
    return result._max.id ?? 0
  }

  async listPresence(planId: number): Promise<SpacePlanPresenceRecord[]> {
    const cutoff = new Date(Date.now() - PRESENCE_TTL_SECONDS * 1000)
    const rows = await prisma.spacePlanPresence.findMany({
      where: { planId, lastSeenAt: { gte: cutoff } },
      orderBy: { lastSeenAt: 'asc' },
    })
    return rows.map((row) => ({
      userId: row.userId,
      username: row.username,
      nickname: row.nickname ?? null,
      editingItemId: row.editingItemId ?? null,
      cursor: row.cursor ?? null,
      lastSeenAt: new Date(row.lastSeenAt).toISOString(),
    }))
  }

  async getDoc(planId: number): Promise<SpacePlanDocRecord | null> {
    const row = await prisma.spacePlanDoc.findUnique({
      where: { planId },
      select: { state: true, revision: true, lastEvent: true },
    })
    if (!row) return null
    const state = row.state ? Buffer.from(row.state) : null
    return { state, revision: row.revision ?? 0, lastEvent: row.lastEvent ?? 0 }
  }

  async listEvents(planId: number, since: number, limit = PLAN_EVENT_PAGE_MAX): Promise<
    Array<{ id: number; planId: number; actor: string; action: string; payload: unknown; createdAt: string }>
  > {
    const take = Math.min(Math.max(limit, 1), PLAN_EVENT_PAGE_MAX)
    const rows = await prisma.spacePlanEvent.findMany({
      where: { planId, id: { gt: since } },
      orderBy: { id: 'asc' },
      take,
      select: { id: true, planId: true, actor: true, action: true, payload: true, createdAt: true },
    })
    return rows.map((row) => ({
      id: row.id,
      planId: row.planId,
      actor: row.actor,
      action: row.action,
      // 适配器 jsonStrings=true：payload 可能是字符串，这里统一成对象（前端不用再判断）
      payload: parseJsonValue(row.payload),
      createdAt: new Date(row.createdAt).toISOString(),
    }))
  }

  // ---------- 事件 ----------

  /** 追加事件（调用方负责放进事务；返回事件 id = 广播游标） */
  async appendEvent(
    tx: Prisma.TransactionClient,
    planId: number,
    actor: string,
    action: string,
    payload: unknown,
  ): Promise<number> {
    const row = await tx.spacePlanEvent.create({
      data: {
        planId,
        actor: actor.slice(0, 255),
        action: action.slice(0, 40),
        payload: (payload ?? {}) as Prisma.InputJsonValue,
      },
      select: { id: true },
    })
    return row.id
  }

  // ---------- 计划级（version 乐观锁） ----------

  /**
   * 计划级字段更新（数据 + 事件同事务）：
   *   · 带 version → CAS（WHERE version = ?），不匹配返回 updated=0，由 service 转 409 + 当前行；
   *   · 不带 version → 保持老客户端行为（不加锁），但仍递增 version 让后续客户端知道变了。
   */
  async updatePlan(
    planId: number,
    expectedVersion: number | null,
    patch: UpdatePlanPatch,
    actor: string,
  ): Promise<{ updated: number; eventId: number | null; nextVersion: number | null }> {
    return prisma.$transaction(async (tx) => {
      const data = buildPlanUpdateData(patch)
      data.version = { increment: 1 }
      if (expectedVersion == null) {
        const row = await tx.spaceTravelPlan.update({
          where: { id: planId },
          data,
          select: { version: true },
        })
        const eventId = await this.appendEvent(tx, planId, actor, 'plan.update', {
          fields: Object.keys(patch),
          version: row.version,
        })
        return { updated: 1, eventId, nextVersion: row.version }
      }
      const result = await tx.spaceTravelPlan.updateMany({
        where: { id: planId, version: expectedVersion },
        data,
      })
      if (result.count === 0) return { updated: 0, eventId: null, nextVersion: null }
      const eventId = await this.appendEvent(tx, planId, actor, 'plan.update', {
        fields: Object.keys(patch),
        version: expectedVersion + 1,
      })
      return { updated: result.count, eventId, nextVersion: expectedVersion + 1 }
    })
  }

  // ---------- 块级 CRUD（数据 + 事件同事务） ----------

  async createItem(
    planId: number,
    actor: string,
    data: ItemCreateData,
  ): Promise<{ item: SpacePlanItemRecord; eventId: number }> {
    const mediaIds = normalizeMediaIds(data.mediaIds)
    const result = await prisma.$transaction(async (tx) => {
      const max = await tx.spacePlanItem.aggregate({ where: { dayId: data.dayId }, _max: { sortOrder: true } })
      const sortOrder = (max._max.sortOrder ?? -1) + 1
      const created = await tx.spacePlanItem.create({
        data: {
          dayId: data.dayId,
          kind: data.kind,
          startAt: data.startAt,
          endAt: data.endAt,
          title: data.title,
          place: data.place,
          lat: data.lat ?? null,
          lng: data.lng ?? null,
          costCents: data.costCents,
          note: data.note,
          ...(data.detail === undefined ? {} : { detail: toDetailJson(data.detail) }),
          done: data.done === true,
          doneBy: data.done === true ? actor : null,
          sortOrder,
          version: 0,
          updatedBy: actor,
          ...(mediaIds.length > 0
            ? { media: { create: mediaIds.map((mediaId, index) => ({ mediaId, sortOrder: index })) } }
            : {}),
        },
        select: ITEM_SELECT,
      })
      const item = serializeItem(created)
      const eventId = await this.appendEvent(tx, planId, actor, 'item.create', { item })
      return { item, eventId }
    })
    return result
  }

  async updateItemVersioned(
    planId: number,
    itemId: number,
    actor: string,
    expectedVersion: number,
    patch: ItemUpdateData,
  ): Promise<{ item: SpacePlanItemRecord | null; eventId: number | null; conflict: boolean }> {
    const mediaIds = patch.mediaIds === undefined ? undefined : normalizeMediaIds(patch.mediaIds)
    return prisma.$transaction(async (tx) => {
      const current = await tx.spacePlanItem.findUnique({ where: { id: itemId }, select: ITEM_SELECT })
      if (!current) return { item: null, eventId: null, conflict: false }

      const data: Prisma.SpacePlanItemUpdateManyMutationInput = {}
      if (patch.title !== undefined) data.title = patch.title
      if (patch.kind !== undefined) data.kind = patch.kind
      if (patch.startAt !== undefined) data.startAt = patch.startAt
      if (patch.endAt !== undefined) data.endAt = patch.endAt
      if (patch.place !== undefined) data.place = patch.place
      if (patch.lat !== undefined) data.lat = patch.lat
      if (patch.lng !== undefined) data.lng = patch.lng
      if (patch.costCents !== undefined) data.costCents = patch.costCents
      if (patch.note !== undefined) data.note = patch.note
      // JSON 列：null 必须用 Prisma.DbNull 才会真正写 NULL（否则被当成 JSON 的 null 值）
      if (patch.detail !== undefined) data.detail = toDetailJson(patch.detail)
      if (patch.done !== undefined) {
        data.done = patch.done
        data.doneBy = patch.done ? actor : null
      }
      data.version = { increment: 1 }
      data.updatedBy = actor

      const updated = await tx.spacePlanItem.updateMany({
        where: { id: itemId, version: expectedVersion },
        data,
      })
      if (updated.count === 0) {
        const latest = await tx.spacePlanItem.findUnique({ where: { id: itemId }, select: ITEM_SELECT })
        return { item: latest ? serializeItem(latest) : null, eventId: null, conflict: true }
      }

      if (mediaIds !== undefined) {
        await tx.spacePlanItemMedia.deleteMany({ where: { itemId } })
        if (mediaIds.length > 0) {
          await tx.spacePlanItemMedia.createMany({
            data: mediaIds.map((mediaId, index) => ({ itemId, mediaId, sortOrder: index })),
          })
        }
      }

      const fresh = await tx.spacePlanItem.findUnique({ where: { id: itemId }, select: ITEM_SELECT })
      const item = fresh ? serializeItem(fresh) : null
      const eventId = await this.appendEvent(tx, planId, actor, 'item.update', { item })
      return { item, eventId, conflict: false }
    })
  }

  async deleteItemVersioned(
    planId: number,
    itemId: number,
    actor: string,
    expectedVersion: number,
  ): Promise<{ deleted: boolean; current: SpacePlanItemRecord | null; eventId: number | null }> {
    return prisma.$transaction(async (tx) => {
      const current = await tx.spacePlanItem.findUnique({ where: { id: itemId }, select: ITEM_SELECT })
      if (!current) return { deleted: false, current: null, eventId: null }
      const result = await tx.spacePlanItem.deleteMany({ where: { id: itemId, version: expectedVersion } })
      if (result.count === 0) {
        return { deleted: false, current: serializeItem(current), eventId: null }
      }
      const version = (current.version ?? 0) + 1
      const eventId = await this.appendEvent(tx, planId, actor, 'item.delete', {
        id: itemId,
        dayId: current.dayId,
        version,
      })
      return { deleted: true, current: null, eventId }
    })
  }

  /**
   * 原子勾选：CAS 只比较 done（不比较 version），
   *   · 别人改了标题/时间 → 不受影响（不覆盖别人的改动）；
   *   · 两人同时勾选 → 一个成功、另一个重试后读到最新值，不会出现「都点了却还是未勾」。
   */
  async toggleItemAtomic(
    planId: number,
    itemId: number,
    actor: string,
    done?: boolean,
  ): Promise<{ item: SpacePlanItemRecord | null; eventId: number | null }> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const current = await prisma.spacePlanItem.findUnique({
        where: { id: itemId },
        select: { id: true, done: true },
      })
      if (!current) return { item: null, eventId: null }
      const nextDone = done === undefined ? !current.done : done === true
      const result = await prisma.$transaction(async (tx) => {
        const updated = await tx.spacePlanItem.updateMany({
          where: { id: itemId, done: current.done },
          data: {
            done: nextDone,
            doneBy: nextDone ? actor : null,
            version: { increment: 1 },
            updatedBy: actor,
          },
        })
        if (updated.count === 0) return null
        const fresh = await tx.spacePlanItem.findUnique({ where: { id: itemId }, select: ITEM_SELECT })
        const item = fresh ? serializeItem(fresh) : null
        const eventId = await this.appendEvent(tx, planId, actor, 'item.update', { item })
        return { item, eventId }
      })
      if (result) return result
    }
    const latest = await prisma.spacePlanItem.findUnique({ where: { id: itemId }, select: ITEM_SELECT })
    return { item: latest ? serializeItem(latest) : null, eventId: null }
  }

  /**
   * 跨天/排序：把一块移到目标天，并把「目标天」与「原天」重新编号成 0..n-1。
   *
   * `targetSortOrder` 的语义（O2 拖拽排序）：**块在目标天内的最终插入位置**（0 基），
   * 超出范围自动夹到 [0, n]。为什么按「插入位置」而不是裸 sortOrder 落库：
   * 目标天其余块的序号是 0..n-1 的连续整数，直接写一个相同的 sortOrder 会撞号，
   * 只能靠 id 决胜 —— 于是「A 拖到 B 之后」能不能落对位置取决于两条记录的 id 大小。
   * 这里改成：先读出目标天除自己以外的行（已按 sortOrder 排好），把块插到第 index 位，
   * 再统一重排成 0..n-1，落位结果与 id 无关、可重放。
   *
   * 版本语义（沿用 P2）：只给**真正受影响**的块 +1 version ——
   *   · 被移动的块：必 +1（dayId 或顺序至少有一处变了，写入 updatedBy）；
   *   · 同天其余块：只有 sortOrder 变了才 +1；顺序没变的一律不动，
   *     避免「挪了一块，别人正在编辑的另外八块版本全跳」。
   * 返回值带上受影响天的最新行（含块），客户端 store 据此一次性校正本地 Y.Doc 顺序，
   * 不用等下一次 materialize 才对齐（否则目标天/原天在本地会短暂「错位」）。
   */
  async moveItem(
    planId: number,
    itemId: number,
    actor: string,
    targetDayId: number,
    targetSortOrder: number,
  ): Promise<PlanItemMoveResult> {
    const result = await prisma.$transaction(async (tx) => {
      const current = await tx.spacePlanItem.findUnique({
        where: { id: itemId },
        select: { id: true, dayId: true, sortOrder: true },
      })
      if (!current) return { itemId: null, eventId: null, order: [] as number[], dayIds: [] as number[] }

      const sourceDayId = current.dayId
      const dayIds = sourceDayId === targetDayId ? [targetDayId] : [targetDayId, sourceDayId]

      // ① 目标天里除自己以外的行（已按 sortOrder 排列）—— 决定最终插入位置
      //    在内存里过滤掉自己（而不是 where.id: { not }）：单测 mock 不实现 where 过滤，
      //    线上多一次 filter 也远比多一次 SQL 更轻，且语义一致。
      const targetRows = (
        await tx.spacePlanItem.findMany({
          where: { dayId: targetDayId },
          orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
          select: { id: true, sortOrder: true },
        })
      ).filter((row) => row.id !== itemId)
      const insertIndex = Math.max(0, Math.min(Math.trunc(targetSortOrder), targetRows.length))
      const order = targetRows.map((row) => row.id)
      order.splice(insertIndex, 0, itemId)

      // ② 先落位（dayId + 占位序号）；随后按最终顺序统一重排，占位值不参与最终结果
      await tx.spacePlanItem.update({
        where: { id: itemId },
        data: { dayId: targetDayId, sortOrder: insertIndex },
      })

      // ③ 目标天重排成 0..n-1：被移动块必 +1 version；其余块只在序号变化时 +1
      let movedBumped = false
      for (let index = 0; index < order.length; index += 1) {
        if (index === insertIndex) {
          await tx.spacePlanItem.update({
            where: { id: itemId },
            data: { sortOrder: index, version: { increment: 1 }, updatedBy: actor },
          })
          movedBumped = true
          continue
        }
        const row = targetRows[index > insertIndex ? index - 1 : index]
        if (row.sortOrder === index) continue
        await tx.spacePlanItem.update({
          where: { id: row.id },
          data: { sortOrder: index, version: { increment: 1 }, updatedBy: actor },
        })
      }

      // ④ 源天（跨天时）：剩下的块重排成 0..n-1，同样只动序号变了的
      if (sourceDayId !== targetDayId) {
        const sourceRows = (
          await tx.spacePlanItem.findMany({
            where: { dayId: sourceDayId },
            orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
            select: { id: true, sortOrder: true },
          })
        ).filter((row) => row.id !== itemId)
        for (let index = 0; index < sourceRows.length; index += 1) {
          const row = sourceRows[index]
          if (row.sortOrder === index) continue
          await tx.spacePlanItem.update({
            where: { id: row.id },
            data: { sortOrder: index, version: { increment: 1 }, updatedBy: actor },
          })
        }
      }

      // ⑤ 被移动块没被上面的重排碰到（理论上不会，留兜底）：dayId 变了就是内容变化
      if (!movedBumped) {
        await tx.spacePlanItem.update({
          where: { id: itemId },
          data: { version: { increment: 1 }, updatedBy: actor },
        })
      }

      const eventId = await this.appendEvent(tx, planId, actor, 'item.reorder', {
        id: itemId,
        dayId: targetDayId,
        sourceDayId,
        index: insertIndex,
        order,
        dayIds,
      })
      return { itemId, eventId, order, dayIds }
    })

    if (result.itemId == null) return { item: null, eventId: null, moved: false, days: [] }

    const [fresh, dayRows] = await Promise.all([
      prisma.spacePlanItem.findUnique({ where: { id: itemId }, select: ITEM_SELECT }),
      prisma.spacePlanDay.findMany({
        where: { id: { in: result.dayIds } },
        orderBy: { sortOrder: 'asc' },
        select: DAY_SELECT,
      }),
    ])
    return {
      item: fresh ? serializeItem(fresh) : null,
      eventId: result.eventId,
      moved: true,
      days: dayRows.map(serializeDay),
    }
  }

  // ---------- 创建骨架 / Yjs 文档 ----------

  /**
   * 把引擎输出落成天 + 块（创建计划时调用）。
   * 与计划行不在同一事务（计划行先建），失败由 service 补偿删除计划，避免出现半截数据。
   */
  async createSkeleton(
    planId: number,
    itinerary: PlanEngineItinerary,
    actor: string,
  ): Promise<{ days: SpacePlanDayRecord[]; eventId: number }> {
    const eventId = await prisma.$transaction(async (tx) => {
      for (const day of itinerary.days) {
        const dayId = await this.createDayRowTx(tx, planId, day, day.sortOrder, actor)
        await this.createDayItemsTx(tx, dayId, day.items, actor)
      }
      await tx.spacePlanDoc.upsert({
        where: { planId },
        create: { planId, state: Buffer.alloc(0), revision: 0, lastEvent: 0 },
        update: {},
        select: { planId: true },
      })
      return this.appendEvent(tx, planId, actor, 'plan.create', {
        engineVersion: itinerary.engineVersion,
        dayCount: itinerary.dayCount,
        itemCount: itinerary.days.reduce((sum, day) => sum + day.items.length, 0),
        truncated: itinerary.truncated,
      })
    })
    const days = await this.findDays(planId)
    return { days, eventId }
  }

  /**
   * 旧计划「生成日程骨架」（P2 遗留收尾）：只补空，**绝不覆盖已经排好的天**。
   *
   * 三种情况（按日期对齐引擎天）：
   *   · 该日期已有天且已经有块 → 跳过（用户排过的时间/地点一个字都不动）；
   *   · 该日期已有天但一条块都没有（空天）→ 补上引擎块；天标题/主题/简介只在为空时补；
   *   · 没有这个日期 → 新建天 + 块；天序号优先用引擎给的槽位，被占了就顺延到末尾，
   *     这样「缺中间某天」的老计划补完仍是日期顺序，而 unique(planId, sortOrder) 不会被撞。
   *
   * 整个补骨架（天/块/文档行/事件）在一个事务里；无事可补时连事件都不写。
   */
  async fillSkeleton(
    planId: number,
    itinerary: PlanEngineItinerary,
    actor: string,
  ): Promise<PlanSkeletonFillResult> {
    const counts = await prisma.$transaction(async (tx) => {
      const existing = await tx.spacePlanDay.findMany({
        where: { planId },
        select: {
          id: true,
          date: true,
          title: true,
          theme: true,
          summary: true,
          sortOrder: true,
          _count: { select: { items: true } },
        },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      })

      const byDate = new Map<string, (typeof existing)[number]>()
      const usedSortOrders = new Set<number>()
      let maxSortOrder = -1
      for (const row of existing) {
        maxSortOrder = Math.max(maxSortOrder, row.sortOrder)
        usedSortOrders.add(row.sortOrder)
        const ymd = dayDateToYmd(row.date)
        if (ymd && !byDate.has(ymd)) byDate.set(ymd, row)
      }

      const takeSortOrder = (preferred: number): number => {
        if (!usedSortOrders.has(preferred)) {
          usedSortOrders.add(preferred)
          maxSortOrder = Math.max(maxSortOrder, preferred)
          return preferred
        }
        let slot = maxSortOrder + 1
        while (usedSortOrders.has(slot)) slot += 1
        usedSortOrders.add(slot)
        maxSortOrder = slot
        return slot
      }

      let createdDays = 0
      let filledDays = 0
      let skippedDays = 0
      let createdItems = 0

      for (const day of itinerary.days) {
        const existingDay = byDate.get(day.date)
        if (existingDay) {
          if ((existingDay._count?.items ?? 0) > 0) {
            skippedDays += 1
            continue
          }
          // 空天：只补空的标题/主题/简介，绝不覆盖用户手写的值
          const patch: Prisma.SpacePlanDayUpdateInput = {}
          if (!existingDay.title?.trim() && day.title) patch.title = day.title.slice(0, 120)
          if (!existingDay.theme?.trim() && day.theme) patch.theme = day.theme.slice(0, 60)
          if (!existingDay.summary?.trim() && day.summary) patch.summary = day.summary
          if (Object.keys(patch).length > 0) {
            await tx.spacePlanDay.update({
              where: { id: existingDay.id },
              data: { ...patch, version: { increment: 1 }, updatedBy: actor },
              select: { id: true },
            })
          }
          createdItems += await this.createDayItemsTx(tx, existingDay.id, day.items, actor)
          filledDays += 1
          continue
        }

        const dayId = await this.createDayRowTx(tx, planId, day, takeSortOrder(Math.max(0, Math.trunc(day.sortOrder) || 0)), actor)
        createdItems += await this.createDayItemsTx(tx, dayId, day.items, actor)
        createdDays += 1
      }

      let eventId: number | null = null
      if (createdDays + filledDays > 0) {
        await tx.spacePlanDoc.upsert({
          where: { planId },
          create: { planId, state: Buffer.alloc(0), revision: 0, lastEvent: 0 },
          update: {},
          select: { planId: true },
        })
        eventId = await this.appendEvent(tx, planId, actor, 'plan.regenerate', {
          engineVersion: itinerary.engineVersion,
          dayCount: itinerary.dayCount,
          createdDays,
          filledDays,
          skippedDays,
          createdItems,
          truncated: itinerary.truncated,
        })
      }
      return { createdDays, filledDays, skippedDays, createdItems, eventId }
    })

    const days = await this.findDays(planId)
    return { ...counts, days, truncated: itinerary.truncated }
  }

  /** 建一天（createSkeleton / fillSkeleton 共用，字段裁剪规则只写一次） */
  private async createDayRowTx(
    tx: Prisma.TransactionClient,
    planId: number,
    day: PlanEngineDay,
    sortOrder: number,
    actor: string,
  ): Promise<number> {
    const row = await tx.spacePlanDay.create({
      data: {
        planId,
        date: ymdToDate(day.date),
        title: day.title.slice(0, 120),
        theme: day.theme ? day.theme.slice(0, 60) : null,
        summary: day.summary,
        sortOrder,
        version: 0,
        updatedBy: actor,
      },
      select: { id: true },
    })
    return row.id
  }

  /** 建一天里的块（返回写入条数） */
  private async createDayItemsTx(
    tx: Prisma.TransactionClient,
    dayId: number,
    items: PlanEngineItem[],
    actor: string,
  ): Promise<number> {
    let created = 0
    for (const entry of items) {
      await tx.spacePlanItem.create({
        data: {
          dayId,
          kind: entry.kind,
          startAt: wallClockToDate(entry.startAt),
          endAt: wallClockToDate(entry.endAt),
          title: entry.title.slice(0, 200),
          place: entry.place ? entry.place.slice(0, 200) : null,
          costCents: entry.costCents,
          note: entry.note,
          sortOrder: entry.sortOrder,
          version: 0,
          updatedBy: actor,
        },
        select: { id: true },
      })
      created += 1
    }
    return created
  }

  /** 兜底：给「没有骨架」的计划补一份空 Yjs 文档行（读文档端点用） */
  async ensureDoc(planId: number): Promise<void> {
    await prisma.spacePlanDoc.upsert({
      where: { planId },
      create: { planId, state: Buffer.alloc(0), revision: 0, lastEvent: 0 },
      update: {},
      select: { planId: true },
    })
  }

  /**
   * 内部 plan-doc 提交（仅实时服务调用）：Yjs 快照 + 物化 rows + 事件，同一个事务。
   *
   * 幂等：与库里 state 字节完全相同 → 视为重试，直接返回既有 revision/eventId，不做任何写入
   * （实时服务失败重试 3 次也不会重复建行/重复事件）。
   */
  async syncDoc(input: PlanDocSyncInput): Promise<PlanDocSyncResult> {
    const planId = input.planId
    const state = decodeBase64(input.yjsState)
    if (state.length > DOC_STATE_MAX_BYTES) throw new Error('文档快照过大')

    const existing = await this.getDoc(planId)
    if (existing?.state && existing.state.length === state.length && Buffer.compare(existing.state, state) === 0) {
      // 幂等短路：state 没变 = 重试/纯 presence 心跳。presence 仍要刷新（谁正在编辑哪块），
      // 但不物化、不追加事件、不推进 revision —— 重试 3 次也不会重复建行。
      if (input.presence !== undefined) {
        await prisma.$transaction(async (tx) => {
          await this.replacePresenceTx(tx, planId, input.presence ?? [])
        })
      }
      return {
        revision: existing.revision,
        eventId: existing.lastEvent,
        lastEventId: existing.lastEvent,
        idempotent: true,
        idMap: { days: {}, items: {} },
      }
    }

    const actor = (input.actor || 'collab').slice(0, 255)
    return prisma.$transaction(async (tx) => {
      const idMap = await this.materializeTx(tx, planId, input, actor)
      if (input.presence !== undefined) {
        await this.replacePresenceTx(tx, planId, input.presence)
      }
      const revision = (existing?.revision ?? 0) + 1
      const eventId = await this.appendEvent(tx, planId, actor, 'doc.sync', {
        revision,
        source: input.source ?? null,
        clientId: input.clientId ?? null,
        days: idMap.days,
        items: idMap.items,
      })
      await tx.spacePlanDoc.upsert({
        where: { planId },
        create: { planId, state: toBytes(state), revision, lastEvent: eventId },
        update: { state: toBytes(state), revision, lastEvent: eventId },
        select: { planId: true },
      })
      const planData: Prisma.SpaceTravelPlanUpdateInput = { docRevision: revision }
      const meta = input.materialized.meta
      if (meta && typeof meta === 'object') {
        planData.planMeta = meta as unknown as Prisma.InputJsonValue
      }
      await tx.spaceTravelPlan.update({ where: { id: planId }, data: planData, select: { id: true } })
      return { revision, eventId, lastEventId: eventId, idempotent: false, idMap }
    })
  }

  /** 物化：以 Yjs 快照为准，按 id（numeric）或 (dayId+sortOrder) 对齐已有行，缺的建、多的删 */
  private async materializeTx(
    tx: Prisma.TransactionClient,
    planId: number,
    input: PlanDocSyncInput,
    actor: string,
  ): Promise<{ days: Record<string, number>; items: Record<string, number> }> {
    const incomingDays = Array.isArray(input.materialized.days) ? input.materialized.days : []
    const incomingItems = Array.isArray(input.materialized.items) ? input.materialized.items : []
    const idMap: { days: Record<string, number>; items: Record<string, number> } = { days: {}, items: {} }

    const existingDays = await tx.spacePlanDay.findMany({
      where: { planId },
      select: { id: true, sortOrder: true, date: true, title: true, theme: true, summary: true },
    })
    const dayById = new Map(existingDays.map((row) => [row.id, row]))
    const usedDayIds = new Set<number>()

    for (let index = 0; index < incomingDays.length; index += 1) {
      const incoming = incomingDays[index]
      const numericId = asInt(incoming.id)
      let target = numericId != null ? dayById.get(numericId) : undefined
      if (!target) {
        // 无 id / id 是 Yjs 临时 id：按天序号（unique(planId, sortOrder)）对齐，避免重复建行
        target = existingDays.find((row) => row.sortOrder === index && !usedDayIds.has(row.id))
      }
      const data = {
        date: ymdToDate(incoming.date),
        title: asText(incoming.title, 120),
        theme: asText(incoming.theme, 60),
        summary: asText(incoming.summary, 5000),
        sortOrder: index,
        updatedBy: actor,
      }
      let dayId: number
      if (target && !usedDayIds.has(target.id)) {
        usedDayIds.add(target.id)
        dayId = target.id
        if (hasDayChanged(target, data)) {
          await tx.spacePlanDay.update({
            where: { id: dayId },
            data: { ...data, version: { increment: 1 } },
            select: { id: true },
          })
        }
      } else {
        const created = await tx.spacePlanDay.create({
          data: { planId, ...data, version: 0 },
          select: { id: true },
        })
        dayId = created.id
      }
      if (incoming.id) idMap.days[String(incoming.id)] = dayId
      idMap.days[String(dayId)] = dayId
    }

    if (incomingDays.length > 0) {
      const removeDayIds = existingDays.map((row) => row.id).filter((id) => !usedDayIds.has(id))
      if (removeDayIds.length > 0) {
        await tx.spacePlanDay.deleteMany({ where: { planId, id: { in: removeDayIds } } })
      }
    }

    const existingItems = await tx.spacePlanItem.findMany({
      where: { day: { planId } },
      select: {
        id: true,
        dayId: true,
        kind: true,
        startAt: true,
        endAt: true,
        title: true,
        place: true,
        costCents: true,
        note: true,
        detail: true,
        done: true,
        doneBy: true,
        sortOrder: true,
      },
    })
    const itemById = new Map(existingItems.map((row) => [row.id, row]))
    const usedItemIds = new Set<number>()

    for (let index = 0; index < incomingItems.length; index += 1) {
      const incoming = incomingItems[index]
      const numericId = asInt(incoming.id)
      let target = numericId != null ? itemById.get(numericId) : undefined
      const mappedDayId = incoming.dayId ? idMap.days[String(incoming.dayId)] ?? asInt(incoming.dayId) ?? null : null
      const dayId = mappedDayId != null ? mappedDayId : target?.dayId ?? null
      if (dayId == null) continue
      if (!target) {
        // 无 id / 临时 id：按 (dayId, sortOrder) 对齐，避免「同一份状态重复提交」多建行
        target = existingItems.find(
          (row) => row.dayId === dayId && row.sortOrder === (asInt(incoming.sortOrder) ?? index) && !usedItemIds.has(row.id),
        )
      }
      // 交通票务明细：老客户端文档里没有 detail 键 → undefined = 不覆盖已存的值
      const incomingDetail = incoming.detail === undefined ? undefined : normalizePlanItemDetail(incoming.detail)
      const data = {
        dayId,
        kind: normalizeKind(incoming.kind),
        startAt: toDateOrNull(incoming.startAt),
        endAt: toDateOrNull(incoming.endAt),
        title: (asText(incoming.title, 200) ?? '待定').slice(0, 200),
        place: asText(incoming.place, 200),
        ...(typeof incoming.lat === 'number' && Number.isFinite(incoming.lat) ? { lat: incoming.lat } : {}),
        ...(typeof incoming.lng === 'number' && Number.isFinite(incoming.lng) ? { lng: incoming.lng } : {}),
        costCents: asInt(incoming.costCents),
        note: asText(incoming.note, 5000),
        ...(incomingDetail === undefined ? {} : { detail: toDetailJson(incomingDetail) }),
        done: incoming.done === true,
        doneBy: asText(incoming.doneBy, 255),
        sortOrder: asInt(incoming.sortOrder) ?? index,
        updatedBy: actor,
      }
      let itemId: number
      if (target && !usedItemIds.has(target.id)) {
        usedItemIds.add(target.id)
        itemId = target.id
        if (hasItemChanged(target, data, incomingDetail)) {
          await tx.spacePlanItem.update({
            where: { id: itemId },
            data: { ...data, version: { increment: 1 } },
            select: { id: true },
          })
        }
      } else {
        const created = await tx.spacePlanItem.create({
          data: { ...data, version: 0 },
          select: { id: true },
        })
        itemId = created.id
      }
      if (incoming.id) idMap.items[String(incoming.id)] = itemId
      idMap.items[String(itemId)] = itemId

      if (Array.isArray(incoming.mediaIds)) {
        const mediaIds = normalizeMediaIds(incoming.mediaIds)
        const currentLinks = await tx.spacePlanItemMedia.findMany({
          where: { itemId },
          select: { mediaId: true },
          orderBy: { sortOrder: 'asc' },
        })
        const same = currentLinks.length === mediaIds.length && currentLinks.every((row, i) => row.mediaId === mediaIds[i])
        if (!same) {
          await tx.spacePlanItemMedia.deleteMany({ where: { itemId } })
          if (mediaIds.length > 0) {
            await tx.spacePlanItemMedia.createMany({
              data: mediaIds.map((mediaId, order) => ({ itemId, mediaId, sortOrder: order })),
            })
          }
        }
      }
    }

    if (incomingItems.length > 0) {
      const removeItemIds = existingItems.map((row) => row.id).filter((id) => !usedItemIds.has(id))
      if (removeItemIds.length > 0) {
        await tx.spacePlanItem.deleteMany({ where: { id: { in: removeItemIds } } })
      }
    }

    return idMap
  }

  /** presence 按「快照」语义整体替换：不在本次快照里的行删除（实时服务断开即清空） */
  private async replacePresenceTx(
    tx: Prisma.TransactionClient,
    planId: number,
    presence: PresenceInput[],
  ): Promise<void> {
    const rows = presence
      .filter((row) => row && Number.isFinite(Number(row.userId)))
      .map((row) => ({
        userId: Math.trunc(Number(row.userId)),
        username: String(row.username ?? '').slice(0, 255),
        nickname: row.nickname == null ? null : String(row.nickname).slice(0, 255),
        editingItemId: asInt(row.editingItemId),
        cursor: asInt(row.cursor),
      }))
    const userIds = rows.map((row) => row.userId)
    if (userIds.length === 0) {
      await tx.spacePlanPresence.deleteMany({ where: { planId } })
      return
    }
    await tx.spacePlanPresence.deleteMany({ where: { planId, userId: { notIn: userIds } } })
    for (const row of rows) {
      await tx.spacePlanPresence.upsert({
        where: { planId_userId: { planId, userId: row.userId } },
        create: { planId, ...row },
        update: { username: row.username, nickname: row.nickname, editingItemId: row.editingItemId, cursor: row.cursor },
        select: { planId: true },
      })
    }
  }
}

// ============================================================
// 小工具
// ============================================================

function parseJsonValue(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

/** Prisma 7 的 Bytes 入参要求 Uint8Array<ArrayBuffer>（Buffer 的泛型不兼容），写入前转一次 */
function toBytes(state: Buffer): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(state.length)
  out.set(state)
  return out
}

function decodeBase64(value: string): Buffer {
  const text = String(value ?? '').trim()
  if (!text) return Buffer.alloc(0)
  // base64（允许 URL-safe 与无 padding）
  const normalized = text.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  return Buffer.from(padded, 'base64')
}

function normalizeMediaIds(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  const out: number[] = []
  for (const raw of value) {
    const id = asInt(raw)
    if (id != null && id > 0 && !out.includes(id)) out.push(id)
  }
  return out.slice(0, 50)
}

function normalizeKind(value: string | null | undefined): PlanItemKind {
  const kinds: PlanItemKind[] = ['TRANSPORT', 'HOTEL', 'FOOD', 'SPOT', 'ACTIVITY', 'FLEX']
  const text = String(value ?? '').trim().toUpperCase() as PlanItemKind
  return kinds.includes(text) ? text : 'SPOT'
}

/**
 * 交通票务 JSON 列写入值：null → Prisma.DbNull（真正写 NULL，而不是 JSON 字面量 null）；
 * undefined 由调用方提前判掉（= 不写这一列，保留原值）。
 */
function toDetailJson(value: PlanItemDetail | null): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (value == null) return Prisma.DbNull
  return value as unknown as Prisma.InputJsonValue
}

function toDateOrNull(value: string | null | undefined): Date | null {
  if (!value) return null
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function hasDayChanged(
  row: { date: Date | null; title: string | null; theme: string | null; summary: string | null; sortOrder: number },
  data: { date: Date | null; title: string | null; theme: string | null; summary: string | null; sortOrder: number },
): boolean {
  const sameDate = (a: Date | null, b: Date | null) =>
    (a == null && b == null) || (a != null && b != null && dayDateToYmd(a) === dayDateToYmd(b))
  return (
    !sameDate(row.date, data.date) ||
    row.title !== data.title ||
    row.theme !== data.theme ||
    row.summary !== data.summary ||
    row.sortOrder !== data.sortOrder
  )
}

function hasItemChanged(
  row: {
    dayId: number
    kind: string
    startAt: Date | null
    endAt: Date | null
    title: string
    place: string | null
    costCents: number | null
    note: string | null
    detail?: unknown
    done: boolean
    doneBy: string | null
    sortOrder: number
  },
  data: {
    dayId: number
    kind: PlanItemKind
    startAt: Date | null
    endAt: Date | null
    title: string
    place: string | null
    costCents: number | null
    note: string | null
    done: boolean
    doneBy: string | null
    sortOrder: number
  },
  /** 交通票务明细：undefined = 本次快照没带这个键（不比较、不覆盖） */
  detail?: PlanItemDetail | null,
): boolean {
  const sameTime = (a: Date | null, b: Date | null) =>
    (a == null && b == null) || (a != null && b != null && a.getTime() === b.getTime())
  // 花销归一：实时服务物化时把「未填（null）」的 costCents 转成了 0（toFiniteInt(null) === 0），
  // 而计划块语义里「0 分」与「未填」完全等价（前端 moneyLabel(0) 就是空，转换旅行记录也只带 >0 的）。
  // 不做归一就会：首次 materialize 把每块 null→0 → 整表 version +1 → 客户端拿着旧 version
  // PATCH 全部 409（用户什么都没改却被判「刚被别人改过」）。
  const normCents = (value: number | null | undefined) => (value != null && value > 0 ? value : null)
  return (
    row.dayId !== data.dayId ||
    row.kind !== data.kind ||
    !sameTime(row.startAt, data.startAt) ||
    !sameTime(row.endAt, data.endAt) ||
    row.title !== data.title ||
    (row.place ?? null) !== data.place ||
    normCents(row.costCents) !== normCents(data.costCents) ||
    (row.note ?? null) !== data.note ||
    (detail !== undefined && detailKey(normalizePlanItemDetail(row.detail)) !== detailKey(detail)) ||
    row.done !== data.done ||
    (row.doneBy ?? null) !== data.doneBy ||
    row.sortOrder !== data.sortOrder
  )
}

export const prismaSpacePlanCollabRepository = new PrismaSpacePlanCollabRepository()
