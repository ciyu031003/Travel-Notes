/**
 * 数据看板 · 数据契约（只读现有接口，不新增后端字段）
 *
 * 三个数据源全是仓库里已有的接口，本文件只描述它们的响应形态：
 *   · /api/dashboard   —— 旅行 / 城市 / 照片 / 省份 / 旅行类型（lib/services/dashboard.service.ts）
 *   · /api/me          —— summary（天数真正来源，与「我的」页同一份统计事实源）
 *   · /api/travels     —— 最近动态与「城市分布」的 location 原文（Travel 行 + 旧文章合并）
 *   · /api/travels/:id/expenses —— 已记账花销（逐本旅行，见 use-expense-summary.ts）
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

export type ExpenseStatus = 'idle' | 'loading' | 'ready' | 'partial' | 'error'

/** 逐本旅行账本聚合（前端汇总；无服务端聚合接口） */
export interface ExpenseSummary {
  status: ExpenseStatus
  /** 已记账金额合计（元） */
  total: number
  /** 已记账条数 */
  count: number
  /** 预算合计（元）；没填过预算的旅行不计入 */
  budgetTotal: number
  /** 'YYYY-MM' → 金额（元）；月份取 happenedAt，缺失时回退到出发月 */
  byMonth: Record<string, number>
  /** 参与统计的旅行本数 */
  travelsCounted: number
  /** 超过上限只统计最近 N 本（旅行太多时避免一次打几十个请求） */
  truncated: boolean
}
