/**
 * 数据看板 · 服务端聚合（O1）
 *
 * 为什么要有这个模块：「花费」曾经是看板前端逐本旅行拉 GET /api/travels/:id/expenses
 * 再自己相加（N+1：N 段旅程 = N 个请求，旅行多的账号首页要打几十个请求）。
 * 现在把「已记账合计 / 预算合计 / 旅行天数 / 近 12 个月按月聚合」放到服务端，
 * 由 1 条合计 SQL + 1 条按月聚合 SQL 算完，前端只读字段，不再逐本循环。
 *
 * 口径（与前端 dashboard-data.ts 的北京时间归月保持一致）：
 *  · 日期在库里存的是「本地日历日的零点瞬刻」（2026-03-12 00:00 +08:00 = 03-11T16:00Z），
 *    所以归月必须按本地日历月，不能按 UTC 月；
 *  · MySQL 会话时区 = 系统时区（Asia/Shanghai），DATE_FORMAT 直接给出本地月；
 *    前端用「+8h 固定偏移 + getUTC*」得到同一个 'YYYY-MM'，两端口径一致；
 *  · totalExpenseCents 只算已记账（Expense 行），budgetCents 只算填过预算的旅行 ——
 *    两者刻意分离，不做「预算 vs 已花」的减法（看板要分别展示）；
 *  · travelDays 与 /api/me 的 summary.travelDays 同口径：有起止日期的旅行（含首尾）累计，
 *    没有日期数据时为 0（调用方按「无数据」处理）。
 *
 * 纯函数（月份窗口、补 0、行映射）单独导出，便于单测覆盖跨年 / 空数据 / 补 0 等边界。
 */
import { prisma } from '../../db'

/** 北京时间固定偏移：归月与前端 dashboard-data.ts 用同一套算法（不依赖运行环境时区） */
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000

/** 趋势图窗口：最近 12 个月（含当前月） */
export const MONTH_WINDOW = 12
/** 为了给出「较上期」对比，额外多查 12 个月（只在服务端用，按月明细只下发近 12 个） */
const MONTH_WINDOW_WITH_PREVIOUS = MONTH_WINDOW * 2

export interface DashboardMonthlyPoint {
  /** 'YYYY-MM'（本地日历月） */
  month: string
  /** 该月出发的旅行数 */
  trips: number
  /** 该月已记账花销（分） */
  expenseCents: number
}

/** 按月聚合的原始行（SQL 里 SUM 出来的是 BIGINT，统一在 map 层转 number） */
export interface MonthlyAggregateRow {
  month: string | null
  trips: number | bigint | string | null
  cents: number | bigint | string | null
}

/** 合计行（一条 SQL 的标量子查询） */
export interface TotalsAggregateRow {
  totalExpenseCents: number | bigint | string | null
  expenseCount: number | bigint | string | null
  budgetCents: number | bigint | string | null
  travelDays: number | bigint | string | null
}

export interface DashboardAggregate {
  /** 已记账金额合计（分） */
  totalExpenseCents: number
  /** 有预算的旅行预算合计（分） */
  budgetCents: number
  /** 已记账条数 */
  expenseCount: number
  /** 有起止日期的旅行累计天数（无日期数据时为 0） */
  travelDays: number
  /** 近 12 个月（含 0 月，按时间正序） */
  monthly: DashboardMonthlyPoint[]
  /** 再往前 12 个月的合计，用于「较上期」对比 */
  previous: { trips: number; expenseCents: number }
}

/** BIGINT / DECIMAL / string 统一安全转 number（非法值一律归 0，不抛错） */
export function toSafeInt(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value) : 0
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value)
    return Number.isFinite(n) ? Math.round(n) : 0
  }
  return 0
}

/** 毫秒时间戳 → 本地（+08）日历月 'YYYY-MM' */
export function monthKeyFromMs(ms: number): string {
  const d = new Date(ms + SHANGHAI_OFFSET_MS)
  const year = d.getUTCFullYear()
  const month = String(d.getUTCMonth() + 1).padStart(2, '0')
  return year + '-' + month
}

/** 在 'YYYY-MM' 上做加减（跨年安全） */
export function shiftMonthKey(key: string, delta: number): string {
  const year = Number(key.slice(0, 4))
  const month = Number(key.slice(5, 7))
  const total = year * 12 + (month - 1) + delta
  const nextYear = Math.floor(total / 12)
  const nextMonth = ((total % 12) + 12) % 12 + 1
  return String(nextYear) + '-' + String(nextMonth).padStart(2, '0')
}

/**
 * 以 nowMs 所在月为末月，向前取 count 个月（正序：旧 → 新）。
 * 窗口内每个月都出现（含 0 月），这样图表能看出「没有出发的月份」。
 */
export function buildMonthWindow(nowMs: number, count = MONTH_WINDOW): string[] {
  const size = Math.max(0, Math.floor(count))
  if (size === 0) return []
  const anchor = monthKeyFromMs(nowMs)
  const out: string[] = []
  for (let i = size - 1; i >= 0; i -= 1) out.push(shiftMonthKey(anchor, -i))
  return out
}

/**
 * 把 SQL 聚合行按给定月份窗口补 0 展开。
 * rows 里出现但不在窗口内的月份会被忽略（窗口外不参与图表）；
 * 同一月份出现多行时求和（UNION 两支理论上不重复，这里防御性相加）。
 */
export function fillMonthlyPoints(
  months: string[],
  rows: MonthlyAggregateRow[],
): DashboardMonthlyPoint[] {
  const trips = new Map<string, number>()
  const cents = new Map<string, number>()
  for (const row of rows) {
    const month = typeof row?.month === 'string' ? row.month.trim() : ''
    if (!month) continue
    trips.set(month, (trips.get(month) ?? 0) + toSafeInt(row.trips))
    cents.set(month, (cents.get(month) ?? 0) + toSafeInt(row.cents))
  }
  return months.map((month) => ({
    month,
    trips: trips.get(month) ?? 0,
    expenseCents: cents.get(month) ?? 0,
  }))
}

/** 合计行 → 对外字段（预算与已记账刻意分开，任何一方缺失都只归零自己） */
export function mapTotalsRow(row: TotalsAggregateRow | undefined | null): {
  totalExpenseCents: number
  budgetCents: number
  expenseCount: number
  travelDays: number
} {
  return {
    totalExpenseCents: Math.max(0, toSafeInt(row?.totalExpenseCents)),
    budgetCents: Math.max(0, toSafeInt(row?.budgetCents)),
    expenseCount: Math.max(0, toSafeInt(row?.expenseCount)),
    travelDays: Math.max(0, toSafeInt(row?.travelDays)),
  }
}

/** 把「24 个月」切成「近 12 个月明细 + 前 12 个月合计」 */
export function splitWindows(points: DashboardMonthlyPoint[]): {
  monthly: DashboardMonthlyPoint[]
  previous: { trips: number; expenseCents: number }
} {
  const cut = Math.max(0, points.length - MONTH_WINDOW)
  const earlier = points.slice(0, cut)
  const monthly = points.slice(cut)
  const previous = earlier.reduce(
    (acc, point) => ({
      trips: acc.trips + point.trips,
      expenseCents: acc.expenseCents + point.expenseCents,
    }),
    { trips: 0, expenseCents: 0 },
  )
  return { monthly, previous }
}

/** 空聚合（未登录 / 没有任何账本）：窗口仍然补满 0，图表结构不塌 */
export function emptyAggregate(nowMs = Date.now()): DashboardAggregate {
  const months = buildMonthWindow(nowMs, MONTH_WINDOW)
  return {
    totalExpenseCents: 0,
    budgetCents: 0,
    expenseCount: 0,
    travelDays: 0,
    monthly: fillMonthlyPoints(months, []),
    previous: { trips: 0, expenseCents: 0 },
  }
}

/**
 * 服务端聚合（1 条合计 SQL + 1 条按月 SQL，无逐本循环）。
 *
 * 只统计「我名下的旅行」：账本/预算是私人财务，不把别人公开旅行的花费算进我的看板。
 * 这也与 /api/me、travel-stats 的主口径（ownerId）一致。
 */
export async function getDashboardAggregate(
  userId?: number | null,
  nowMs = Date.now(),
): Promise<DashboardAggregate> {
  const months = buildMonthWindow(nowMs, MONTH_WINDOW_WITH_PREVIOUS)
  if (!userId) return emptyAggregate(nowMs)

  const start = months[0] + '-01'
  const [totalsRows, monthlyRows] = await Promise.all([
    prisma.$queryRaw<TotalsAggregateRow[]>`
      SELECT
        CAST(COALESCE((SELECT SUM(e.amountCents) FROM Expense e
          INNER JOIN Travel t ON t.id = e.travelId WHERE t.ownerId = ${userId}), 0) AS SIGNED) AS totalExpenseCents,
        CAST(COALESCE((SELECT COUNT(*) FROM Expense e
          INNER JOIN Travel t ON t.id = e.travelId WHERE t.ownerId = ${userId}), 0) AS SIGNED) AS expenseCount,
        CAST(COALESCE((SELECT SUM(ROUND(t.budget * 100)) FROM Travel t
          WHERE t.ownerId = ${userId} AND t.budget IS NOT NULL), 0) AS SIGNED) AS budgetCents,
        CAST(COALESCE((SELECT SUM(GREATEST(1, DATEDIFF(COALESCE(t.endDate, t.startDate), t.startDate) + 1))
          FROM Travel t WHERE t.ownerId = ${userId} AND t.startDate IS NOT NULL), 0) AS SIGNED) AS travelDays
    `,
    /**
     * 一支查「出发月」，一支查「记账月」（happenedAt 缺失时回退到出发月），
     * UNION ALL 后按月求和 —— 一次往返拿到两条曲线。
     */
    prisma.$queryRaw<MonthlyAggregateRow[]>`
      SELECT m.month AS month,
             CAST(SUM(m.trips) AS SIGNED) AS trips,
             CAST(SUM(m.cents) AS SIGNED) AS cents
      FROM (
        SELECT DATE_FORMAT(t.startDate, '%Y-%m') AS month, 1 AS trips, 0 AS cents
        FROM Travel t
        WHERE t.ownerId = ${userId} AND t.startDate IS NOT NULL AND t.startDate >= ${start}
        UNION ALL
        SELECT DATE_FORMAT(COALESCE(e.happenedAt, t.startDate), '%Y-%m') AS month, 0 AS trips, e.amountCents AS cents
        FROM Expense e
        INNER JOIN Travel t ON t.id = e.travelId
        WHERE t.ownerId = ${userId}
          AND COALESCE(e.happenedAt, t.startDate) >= ${start}
      ) m
      GROUP BY m.month
      ORDER BY m.month
    `,
  ])

  const points = fillMonthlyPoints(months, monthlyRows ?? [])
  const split = splitWindows(points)
  return {
    ...mapTotalsRow(totalsRows?.[0]),
    monthly: split.monthly,
    previous: split.previous,
  }
}

/**
 * 聚合 → 响应字段（GET /api/dashboard 的 additive 契约）。
 * 聚合不可用时返回空对象：字段整块缺席，老客户端忽略、新客户端按「无数据」渲染。
 */
export function aggregateResponseFields(aggregate: DashboardAggregate | null): Record<string, unknown> {
  if (!aggregate) return {}
  return {
    totalExpenseCents: aggregate.totalExpenseCents,
    budgetCents: aggregate.budgetCents,
    expenseCount: aggregate.expenseCount,
    travelDays: aggregate.travelDays,
    monthly: aggregate.monthly,
    previous: aggregate.previous,
  }
}

