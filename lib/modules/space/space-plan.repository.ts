/**
 * Space 旅行计划数据访问（Repository）。
 *
 * 与 `space.repository.ts` 同层同风格：只负责读写与序列化，权限/校验一律在 service。
 * 共享清单存在 `tasks` JSON 列里（[{ id, text, kind, done, doneBy?, doneAt? }]）——
 * 清单项不单独建表：它总是跟计划整体读取/整体渲染，且需要「多人同时勾选」时
 * 以单条 toggle 原子更新（见 service.updatePlan），够用且少一次 join。
 */
import { prisma } from '../../db'
// 需要 Prisma.DbNull（JSON 列置空）作为运行时值，故不用 type-only import
import { Prisma } from '@prisma/client'

export type SpacePlanStatus = 'PLANNING' | 'CONFIRMED' | 'ONGOING' | 'DONE'
/** 计划可见性（与 Travel/Memory 同三档） */
export type PlanVisibility = 'PRIVATE' | 'SPACE' | 'PUBLIC'
export type PlanTaskKind = 'TODO' | 'PACK' | 'PLACE'

export interface PlanTask {
  id: string
  text: string
  kind: PlanTaskKind
  done: boolean
  doneBy: string | null
  doneAt: string | null
}

/** 引擎输入与元信息（planMeta JSON；一次写入、不参与协同） */
export interface PlanMeta {
  departureCity?: string | null
  transportMode?: string | null
  pace?: string | null
  interests?: string[]
  travelers?: string[]
  budgetSplit?: Record<string, number> | null
  engineVersion?: number
  generatedAt?: string
  [key: string]: unknown
}

export interface SpacePlanRecord {
  id: number
  spaceId: number
  title: string
  destination: string | null
  startDate: string | null
  endDate: string | null
  budget: number | null
  note: string | null
  status: SpacePlanStatus
  /** 被其他用户一键导入的次数（公开计划正反馈） */
  importedCount: number
  /** 从哪条旅行圈公开旅行导入（来源追溯） */
  importedFromTravelId?: number | null
  /** 导入来源标题快照 */
  importedFromTitle?: string | null
  /** 可见性：PRIVATE 仅自己 / SPACE 空间成员 / PUBLIC 公开（进入同城计划推荐库） */
  visibility: PlanVisibility
  tasks: PlanTask[]
  /** 清单项总数 / 已完成数（列表页直接展示进度，不必前端再算） */
  taskCount: number
  taskDoneCount: number
  /** 引擎输入与元信息（老计划为 null） */
  planMeta: PlanMeta | null
  /** 计划封面媒体 id（P2 接入；老计划为 null） */
  coverMediaId: number | null
  /** Yjs 文档修订号（实时服务每次成功提交 +1） */
  docRevision: number
  /** 计划级乐观锁版本（PATCH 带 version 时必须一致） */
  version: number
  createdById: number | null
  createdBy: string | null
  convertedTravelId: number | null
  /** 已转换的旅行 slug（未转换时为 null；用于详情页给一个「去看旅行」入口） */
  convertedTravelSlug: string | null
  /** 出发提醒开关（默认开） */
  remindersEnabled: boolean
  createdAt: string
  updatedAt: string
}

export interface CreatePlanInput {
  spaceId: number
  title: string
  destination: string | null
  startDate: Date | null
  endDate: Date | null
  budget: number | null
  note: string | null
  status: SpacePlanStatus
  visibility?: PlanVisibility
  remindersEnabled?: boolean
  /** 导入来源（来源追溯；null = 非导入） */
  importedFromTravelId?: number | null
  importedFromTitle?: string | null
  tasks: PlanTask[]
  /** 引擎输入与元信息（创建计划时由 plan-engine 生成；不传 = 不写） */
  planMeta?: PlanMeta | null
  createdById: number | null
  createdBy: string | null
}

export interface UpdatePlanPatch {
  planMeta?: PlanMeta | null
  coverMediaId?: number | null
  title?: string
  destination?: string | null
  startDate?: Date | null
  endDate?: Date | null
  budget?: number | null
  note?: string | null
  status?: SpacePlanStatus
  importedCount?: number
  importedFromTravelId?: number | null
  importedFromTitle?: string | null
  visibility?: PlanVisibility
  remindersEnabled?: boolean
  tasks?: PlanTask[]
  convertedTravelId?: number | null
}

const TASK_KINDS: PlanTaskKind[] = ['TODO', 'PACK', 'PLACE']

/**
 * tasks 列的容错解析。
 *
 * 本项目的 Prisma 走自研 MariaDB 适配器（lib/prisma-adapter.ts，jsonStrings:true），
 * JSON 列在引擎内外可能以**字符串**或**已解析对象**两种形态出现；
 * 历史数据/手写 SQL 也可能塞进 null 或非法 JSON —— 一律收敛成合法数组，
 * 绝不让一条坏清单把整页打挂。
 */
export function parseTasks(raw: unknown): PlanTask[] {
  let value: unknown = raw
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return []
    }
  }
  if (!Array.isArray(value)) return []
  const out: PlanTask[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const text = typeof row.text === 'string' ? row.text.trim() : ''
    if (!text) continue
    const kind = TASK_KINDS.includes(row.kind as PlanTaskKind) ? (row.kind as PlanTaskKind) : 'TODO'
    out.push({
      id: typeof row.id === 'string' && row.id ? row.id : `t-${out.length + 1}`,
      text,
      kind,
      done: row.done === true,
      doneBy: typeof row.doneBy === 'string' ? row.doneBy : null,
      doneAt: typeof row.doneAt === 'string' ? row.doneAt : null,
    })
  }
  return out
}

/**
 * 只回读标量 + 关联旅行的 slug：避免适配器对 JSON 列 select-back 的序列化边界
 * （同 lib/modules/travel/space-travel.repository.ts 的做法）。
 */
const PLAN_SELECT = {
  id: true,
  spaceId: true,
  title: true,
  destination: true,
  startDate: true,
  endDate: true,
  budget: true,
  note: true,
  status: true,
  importedCount: true,
  importedFromTravelId: true,
  importedFromTitle: true,
  visibility: true,
  remindersEnabled: true,
  tasks: true,
  planMeta: true,
  coverMediaId: true,
  docRevision: true,
  version: true,
  createdById: true,
  createdBy: true,
  convertedTravelId: true,
  createdAt: true,
  updatedAt: true,
  convertedTravel: { select: { slug: true } },
} satisfies Prisma.SpaceTravelPlanSelect

type PlanRow = Prisma.SpaceTravelPlanGetPayload<{ select: typeof PLAN_SELECT }>

/**
 * planMeta 列的容错解析（与 parseTasks 同思路）。
 *
 * 适配器 jsonStrings=true → JSON 列可能以字符串或已解析对象出现；
 * 历史数据/手写 SQL 也可能塞进 null 或非法 JSON —— 一律收敛成对象或 null。
 */
export function parsePlanMeta(raw: unknown): PlanMeta | null {
  let value: unknown = raw
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return null
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as PlanMeta
}

function serialize(row: PlanRow, tasks: PlanTask[]): SpacePlanRecord {
  const doneCount = tasks.filter((t) => t.done).length
  return {
    id: row.id,
    spaceId: row.spaceId,
    title: row.title,
    destination: row.destination ?? null,
    startDate: row.startDate ? new Date(row.startDate).toISOString() : null,
    endDate: row.endDate ? new Date(row.endDate).toISOString() : null,
    budget: typeof row.budget === 'number' ? row.budget : null,
    note: row.note ?? null,
    status: (row.status ?? 'PLANNING') as SpacePlanStatus,
    importedCount: typeof row.importedCount === 'number' ? row.importedCount : 0,
    importedFromTravelId: typeof row.importedFromTravelId === 'number' ? row.importedFromTravelId : null,
    importedFromTitle: row.importedFromTitle ?? null,
    visibility: ((row.visibility ?? 'SPACE') as PlanVisibility),
    tasks,
    taskCount: tasks.length,
    taskDoneCount: doneCount,
    planMeta: parsePlanMeta(row.planMeta),
    coverMediaId: row.coverMediaId ?? null,
    docRevision: typeof row.docRevision === 'number' ? row.docRevision : 0,
    version: typeof row.version === 'number' ? row.version : 0,
    createdById: row.createdById ?? null,
    createdBy: row.createdBy ?? null,
    convertedTravelId: row.convertedTravelId ?? null,
    convertedTravelSlug: row.convertedTravel?.slug ?? null,
    remindersEnabled: row.remindersEnabled !== false,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  }
}

function toJsonTasks(tasks: PlanTask[]): Prisma.InputJsonValue {
  return tasks as unknown as Prisma.InputJsonValue
}

/**
 * 计划级 PATCH 的字段映射（供普通更新与「version 乐观锁更新」共用，避免两处规则漂移）。
 * planMeta/coverMediaId 是 P1 新增字段：老客户端不传 → 不写。
 */
export function buildPlanUpdateData(patch: UpdatePlanPatch): Prisma.SpaceTravelPlanUpdateInput {
  const data: Prisma.SpaceTravelPlanUpdateInput = {}
  if (patch.title !== undefined) data.title = patch.title
  if (patch.destination !== undefined) data.destination = patch.destination
  if (patch.startDate !== undefined) data.startDate = patch.startDate
  if (patch.endDate !== undefined) data.endDate = patch.endDate
  if (patch.budget !== undefined) data.budget = patch.budget
  if (patch.note !== undefined) data.note = patch.note
  if (patch.status !== undefined) data.status = patch.status
  if (patch.visibility !== undefined) data.visibility = patch.visibility
  if (patch.remindersEnabled !== undefined) data.remindersEnabled = patch.remindersEnabled
  if (patch.importedCount !== undefined) data.importedCount = patch.importedCount
  if (patch.tasks !== undefined) data.tasks = toJsonTasks(patch.tasks)
  if (patch.planMeta !== undefined) {
    data.planMeta = patch.planMeta == null ? Prisma.DbNull : (patch.planMeta as unknown as Prisma.InputJsonValue)
  }
  if (patch.coverMediaId !== undefined) data.coverMediaId = patch.coverMediaId
  if (patch.convertedTravelId !== undefined) {
    data.convertedTravel = patch.convertedTravelId == null
      ? { disconnect: true }
      : { connect: { id: patch.convertedTravelId } }
  }
  return data
}

export class PrismaSpacePlanRepository {
  async create(input: CreatePlanInput): Promise<number> {
    const row = await prisma.spaceTravelPlan.create({
      data: {
        spaceId: input.spaceId,
        title: input.title,
        destination: input.destination,
        startDate: input.startDate,
        endDate: input.endDate,
        budget: input.budget,
        note: input.note,
        status: input.status,
        visibility: input.visibility ?? 'SPACE',
        remindersEnabled: input.remindersEnabled !== false,
        importedFromTravelId: input.importedFromTravelId ?? null,
        importedFromTitle: input.importedFromTitle ?? null,
        tasks: toJsonTasks(input.tasks),
        planMeta: input.planMeta == null ? undefined : (input.planMeta as unknown as Prisma.InputJsonValue),
        createdById: input.createdById,
        createdBy: input.createdBy,
      },
      select: { id: true },
    })
    return row.id
  }

  async findById(planId: number): Promise<SpacePlanRecord | null> {
    const row = await prisma.spaceTravelPlan.findUnique({
      where: { id: planId },
      select: PLAN_SELECT,
    })
    if (!row) return null
    return serialize(row, parseTasks(row.tasks))
  }

  async listForSpace(spaceId: number): Promise<SpacePlanRecord[]> {
    const rows = await prisma.spaceTravelPlan.findMany({
      where: { spaceId },
      // 规划中优先（枚举声明顺序 PLANNING → CONFIRMED → DONE 即业务顺序），再按出发日期
      orderBy: [{ status: 'asc' }, { startDate: 'asc' }, { createdAt: 'desc' }],
      select: PLAN_SELECT,
    })
    return rows.map((row) => serialize(row, parseTasks(row.tasks)))
  }

  async update(planId: number, patch: UpdatePlanPatch): Promise<void> {
    const data = buildPlanUpdateData(patch)
    if (Object.keys(data).length === 0) return
    await prisma.spaceTravelPlan.update({ where: { id: planId }, data, select: { id: true } })
  }

  async remove(planId: number): Promise<void> {
    await prisma.spaceTravelPlan.delete({ where: { id: planId }, select: { id: true } })
  }
}

export const prismaSpacePlanRepository = new PrismaSpacePlanRepository()
