/**
 * 旅行打卡地点（Travel.places）的白名单净化
 * ============================================================================
 * 存的是「这次旅行标记了哪些城市/景点」，坐标口径 GCJ-02。
 * 净化原则：只保留认识的字段；非法坐标/空名/超长文本丢掉 ——
 * 打卡地图不能因为一条脏数据整片不显示。
 */

export interface TravelPlace {
  name: string
  city?: string | null
  lat?: number | null
  lng?: number | null
  kind?: 'city' | 'spot'
}

export const MAX_TRAVEL_PLACES = 40
const MAX_NAME = 80

export function sanitizeTravelPlaces(raw: unknown): TravelPlace[] {
  if (!Array.isArray(raw)) return []
  const out: TravelPlace[] = []
  const seen = new Set<string>()
  for (const item of raw.slice(0, MAX_TRAVEL_PLACES)) {
    if (!item || typeof item !== 'object') continue
    const src = item as Record<string, unknown>
    const name = typeof src.name === 'string' ? src.name.trim().slice(0, MAX_NAME) : ''
    if (!name) continue
    const rawLat = typeof src.lat === 'number' && Number.isFinite(src.lat) && Math.abs(src.lat) <= 90 ? src.lat : null
    const rawLng = typeof src.lng === 'number' && Number.isFinite(src.lng) && Math.abs(src.lng) <= 180 ? src.lng : null
    // 坐标必须成对：一半非法时整对置空，避免出现「lat=null, lng=0」这种会被当成真实坐标的半成品
    const hasCoords = rawLat != null && rawLng != null
    const lat = hasCoords ? Math.round(rawLat * 1e6) / 1e6 : null
    const lng = hasCoords ? Math.round(rawLng * 1e6) / 1e6 : null
    const city = typeof src.city === 'string' && src.city.trim() ? src.city.trim().slice(0, MAX_NAME) : null
    // 去重键：有坐标按坐标（≈1m 内视为同一地点，与打卡聚合口径一致），没坐标按名字
    const key = lat != null && lng != null ? lat + ',' + lng : 'name:' + name
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ name, city, lat, lng, kind: src.kind === 'city' ? 'city' : 'spot' })
  }
  return out
}
