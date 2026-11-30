/**
 * P2 遗留收尾（L1）单测：
 *   1) 跨天/排序 moveItem：源天与目标天重排成 0..n-1，且只给受影响的块 +1 version；
 *   2) 旧计划补骨架 fillSkeleton：只补空（已排好的天跳过、空天补块、缺失的天按日期新建）；
 *   3) regenerateSkeleton 的日期前置条件（没有日期 → 400 语义）。
 *
 * 做法与 space-plan-collab.test.ts 一致：mock prisma（$transaction 直接把 tx 传进回调），
 * 精确断言「写了几行、每行版本怎么变」，不连库。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { prismaMock, txMock, permissionsMock } = vi.hoisted(() => {
  const txMock = {
    spacePlanDay: { findMany: vi.fn(), create: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
    spacePlanItem: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
      aggregate: vi.fn(),
    },
    spacePlanItemMedia: { findMany: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() },
    spacePlanEvent: { create: vi.fn(), aggregate: vi.fn(), findMany: vi.fn() },
    spacePlanDoc: { findUnique: vi.fn(), upsert: vi.fn() },
    spacePlanPresence: { deleteMany: vi.fn(), upsert: vi.fn(), findMany: vi.fn() },
    spaceTravelPlan: { update: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn() },
  }
  const prismaMock = {
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(txMock)),
    ...txMock,
  }
  const permissionsMock = {
    requireSpaceRole: vi.fn(async () => ({ spaceId: 1, role: 'OWNER', isOwner: true })),
    requireSpaceMember: vi.fn(async () => ({ spaceId: 1, role: 'OWNER', isOwner: true })),
    SpaceAccessError: class SpaceAccessError extends Error {},
  }
  return { prismaMock, txMock, permissionsMock }
})

vi.mock('@/lib/db', () => ({ prisma: prismaMock }))
vi.mock('@/lib/modules/space/permissions', () => permissionsMock)

import { PrismaSpacePlanCollabRepository } from '@/lib/modules/space/space-plan-collab.repository'
import { SpacePlanCollabService } from '@/lib/modules/space/space-plan-collab.service'
import { PlanValidationError } from '@/lib/modules/space/space-plan-errors'
import { buildItinerary } from '@/lib/modules/space/plan-engine'

/** 本地 0 点构造 @db.Date（与仓库的 ymdToDate / dayDateToYmd 同一约定） */
function ymd(y: number, m: number, d: number): Date {
  return new Date(y, m - 1, d)
}

function itemRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 9,
    dayId: 200,
    kind: 'SPOT',
    startAt: null,
    endAt: null,
    title: '西湖环湖',
    place: null,
    costCents: null,
    note: null,
    done: false,
    doneBy: null,
    sortOrder: 1,
    version: 4,
    updatedBy: 'alice',
    updatedAt: new Date('2026-11-28T04:00:00.000Z'),
    media: [],
    ...overrides,
  }
}

function dayRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 200,
    planId: 1,
    date: ymd(2026, 12, 19),
    title: '抵达泉州',
    theme: null,
    summary: null,
    sortOrder: 1,
    version: 2,
    updatedBy: 'alice',
    updatedAt: new Date('2026-11-28T04:00:00.000Z'),
    items: [itemRow()],
    ...overrides,
  }
}

function planRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    spaceId: 1,
    title: '杭州三日',
    destination: '泉州',
    startDate: '2026-12-18T00:00:00.000Z',
    endDate: '2026-12-20T00:00:00.000Z',
    budget: 2000,
    note: null,
    status: 'PLANNING',
    tasks: [],
    taskCount: 0,
    taskDoneCount: 0,
    planMeta: null,
    coverMediaId: null,
    docRevision: 0,
    version: 4,
    createdById: 7,
    createdBy: 'alice',
    convertedTravelId: null,
    convertedTravelSlug: null,
    createdAt: '2026-11-20T00:00:00.000Z',
    updatedAt: '2026-11-20T00:00:00.000Z',
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  txMock.spacePlanEvent.create.mockResolvedValue({ id: 1 })
  txMock.spacePlanDay.findMany.mockResolvedValue([])
  txMock.spacePlanDay.create.mockResolvedValue({ id: 300 })
  txMock.spacePlanDay.update.mockResolvedValue({ id: 501 })
  txMock.spacePlanItem.findMany.mockResolvedValue([])
  txMock.spacePlanItem.create.mockResolvedValue({ id: 900 })
  txMock.spacePlanItem.update.mockResolvedValue({ id: 1 })
  txMock.spacePlanItemMedia.findMany.mockResolvedValue([])
  txMock.spacePlanDoc.upsert.mockResolvedValue({ planId: 1 })
})

/** 取出对某个块的所有 update 调用 */
function updatesOf(itemId: number) {
  return txMock.spacePlanItem.update.mock.calls
    .map((call) => call[0] as { where: { id: number }; data: Record<string, unknown> })
    .filter((arg) => arg.where?.id === itemId)
}

/** 只取「带 version 自增」的 update（= 重排真正改动了这一块） */
function versionedUpdatesOf(itemId: number) {
  return updatesOf(itemId).filter((arg) => arg.data.version !== undefined)
}

describe('跨天移动：sortOrder 归一 + 只有受影响的块 +1 version', () => {
  it('目标天和源天都重排成 0..n-1；乱序的块才 +1 version，原本就对的块不动', async () => {
    const repo = new PrismaSpacePlanCollabRepository()

    // 块 9 原在 day100 sortOrder 1；挪到 day200 sortOrder 1
    txMock.spacePlanItem.findUnique
      .mockResolvedValueOnce({ id: 9, dayId: 100, sortOrder: 1 }) // 事务内读当前块
      .mockResolvedValueOnce(itemRow({ dayId: 200, sortOrder: 1, version: 4 })) // 事务后读最新行
    // 目标天（含刚落位的块 9）：按 sortOrder,id 排 → 201(0) 9(1) 202(1) 203(2)
    // 源天：10(0) 11(2) —— 11 需要被重排到 1
    txMock.spacePlanItem.findMany.mockImplementation(async (args: { where?: { dayId?: number } }) => {
      if (args?.where?.dayId === 200) {
        return [
          { id: 201, sortOrder: 0 },
          { id: 9, sortOrder: 1 },
          { id: 202, sortOrder: 1 },
          { id: 203, sortOrder: 2 },
        ]
      }
      return [
        { id: 10, sortOrder: 0 },
        { id: 11, sortOrder: 2 },
      ]
    })
    prismaMock.spacePlanDay.findMany.mockResolvedValue([
      dayRow({ id: 200, sortOrder: 1 }),
      dayRow({ id: 100, sortOrder: 0, items: [] }),
    ])
    txMock.spacePlanEvent.create.mockResolvedValue({ id: 88 })

    const result = await repo.moveItem(1, 9, 'alice', 200, 1)

    expect(result.moved).toBe(true)
    expect(result.eventId).toBe(88)
    expect(result.days.map((day) => day.id)).toEqual([200, 100])

    // ① 落位那一次（dayId 改了，但 version 由后面的重排统一 +1，避免重复加两次）
    const landing = txMock.spacePlanItem.update.mock.calls[0][0] as { where: { id: number }; data: Record<string, unknown> }
    expect(landing.where.id).toBe(9)
    expect(landing.data).toEqual({ dayId: 200, sortOrder: 1 })

    // ② 被移动的块恰好落在 index 1 = 自己的 sortOrder：仍然必须 +1（dayId 变了），且只加一次
    const moved = versionedUpdatesOf(9)
    expect(moved).toHaveLength(1)
    expect(moved[0].data).toEqual({ sortOrder: 1, version: { increment: 1 }, updatedBy: 'alice' })

    // ③ 目标天里原本就在正确位置的 201 不动；202/203 被挤位 → +1
    expect(updatesOf(201)).toHaveLength(0)
    expect(versionedUpdatesOf(202)[0].data).toEqual({ sortOrder: 2, version: { increment: 1 }, updatedBy: 'alice' })
    expect(versionedUpdatesOf(203)[0].data).toEqual({ sortOrder: 3, version: { increment: 1 }, updatedBy: 'alice' })

    // ④ 源天：10 不动，11 从 2 → 1
    expect(updatesOf(10)).toHaveLength(0)
    expect(versionedUpdatesOf(11)[0].data).toEqual({ sortOrder: 1, version: { increment: 1 }, updatedBy: 'alice' })

    // ⑤ 事件带「受影响天 + 目标天最终顺序」，供客户端校正本地文档
    const event = txMock.spacePlanEvent.create.mock.calls[0][0].data
    expect(event.action).toBe('item.reorder')
    expect(event.payload).toMatchObject({ id: 9, dayId: 200, sourceDayId: 100, order: [201, 9, 202, 203] })
    expect(event.payload.dayIds).toEqual([200, 100])
  })

  it('同天原地挪（序号没变）也 +1 version —— dayId/sortOrder 语义上仍是内容变化', async () => {
    const repo = new PrismaSpacePlanCollabRepository()
    txMock.spacePlanItem.findUnique
      .mockResolvedValueOnce({ id: 9, dayId: 200, sortOrder: 1 })
      .mockResolvedValueOnce(itemRow({ dayId: 200, sortOrder: 1, version: 4 }))
    txMock.spacePlanItem.findMany.mockResolvedValue([
      { id: 201, sortOrder: 0 },
      { id: 9, sortOrder: 1 },
      { id: 202, sortOrder: 2 },
    ])
    prismaMock.spacePlanDay.findMany.mockResolvedValue([dayRow({ id: 200 })])

    await repo.moveItem(1, 9, 'alice', 200, 1)

    const moved = versionedUpdatesOf(9)
    expect(moved).toHaveLength(1)
    expect(moved[0].data).toEqual({ sortOrder: 1, version: { increment: 1 }, updatedBy: 'alice' })
    // 其余块序号没变 → 一次都不更新
    expect(updatesOf(201)).toHaveLength(0)
    expect(updatesOf(202)).toHaveLength(0)
    // 落位 1 次 + 顺序确认 1 次（顺序没变也不会重复加 version）
    expect(txMock.spacePlanItem.update).toHaveBeenCalledTimes(2)
  })
})

describe('旧计划补骨架：只补空，不覆盖已排好的天', () => {
  const itinerary = buildItinerary({
    destination: '泉州',
    startDate: '2026-12-18',
    endDate: '2026-12-20',
    budget: 2000,
  })
  // 引擎：3 天（抵达泉州 3 块 / 自由安排 4 块 / 返程 3 块）
  const dayDates = itinerary.days.map((day) => day.date)
  const engineItemCount = itinerary.days.reduce((sum, day) => sum + day.items.length, 0)

  it('已排好的天跳过；空天补块并只填空字段；缺的天按日期新建；事件记录补了几天', async () => {
    const repo = new PrismaSpacePlanCollabRepository()
    expect(dayDates).toEqual(['2026-12-18', '2026-12-19', '2026-12-20'])
    expect(engineItemCount).toBe(10)

    const existing = [
      // Day1 已排好（2 块）→ 整天空过
      { id: 500, date: ymd(2026, 12, 18), title: '抵达泉州', theme: '第一晚', summary: '旧文案', sortOrder: 0, _count: { items: 2 } },
      // Day2 是空天（0 块）→ 补 4 块，标题/主题/简介都是空 → 用引擎的
      { id: 501, date: ymd(2026, 12, 19), title: null, theme: null, summary: null, sortOrder: 1, _count: { items: 0 } },
      // Day3 不存在 → 新建
    ]
    txMock.spacePlanDay.findMany
      .mockResolvedValueOnce(existing) // 事务内读已有天
      .mockResolvedValueOnce([dayRow({ id: 500 })]) // 事务后 findDays
    txMock.spacePlanEvent.create.mockResolvedValue({ id: 66 })

    const result = await repo.fillSkeleton(1, itinerary, 'alice')

    expect(result.createdDays).toBe(1)
    expect(result.filledDays).toBe(1)
    expect(result.skippedDays).toBe(1)
    expect(result.createdItems).toBe(engineItemCount - 3) // Day1 的 3 块被跳过
    expect(result.eventId).toBe(66)
    expect(result.truncated).toBe(false)

    // 只新建了一天：Day3，序号用引擎给的槽位 3（引擎的 sortOrder 是 1-based，未被占用就直接用）
    expect(txMock.spacePlanDay.create).toHaveBeenCalledTimes(1)
    const created = txMock.spacePlanDay.create.mock.calls[0][0].data
    expect(created.sortOrder).toBe(3)
    expect(created.title).toBe('返程')
    // @db.Date 用本地 0 点构造（见仓库的 ymdToDate 约定）
    const createdDate = created.date as Date
    expect(createdDate instanceof Date).toBe(true)
    expect([createdDate.getFullYear(), createdDate.getMonth() + 1, createdDate.getDate()]).toEqual([2026, 12, 20])

    // 空天被补：天字段只在为空时写，且 version +1（行确实变了）
    expect(txMock.spacePlanDay.update).toHaveBeenCalledTimes(1)
    const patched = txMock.spacePlanDay.update.mock.calls[0][0]
    expect(patched.where.id).toBe(501)
    expect(patched.data).toMatchObject({
      title: itinerary.days[1].title,
      theme: itinerary.days[1].theme,
      summary: itinerary.days[1].summary,
      version: { increment: 1 },
      updatedBy: 'alice',
    })

    // 已排好的 Day1 完全没碰（无 update、无 item.create 挂到它下面）
    const dayCreates = txMock.spacePlanItem.create.mock.calls.map((c) => c[0].data.dayId)
    expect(dayCreates).not.toContain(500)
    expect(dayCreates.filter((id) => id === 501)).toHaveLength(4)
    expect(dayCreates.filter((id) => id === 300)).toHaveLength(3)

    const event = txMock.spacePlanEvent.create.mock.calls[0][0].data
    expect(event.action).toBe('plan.regenerate')
    expect(event.payload).toMatchObject({
      createdDays: 1,
      filledDays: 1,
      skippedDays: 1,
      createdItems: 7,
      engineVersion: 1,
    })
    // 有写入才补 Yjs 文档行
    expect(txMock.spacePlanDoc.upsert).toHaveBeenCalledTimes(1)
  })

  it('三天都已排好 → 什么都不写（不建行、不追加事件），返回 skipped=3', async () => {
    const repo = new PrismaSpacePlanCollabRepository()
    txMock.spacePlanDay.findMany
      .mockResolvedValueOnce(
        dayDates.map((date, index) => ({
          id: 500 + index,
          date: ymd(Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10))),
          title: '已有标题',
          theme: null,
          summary: null,
          sortOrder: index,
          _count: { items: 1 },
        })),
      )
      .mockResolvedValueOnce([])

    const result = await repo.fillSkeleton(1, itinerary, 'alice')

    expect(result).toMatchObject({ createdDays: 0, filledDays: 0, skippedDays: 3, createdItems: 0, eventId: null })
    expect(txMock.spacePlanDay.create).not.toHaveBeenCalled()
    expect(txMock.spacePlanItem.create).not.toHaveBeenCalled()
    expect(txMock.spacePlanEvent.create).not.toHaveBeenCalled()
    expect(txMock.spacePlanDoc.upsert).not.toHaveBeenCalled()
  })
})

describe('regenerateSkeleton 的日期前置条件', () => {
  it('计划连开始日期都没有 → 抛 PlanValidationError（路由转 400，前端禁用按钮）', async () => {
    const planRepo = {
      findById: vi.fn(async () => planRecord({ startDate: null, endDate: null })),
      update: vi.fn(),
    }
    const collabRepo = { fillSkeleton: vi.fn() }
    const service = new SpacePlanCollabService(planRepo as never, collabRepo as never)

    await expect(
      service.regenerateSkeleton({ username: 'alice', userId: 7 }, 1, 1),
    ).rejects.toBeInstanceOf(PlanValidationError)
    expect(collabRepo.fillSkeleton).not.toHaveBeenCalled()
  })

  it('老计划没有 planMeta → 把这次生成用的输入写回 planMeta（下次生成/转换同一口径）', async () => {
    const planRepo = {
      findById: vi.fn(async () => planRecord({ planMeta: null })),
      update: vi.fn(async () => undefined),
    }
    const collabRepo = {
      fillSkeleton: vi.fn(async () => ({ days: [], createdDays: 0, filledDays: 0, skippedDays: 0, createdItems: 0, eventId: null, truncated: false })),
      lastEventId: vi.fn(async () => 0),
    }
    const service = new SpacePlanCollabService(planRepo as never, collabRepo as never)

    await service.regenerateSkeleton({ username: 'alice', userId: 7 }, 1, 1)

    expect(planRepo.update).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ planMeta: expect.objectContaining({ engineVersion: 1, generatedAt: expect.any(String) }) }),
    )
  })

  it('用计划的起止日期 + planMeta（节奏/兴趣）调同一个引擎；只有开始日期时按一日游生成', async () => {
    const planRepo = {
      findById: vi.fn(async () => planRecord({ startDate: '2026-12-18T00:00:00.000Z', endDate: null, planMeta: { pace: 'RELAXED', interests: ['美食'], transportMode: 'FLIGHT', departureCity: '上海' } })),
      update: vi.fn(async () => undefined),
    }
    const collabRepo = {
      fillSkeleton: vi.fn(async () => ({
        days: [],
        createdDays: 1,
        filledDays: 0,
        skippedDays: 0,
        createdItems: 3,
        eventId: 12,
        truncated: false,
      })),
      lastEventId: vi.fn(async () => 12),
    }
    const service = new SpacePlanCollabService(planRepo as never, collabRepo as never)

    const result = await service.regenerateSkeleton({ username: 'alice', userId: 7 }, 1, 1)

    const itinerary = (collabRepo.fillSkeleton.mock.calls[0] as unknown as [
      number,
      { dayCount: number; days: Array<{ date: string; items: Array<{ kind: string }> }> },
      string,
    ])[1]
    expect(itinerary.dayCount).toBe(1)
    expect(itinerary.days[0].date).toBe('2026-12-18')
    expect(itinerary.days[0].items.some((entry: { kind: string }) => entry.kind === 'TRANSPORT')).toBe(true)
    expect(result.createdDays).toBe(1)
    expect(result.lastEventId).toBe(12)
    // 计划本来就有 planMeta：不重复写（只有老计划缺 planMeta 时才补）
    expect(planRepo.update).not.toHaveBeenCalled()
  })
})
