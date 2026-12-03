/**
 * 打卡足迹聚合（纯函数，便于单测）
 * ============================================================================
 * 输入：用户已完成的旅行（含 places 地图标记）
 * 输出：跨旅行并集 —— 同名/同坐标的打卡点聚合次数，保留最近一次日期与关联旅行。
 *
 * 设计口径：打卡内容**完全由旅行记录派生**，不额外存打卡表：
 *  · 旅行删了，打卡自然消失，不会留下幽灵足迹；
 *  · 新建旅行只会往并集里加，旧打卡不会消失（用户要求：叠加）。
 */

export interface TravelPlaceLike {
  name: string
  city?: string | null
  lat?: number | null
  lng?: number | null
}

export interface CheckinTravelLike {
  id: number
  title: string
  slug: string | null
  places: unknown
  visitedAt?: Date | string | null
}

export interface CheckinItem {
  name: string
  city: string | null
  lat: number | null
  lng: number | null
  count: number
  lastVisitedAt: string | null
  travels: Array<{ id: number; title: string; slug: string | null }>
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

export function aggregateCheckins(travels: CheckinTravelLike[]): CheckinItem[] {
  const map = new Map<string, CheckinItem>()
  for (const travel of travels) {
    if (!Array.isArray(travel.places)) continue
    const iso = toIso(travel.visitedAt)
    for (const entry of travel.places) {
      if (!entry || typeof entry !== 'object') continue
      const src = entry as Record<string, unknown>
      const name = typeof src.name === 'string' ? src.name.trim() : ''
      if (!name) continue
      const lat = typeof src.lat === 'number' && Number.isFinite(src.lat) ? src.lat : null
      const lng = typeof src.lng === 'number' && Number.isFinite(src.lng) ? src.lng : null
      // 有坐标按坐标聚合（≈1m 内视为同一地点），没坐标退化为名字聚合
      const key = lat != null && lng != null ? lat.toFixed(5) + ',' + lng.toFixed(5) : 'name:' + name
      const existing = map.get(key)
      if (existing) {
        existing.count += 1
        if (iso && (!existing.lastVisitedAt || iso > existing.lastVisitedAt)) existing.lastVisitedAt = iso
        existing.travels.push({ id: travel.id, title: travel.title, slug: travel.slug })
        continue
      }
      map.set(key, {
        name,
        city: typeof src.city === 'string' ? src.city : null,
        lat,
        lng,
        count: 1,
        lastVisitedAt: iso,
        travels: [{ id: travel.id, title: travel.title, slug: travel.slug }],
      })
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count
    return (b.lastVisitedAt || '').localeCompare(a.lastVisitedAt || '')
  })
}
