import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * 数据看板服务端聚合口径（O1）。
 *
 * 背景：看板「花费」此前是前端逐本旅行拉 /api/travels/:id/expenses 再相加
 * （17 段旅程 = 17 个请求）。现在由 lib/modules/dashboard/aggregate.ts 用
 * 「1 条合计 SQL + 1 条按月 SQL」算完，这里锁住容易错的几处口径：
 *  · 月份窗口固定 12 个、以当前月为末月，跨年连续不断档；
 *  · 没有数据的月份补 0（图表要看"没出发的月份"）；
 *  · 预算（budgetCents）与已记账（totalExpenseCents）**分离**，互不覆盖；
 *  · 窗口外的月份不参与统计；同一月份多行求和；
 *  · 聚合只发 2 条 SQL，绝不逐本旅行循环。
 */

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    $queryRaw: vi.fn(),
    travel: { findMany: vi.fn(), groupBy: vi.fn(), aggregate: vi.fn() },
    expense: { findMany: vi.fn(), groupBy: vi.fn(), aggregate: vi.fn() },
  },
}))

vi.mock('@/lib/db', () => ({ prisma: prismaMock }))

import {
  MONTH_WINDOW,
  buildMonthWindow,
  emptyAggregate,
  fillMonthlyPoints,
  getDashboardAggregate,
  mapTotalsRow,
  monthKeyFromMs,
  shiftMonthKey,
  splitWindows,
  toSafeInt,
} from '@/lib/modules/dashboard/aggregate'

/** 2026-11-15 12:00 +08:00 的毫秒值（本地日历月 = 2026-11） */
const NOW = Date.UTC(2026, 10, 15, 4, 0, 0)

beforeEach(() => {
  vi.clearAllMocks()
})

describe('monthKeyFromMs / shiftMonthKey', () => {
  it('按北京时间归月（库里的本地零点存成前一天 16:00Z）', () => {
    // 2026-11-30T16:00Z = 2026-12-01 00:00 +08 → 12 月，不是 11 月
    expect(monthKeyFromMs(Date.parse('2026-11-30T16:00:00.000Z'))).toBe('2026-12')
    // 2026-12-31T16:00Z = 2027-01-01 00:00 +08 → 跨年
    expect(monthKeyFromMs(Date.parse('2026-12-31T16:00:00.000Z'))).toBe('2027-01')
  })

  it('在 YYYY-MM 上加减跨年安全', () => {
    expect(shiftMonthKey('2026-01', -1)).toBe('2025-12')
    expect(shiftMonthKey('2026-12', 1)).toBe('2027-01')
    expect(shiftMonthKey('2026-06', -18)).toBe('2024-12')
  })
})

describe('buildMonthWindow', () => {
  it('以当前月为末月，固定 12 个连续月份（正序）', () => {
    const months = buildMonthWindow(NOW)
    expect(months).toHaveLength(MONTH_WINDOW)
    expect(months[months.length - 1]).toBe('2026-11')
    expect(months[0]).toBe('2025-12')
    expect(months).toEqual([
      '2025-12',
      '2026-01',
      '2026-02',
      '2026-03',
      '2026-04',
      '2026-05',
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
    ])
  })

  it('一月的窗口跨到上一年（不跳月）', () => {
    const jan = Date.UTC(2027, 0, 3) // 2027-01-03 UTC = 01-03 08:00 +08
    const months = buildMonthWindow(jan)
    expect(months[months.length - 1]).toBe('2027-01')
    expect(months[0]).toBe('2026-02')
    expect(new Set(months).size).toBe(12)
  })

  it('count=0 时返回空窗口（空数据不炸）', () => {
    expect(buildMonthWindow(NOW, 0)).toEqual([])
  })
})

describe('fillMonthlyPoints（补 0 / 窗口外忽略 / 多行求和）', () => {
  const months = ['2025-12', '2026-01', '2026-02']

  it('空数据：每个月份都补成 0（空数据不塌）', () => {
    expect(fillMonthlyPoints(months, [])).toEqual([
      { month: '2025-12', trips: 0, expenseCents: 0 },
      { month: '2026-01', trips: 0, expenseCents: 0 },
      { month: '2026-02', trips: 0, expenseCents: 0 },
    ])
  })

  it('命中月份填值，未命中补 0，月份顺序按窗口', () => {
    const points = fillMonthlyPoints(months, [
      { month: '2026-02', trips: 2, cents: 12300 },
      { month: '2025-12', trips: 1, cents: 500 },
    ])
    expect(points.map((p) => p.month)).toEqual(months)
    expect(points[0]).toEqual({ month: '2025-12', trips: 1, expenseCents: 500 })
    expect(points[1]).toEqual({ month: '2026-01', trips: 0, expenseCents: 0 })
    expect(points[2]).toEqual({ month: '2026-02', trips: 2, expenseCents: 12300 })
  })

  it('窗口外的月份丢弃（不污染图表）', () => {
    const points = fillMonthlyPoints(months, [
      { month: '2024-01', trips: 9, cents: 999 },
      { month: '2026-01', trips: 1, cents: 100 },
    ])
    expect(points.reduce((s, p) => s + p.trips, 0)).toBe(1)
    expect(points.reduce((s, p) => s + p.expenseCents, 0)).toBe(100)
  })

  it('同一月份出现多行时求和（UNION 两支重叠也正确）', () => {
    const points = fillMonthlyPoints(months, [
      { month: '2026-01', trips: 1, cents: 1000 },
      { month: '2026-01', trips: 2, cents: 2500 },
    ])
    expect(points[1]).toEqual({ month: '2026-01', trips: 3, expenseCents: 3500 })
  })

  it('BIGINT / 字符串 / null 混在一起也能安全转成数字', () => {
    const points = fillMonthlyPoints(months, [
      { month: '2026-02', trips: BigInt(3) as unknown as number, cents: '4200' as unknown as number },
      { month: null, trips: 5, cents: 1 },
      { month: '', trips: 5, cents: 1 },
    ])
    expect(points[2]).toEqual({ month: '2026-02', trips: 3, expenseCents: 4200 })
  })
})

describe('mapTotalsRow（预算 / 已记账分离）', () => {
  it('预算与已记账各自成列，不做减法', () => {
    const mapped = mapTotalsRow({
      totalExpenseCents: 290600,
      budgetCents: 1720000,
      expenseCount: 4,
      travelDays: 39,
    })
    expect(mapped).toEqual({
      totalExpenseCents: 290600,
      budgetCents: 1720000,
      expenseCount: 4,
      travelDays: 39,
    })
  })

  it('没有预算时只归零 budgetCents，已记账不受影响', () => {
    const mapped = mapTotalsRow({
      totalExpenseCents: 6600,
      budgetCents: null,
      expenseCount: 1,
      travelDays: 3,
    })
    expect(mapped.totalExpenseCents).toBe(6600)
    expect(mapped.budgetCents).toBe(0)
  })

  it('整行缺失（没有任何账本）→ 全 0，不抛错', () => {
    expect(mapTotalsRow(undefined)).toEqual({
      totalExpenseCents: 0,
      budgetCents: 0,
      expenseCount: 0,
      travelDays: 0,
    })
  })
})

describe('splitWindows / emptyAggregate', () => {
  it('24 个月切成「近 12 月明细 + 前 12 月合计」', () => {
    const window = buildMonthWindow(NOW, 24).map((month, index) => ({
      month,
      trips: index < 12 ? 2 : 1,
      expenseCents: index < 12 ? 100 : 700,
    }))
    const { monthly, previous } = splitWindows(window)
    expect(monthly).toHaveLength(12)
    expect(monthly[monthly.length - 1].month).toBe('2026-11')
    expect(monthly.reduce((s, p) => s + p.trips, 0)).toBe(12)
    expect(previous).toEqual({ trips: 24, expenseCents: 1200 })
  })

  it('不足 24 个月时全部算进当月明细，上期为 0', () => {
    const window = buildMonthWindow(NOW, 12).map((month) => ({
      month,
      trips: 1,
      expenseCents: 0,
    }))
    const { monthly, previous } = splitWindows(window)
    expect(monthly).toHaveLength(12)
    expect(previous).toEqual({ trips: 0, expenseCents: 0 })
  })

  it('空聚合仍然是 12 个月的补 0 结构', () => {
    const empty = emptyAggregate(NOW)
    expect(empty.monthly).toHaveLength(12)
    expect(empty.monthly.every((p) => p.trips === 0 && p.expenseCents === 0)).toBe(true)
    expect(empty.totalExpenseCents).toBe(0)
    expect(empty.budgetCents).toBe(0)
    expect(empty.previous).toEqual({ trips: 0, expenseCents: 0 })
  })
})

describe('getDashboardAggregate（不逐本循环）', () => {
  it('一条合计 + 一条按月：只发 2 条 SQL，不按旅行逐个查', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        { totalExpenseCents: BigInt(290600), budgetCents: '1720000', expenseCount: 4, travelDays: 39 },
      ])
      .mockResolvedValueOnce([
        { month: '2026-03', trips: 1, cents: 284000 },
        { month: '2026-11', trips: 2, cents: 6600 },
      ])

    const result = await getDashboardAggregate(1, NOW)

    expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(2)
    expect(prismaMock.travel.findMany).not.toHaveBeenCalled()
    expect(prismaMock.expense.findMany).not.toHaveBeenCalled()
    expect(result.totalExpenseCents).toBe(290600)
    expect(result.budgetCents).toBe(1720000)
    expect(result.expenseCount).toBe(4)
    expect(result.travelDays).toBe(39)
    expect(result.monthly).toHaveLength(12)
    const march = result.monthly.find((p) => p.month === '2026-03')
    expect(march).toEqual({ month: '2026-03', trips: 1, expenseCents: 284000 })
    const nov = result.monthly.find((p) => p.month === '2026-11')
    expect(nov).toEqual({ month: '2026-11', trips: 2, expenseCents: 6600 })
  })

  it('未登录（无 userId）不发 SQL，直接给 12 个月补 0', async () => {
    const result = await getDashboardAggregate(null, NOW)
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled()
    expect(result.monthly).toHaveLength(12)
    expect(result.totalExpenseCents).toBe(0)
  })
})

describe('toSafeInt', () => {
  it('大整数 / 字符串 / null / NaN 都安全', () => {
    expect(toSafeInt(BigInt(123))).toBe(123)
    expect(toSafeInt('456')).toBe(456)
    expect(toSafeInt(null)).toBe(0)
    expect(toSafeInt(undefined)).toBe(0)
    expect(toSafeInt(Number.NaN)).toBe(0)
    expect(toSafeInt('')).toBe(0)
  })
})
