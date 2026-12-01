/**
 * O2 拖拽排序的落位语义单测（repository.moveItem）。
 *
 * 旧实现把客户端给的 sortOrder 直接写进目标天，再按 (sortOrder, id) 重排 ——
 * 目标天其余块的序号是 0..n-1 连续整数，写一个相同的号会撞号，最终位置由 id 大小决定：
 * 「把新块拖到老块后面」有时会落错。O2 把 sortOrder 定义成**目标天内的插入位置**，
 * 先插到第 index 位再统一重排，落位与 id 无关。这里钉住三种情况：
 *   1) 拖到中间（被拖块 id 比邻居都大也要落在中间）；
 *   2) 拖到末尾（超出范围自动夹取）；
 *   3) 跨天插入（源天压实成 0..n-1，目标天按插入位重排）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { prismaMock, txMock } = vi.hoisted(() => {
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
  return { prismaMock, txMock }
})

vi.mock('@/lib/db', () => ({ prisma: prismaMock }))

import { PrismaSpacePlanCollabRepository } from '@/lib/modules/space/space-plan-collab.repository'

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
    title: '逛展',
    place: null,
    costCents: null,
    note: null,
    detail: null,
    done: false,
    doneBy: null,
    sortOrder: 0,
    version: 2,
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
    title: '第二天',
    theme: null,
    summary: null,
    sortOrder: 0,
    version: 1,
    updatedBy: 'alice',
    updatedAt: new Date('2026-11-28T04:00:00.000Z'),
    items: [],
    ...overrides,
  }
}

function updatesOf(itemId: number) {
  return txMock.spacePlanItem.update.mock.calls
    .map((call) => call[0] as { where: { id: number }; data: Record<string, unknown> })
    .filter((arg) => arg.where?.id === itemId)
}

function versionedUpdatesOf(itemId: number) {
  return updatesOf(itemId).filter((arg) => arg.data.version !== undefined)
}

beforeEach(() => {
  vi.clearAllMocks()
  txMock.spacePlanEvent.create.mockResolvedValue({ id: 70 })
  txMock.spacePlanItem.update.mockResolvedValue({ id: 1 })
  txMock.spacePlanItemMedia.findMany.mockResolvedValue([])
  txMock.spacePlanDoc.upsert.mockResolvedValue({ planId: 1 })
  prismaMock.spacePlanDay.findMany.mockResolvedValue([dayRow()])
})

describe('moveItem：sortOrder = 目标天内的最终插入位置', () => {
  it('拖到中间：被拖块 id 比邻居都大也落在第 2 位（不再由 id 决胜）', async () => {
    const repo = new PrismaSpacePlanCollabRepository()
    txMock.spacePlanItem.findUnique
      .mockResolvedValueOnce({ id: 999, dayId: 200, sortOrder: 2 }) // 事务内读当前块
      .mockResolvedValueOnce(itemRow({ id: 999, sortOrder: 1, version: 3 })) // 事务后读最新行
    // 目标天（不含自己）按序号排：201(0) 202(1) 203(2)
    txMock.spacePlanItem.findMany.mockResolvedValue([
      { id: 201, sortOrder: 0 },
      { id: 202, sortOrder: 1 },
      { id: 203, sortOrder: 2 },
    ])

    await repo.moveItem(1, 999, 'alice', 200, 1)

    // 落位：插到第 1 位（201 之后、202 之前），与 999 的 id 大小无关
    expect(txMock.spacePlanEvent.create.mock.calls[0][0].data.payload.order).toEqual([201, 999, 202, 203])
    expect(txMock.spacePlanItem.update.mock.calls[0][0].data).toEqual({ dayId: 200, sortOrder: 1 })
    // 被拖块 +1 version，且写的是最终序号
    expect(versionedUpdatesOf(999)[0].data).toEqual({ sortOrder: 1, version: { increment: 1 }, updatedBy: 'alice' })
    // 被挤开的 202、203 各 +1 version；201 序号没变，不碰
    expect(updatesOf(201)).toHaveLength(0)
    expect(versionedUpdatesOf(202)[0].data).toEqual({ sortOrder: 2, version: { increment: 1 }, updatedBy: 'alice' })
    expect(versionedUpdatesOf(203)[0].data).toEqual({ sortOrder: 3, version: { increment: 1 }, updatedBy: 'alice' })
    // 事件里带上插入位，实时端/客户端都能复算
    const payload = txMock.spacePlanEvent.create.mock.calls[0][0].data.payload
    expect(payload).toMatchObject({ id: 999, dayId: 200, index: 1 })
  })

  it('拖到末尾：超出目标天长度的 index 自动夹到末尾，其余块序号不变就不动', async () => {
    const repo = new PrismaSpacePlanCollabRepository()
    txMock.spacePlanItem.findUnique
      .mockResolvedValueOnce({ id: 9, dayId: 200, sortOrder: 0 })
      .mockResolvedValueOnce(itemRow({ id: 9, sortOrder: 3, version: 3 }))
    txMock.spacePlanItem.findMany.mockResolvedValue([
      { id: 201, sortOrder: 0 },
      { id: 202, sortOrder: 1 },
      { id: 203, sortOrder: 2 },
    ])

    await repo.moveItem(1, 9, 'alice', 200, 99)

    expect(txMock.spacePlanEvent.create.mock.calls[0][0].data.payload.order).toEqual([201, 202, 203, 9])
    expect(txMock.spacePlanItem.update.mock.calls[0][0].data).toEqual({ dayId: 200, sortOrder: 3 })
    expect(versionedUpdatesOf(9)[0].data).toEqual({ sortOrder: 3, version: { increment: 1 }, updatedBy: 'alice' })
    // 201/202/203 序号本来就是 0/1/2，全部不碰
    expect(txMock.spacePlanItem.update).toHaveBeenCalledTimes(2)
  })

  it('跨天：目标天按插入位重排，源天压实成 0..n-1，返回两天最新行', async () => {
    const repo = new PrismaSpacePlanCollabRepository()
    txMock.spacePlanItem.findUnique
      .mockResolvedValueOnce({ id: 9, dayId: 100, sortOrder: 1 })
      .mockResolvedValueOnce(itemRow({ id: 9, dayId: 200, sortOrder: 0, version: 5 }))
    txMock.spacePlanItem.findMany.mockImplementation(async (args: { where?: { dayId?: number } }) => {
      if (args?.where?.dayId === 200) {
        return [
          { id: 201, sortOrder: 0 },
          { id: 202, sortOrder: 1 },
        ]
      }
      return [
        { id: 10, sortOrder: 0 },
        { id: 9, sortOrder: 1 },
        { id: 12, sortOrder: 2 },
      ]
    })
    prismaMock.spacePlanDay.findMany.mockResolvedValue([dayRow({ id: 200 }), dayRow({ id: 100 })])

    const result = await repo.moveItem(1, 9, 'alice', 200, 0)

    expect(txMock.spacePlanEvent.create.mock.calls[0][0].data.payload.order).toEqual([9, 201, 202])
    expect(result.days.map((day) => day.id)).toEqual([200, 100])
    // 目标天：9 落到 0，201/202 各往后一位
    expect(versionedUpdatesOf(9)[0].data).toEqual({ sortOrder: 0, version: { increment: 1 }, updatedBy: 'alice' })
    expect(versionedUpdatesOf(201)[0].data).toEqual({ sortOrder: 1, version: { increment: 1 }, updatedBy: 'alice' })
    expect(versionedUpdatesOf(202)[0].data).toEqual({ sortOrder: 2, version: { increment: 1 }, updatedBy: 'alice' })
    // 源天：10 序号没变不动，12 从 2 → 1
    expect(updatesOf(10)).toHaveLength(0)
    expect(versionedUpdatesOf(12)[0].data).toEqual({ sortOrder: 1, version: { increment: 1 }, updatedBy: 'alice' })
  })
})
