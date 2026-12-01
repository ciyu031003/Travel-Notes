/**
 * /api/travels 的旅程元信息（O1）：日期区间 → 天数。
 *
 * 为什么单独抽出来：这份口径同时被接口（app/api/travels/route.ts）与单测使用，
 * 放在 route.ts 里既不好测，也会被 Next 的「route 只能导出 HTTP 方法 + 段配置」规矩限制。
 *
 * 口径（与行程生成/日期选择器一致）：
 *  · 含首尾：同一天出发当天返回 = 1 天（一日游不该显示 0 天）；
 *  · 跨年按自然日差计算，不区分夏令时（固定 86400000ms，本仓库日期一律本地日历日）；
 *  · 有开始日、没有结束日 → 回退 1 天（「出发了但还没排到返程」就是 1 天）；
 *  · 没有开始日 → null（连日期都没有，不谎报天数）。
 */

const DAY_MS = 86_400_000

/**
 * @param startDate 出发日（ISO 字符串，来自 Travel.startDate）
 * @param endDate   返程日（ISO 字符串，来自 Travel.endDate，可为空）
 */
export function travelDayCount(
  startDate?: string | null,
  endDate?: string | null,
): number | null {
  if (!startDate) return null
  const startMs = Date.parse(startDate)
  if (!Number.isFinite(startMs)) return null
  const endMs = endDate ? Date.parse(endDate) : Number.NaN
  if (!Number.isFinite(endMs)) return 1
  const diffDays = Math.round((endMs - startMs) / DAY_MS) + 1
  return Math.max(1, diffDays)
}

/**
 * 接口口径：优先用起止日算天数；**完全没有日期**时才退回「天」的行数，
 * 而且只在多于 1 天时回退 —— 新建旅行会自动生成一条空的"天"，
 * 把它当成 1 天会把「没填日期的草稿」显示成「1 天」，是假信息。
 *
 * @param dayRows Travel 下 TravelDay 的行数（_count.days）
 */
export function resolveTravelDayCount(
  startDate?: string | null,
  endDate?: string | null,
  dayRows?: number | null,
): number | undefined {
  const fromDates = travelDayCount(startDate, endDate)
  if (fromDates !== null) return fromDates
  if (typeof dayRows === 'number' && Number.isFinite(dayRows) && dayRows > 1) return dayRows
  return undefined
}

/** 「地点 · 日期 · N 天」里的天数文案；无天数时返回空串（调用方直接拼） */
export function travelDayLabel(dayCount?: number | null): string {
  if (typeof dayCount !== 'number' || !Number.isFinite(dayCount) || dayCount <= 0) return ''
  return dayCount + ' 天'
}
