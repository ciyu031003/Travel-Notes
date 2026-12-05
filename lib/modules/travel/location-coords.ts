/**
 * 旅行目的地坐标（GCJ-02）归一化
 * ============================================================================
 * `Travel.location` 只是文本，交给画册/地图卡按城市名兜底定位；用户在地图上「选点」
 * 得到的精确坐标要单独落 `Travel.locationLat/locationLng`，否则精确到景点就会退化成城市中心。
 *
 * 规则（与 SpacePlanItem 坐标、打卡地点同一口径）：
 *  · 必须成对：只有一半有效时整对丢弃（避免把 lng=0 当真实经度）；
 *  · 范围校验：|lat|≤90、|lng|≤180；
 *  · 6 位小数（≈0.1m，足够，避免浮点噪声进库）。
 */

export interface NormalizedLocationCoords {
  locationLat: number | null
  locationLng: number | null
}

export function normalizeLocationCoords(lat: unknown, lng: unknown): NormalizedLocationCoords {
  const latNum = typeof lat === 'number' && Number.isFinite(lat) && Math.abs(lat) <= 90 ? lat : null
  const lngNum = typeof lng === 'number' && Number.isFinite(lng) && Math.abs(lng) <= 180 ? lng : null
  if (latNum == null || lngNum == null) return { locationLat: null, locationLng: null }
  return { locationLat: Math.round(latNum * 1e6) / 1e6, locationLng: Math.round(lngNum * 1e6) / 1e6 }
}

/** 是否提供了坐标输入（null/undefined 都算「没提供」，用于决定是否写库） */
export function hasLocationCoords(lat: unknown, lng: unknown): boolean {
  return lat !== undefined || lng !== undefined
}
/**
 * 写库用：只有调用方**提供了**坐标（哪怕是非法的）才返回字段，
 * 并保证成对（非法时写 null 清空，而不是留下半对脏值）。
 */
export function normalizeLocationCoordsForWrite(
  lat: unknown,
  lng: unknown,
): { locationLat?: number | null; locationLng?: number | null } {
  if (!hasLocationCoords(lat, lng)) return {}
  const { locationLat, locationLng } = normalizeLocationCoords(lat, lng)
  return { locationLat, locationLng }
}
