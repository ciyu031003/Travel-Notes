/**
 * 旅行计划推荐（纯函数层）
 * ============================================================================
 * 目标：用户新建某地计划时，推荐「旅行圈里别人公开过的同地行程」，可一键导入再改。
 *
 * 数据来源：Travel（公开）+ TravelDay + ItineraryItem(+Location 坐标)。
 *  · 只读公开内容（isPublic / visibility=PUBLIC），不碰私人旅行；
 *  · 不做任何落盘缓存（协议 3.5），每次按需查询；
 *  · 排序是启发式：天数接近 > 地点数多 > 最近更新；
 *  · 坐标缺失的行程项保留为文本（导入时按城市中心兜底），不伪造位置。
 */

export interface RecommendedPlanItem {
  /** 第几天（0 基） */
  dayIndex: number
  title: string
  type: string
  place?: string
  lat?: number
  lng?: number
}

export interface RecommendedPlan {
  travelId: number
  slug: string
  title: string
  location: string | null
  authorName: string | null
  days: number
  itemCount: number
  /** 排序分（调试/测试用） */
  score: number
  items: RecommendedPlanItem[]
}

export interface RecommendRow {
  id: number
  slug: string
  title: string
  location: string | null
  startDate?: Date | string | null
  endDate?: Date | string | null
  owner?: { username?: string | null; nickname?: string | null } | null
  days: Array<{
    sortOrder: number
    title?: string | null
    itineraryItems: Array<{
      title: string
      type?: string | null
      location?: { name?: string | null; latitude?: number | null; longitude?: number | null } | null
    }>
  }>
}

const MAX_ITEMS_PER_PLAN = 24
const MAX_IMPORT_SPOTS = 12

/** 行 → 推荐卡片（含启发式评分）；纯函数，便于单测 */
export function mapRecommendRows(
  rows: readonly RecommendRow[],
  options: { keyword?: string; days?: number | null; limit?: number; fallbackCenter?: { lat: number; lng: number } | null } = {},
): RecommendedPlan[] {
  const keyword = (options.keyword || '').trim()
  const limit = Math.max(1, Math.min(6, options.limit ?? 3))
  const plans: RecommendedPlan[] = []

  for (const row of rows) {
    const days = Array.isArray(row.days) ? row.days : []
    const items: RecommendedPlanItem[] = []
    days.forEach((day, dayIndex) => {
      const list = Array.isArray(day?.itineraryItems) ? day.itineraryItems : []
      for (const item of list) {
        const title = (item?.title || '').trim()
        if (!title) continue
        const lat = Number(item?.location?.latitude)
        const lng = Number(item?.location?.longitude)
        const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
        const place = (item?.location?.name || '').trim() || undefined
        items.push({
          dayIndex,
          title,
          type: (item?.type || 'SPOT').toString(),
          ...(place ? { place } : {}),
          ...(hasCoords
            ? { lat, lng }
            : options.fallbackCenter
              ? { lat: options.fallbackCenter.lat, lng: options.fallbackCenter.lng }
              : {}),
        })
        if (items.length >= MAX_ITEMS_PER_PLAN) break
      }
    })
    if (items.length === 0) continue

    const dayCount = Math.max(1, days.length)
    const locationHit = keyword && row.location && row.location.includes(keyword) ? 1 : 0
    const daysDelta = options.days ? Math.abs(dayCount - options.days) : 0
    const score = locationHit * 20 - daysDelta * 6 + Math.min(items.length, 12)

    plans.push({
      travelId: row.id,
      slug: row.slug,
      title: row.title,
      location: row.location ?? null,
      authorName: row.owner?.nickname || row.owner?.username || null,
      days: dayCount,
      itemCount: items.length,
      score,
      items,
    })
  }

  return plans.sort((a, b) => b.score - a.score || b.itemCount - a.itemCount).slice(0, limit)
}

/** 一键导入：把推荐行程的点位整理成地图标记（按名字+坐标去重，最多 12 处） */
export function buildImportSpots(plan: Pick<RecommendedPlan, 'items'>): Array<{ name: string; lat: number; lng: number }> {
  const seen = new Set<string>()
  const spots: Array<{ name: string; lat: number; lng: number }> = []
  for (const item of plan.items) {
    const name = (item.place || item.title || '').trim()
    if (!name) continue
    if (item.lat == null || item.lng == null) continue
    const key = name + '@' + item.lat.toFixed(4) + ',' + item.lng.toFixed(4)
    if (seen.has(key)) continue
    seen.add(key)
    spots.push({ name, lat: item.lat, lng: item.lng })
    if (spots.length >= MAX_IMPORT_SPOTS) break
  }
  return spots
}

/** 导入后的日期区间：按推荐行程天数从今天起算（仅在用户没填日期时使用） */
export function importDateRange(days: number, today = new Date()): { startDate: string; endDate: string } {
  const fmt = (d: Date) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  const total = Math.max(1, Math.min(30, Math.round(days) || 1))
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + total - 1)
  return { startDate: fmt(start), endDate: fmt(end) }
}
