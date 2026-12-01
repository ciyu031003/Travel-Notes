/**
 * 数据看板 · 数据契约
 *
 * 数据源全是既有接口，本文件只描述它们的响应形态：
 *   · /api/dashboard   —— 旅行 / 城市 / 照片 / 省份 / 旅行类型（lib/services/dashboard.service.ts）
 *                         + 花费/预算/天数/按月聚合（O1，lib/modules/dashboard/aggregate.ts）
 *   · /api/me          —— summary（与「我的」页同一份统计事实源）
 *   · /api/travels     —— 最近动态与「城市分布」的 location 原文（Travel 行 + 旧文章合并）
 *
 * 2026-12-01（O1）起，花费不再由前端逐本拉 /api/travels/:id/expenses 聚合，
 * 而是消费 /api/dashboard 的 totalExpenseCents / budgetCents / monthly 等字段；
 * 这些字段是 additive 的 —— 老客户端忽略它们，新客户端在字段缺失时按「无数据」渲染。
 */

/** /api/dashboard 的 travelPosts 元素（Travel 行映射出的假文章，或旧 Post） */
export interface DashboardTravelPost {
  id?: number
  slug?: string
  title?: string
  /** Travel 行 = startDate；旧文章 = Post.date */
  date?: string
  location?: string | null
  cover?: string | null
  /** 仅 Travel 行映射出来的元素带这个字段 → 用来区分「有账本」的旅行 */
  confirmed?: boolean
  type?: string
}

export interface DashboardTypeStat {
  type: string
  count: number
}

/** /api/dashboard → monthly 元素（近 12 个月，含 0 月） */
export interface DashboardMonthlyPoint {
  /** 'YYYY-MM'（本地日历月） */
  month: string
  /** 该月出发的旅行数 */
  trips: number
  /** 该月已记账花销（分） */
  expenseCents: number
}

/** GET /api/dashboard */
export interface DashboardData {
  provinceStats: Array<{ name: string; count: number }>
  provincesVisitedCount: number
  travelCount: number
  /** 城市去重口径（与「我的」页同源） */
  placeCount?: number
  totalPhotos: number
  momentCount: number
  totalLikes: number
  travelPosts?: DashboardTravelPost[]
  travelTypeStats?: DashboardTypeStat[]
  /**
   * ↓ O1 服务端聚合（老服务端没有这些字段 → undefined）。
   * 三个金额字段都是「分」，展示前除以 100。
   */
  totalExpenseCents?: number
  budgetCents?: number
  expenseCount?: number
  /** 有起止日期的旅行累计天数（与 /api/me 的 summary.travelDays 同口径） */
  travelDays?: number
  monthly?: DashboardMonthlyPoint[]
  /** 再往前 12 个月的合计（趋势「较上期」） */
  previous?: { trips: number; expenseCents: number }
}

/** GET /api/me → data.summary */
export interface DashboardSummary {
  travelCount?: number
  placeCount?: number
  photoCount?: number
  /** 有起止日期的旅行累计天数；无日期数据时为 null */
  travelDays?: number | null
  provinceCount?: number
  momentCount?: number
  likeCount?: number
}

/** GET /api/me（apiFetch 会把 { success, data } 拆开，这里就是 profile 本体） */
export interface MeProfile {
  summary?: DashboardSummary
}

/** GET /api/travels */
export interface TravelsResponse {
  posts?: DashboardTravelPost[]
}
