/**
 * 路线「相邻两点」距离与耗时（纯函数，离线可用）
 * ============================================================================
 * 参考「行程地图」的动线表达：每个停留点之间给「X 公里 · Y 分钟」。
 *  · 距离：Haversine 球面距离（GCJ-02 坐标间直接算，误差 <0.5%，足够展示）；
 *  · 耗时：按 24 km/h 平均速度 + 每段 4 分钟起步估算（城市内步行/打车/短驳的混合口径），
 *    明确标注为「预估」——真实导航耗时需要高德路径规划（要 Web 服务 Key，暂不引入）；
 *  · 只做展示，不参与任何存储，避免把估算值当事实写进库。
 */

export interface GeoPoint {
  lat: number
  lng: number
}

export interface RouteLeg {
  fromIndex: number
  toIndex: number
  km: number
  minutes: number
}

const EARTH_RADIUS_KM = 6371

export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}

/**
 * 预估耗时（分钟）：按距离分段取平均速度 + 5 分钟起步。
 *  · <10km：18km/h（老城步行/打车混合）
 *  · <40km：28km/h（市区跨区）
 *  · <150km：55km/h（城际快速路/高铁接驳）
 *  · ≥150km：75km/h（高速/高铁）
 * 纯展示用「预估」，真实导航耗时需要路径规划（要 Web 服务 Key，暂不引入）。
 */
export function estimateMinutes(km: number): number {
  if (!Number.isFinite(km) || km <= 0) return 0
  const speed = km < 10 ? 18 : km < 40 ? 28 : km < 150 ? 55 : 75
  return Math.max(5, Math.ceil((km / speed) * 60) + 5)
}

/** 相邻点距离/耗时（点数 <2 返回空数组） */
export function routeLegs(places: readonly GeoPoint[]): RouteLeg[] {
  const legs: RouteLeg[] = []
  for (let index = 1; index < places.length; index += 1) {
    const from = places[index - 1]
    const to = places[index]
    if (![from.lat, from.lng, to.lat, to.lng].every((value) => Number.isFinite(value))) continue
    const km = haversineKm(from, to)
    legs.push({ fromIndex: index - 1, toIndex: index, km, minutes: estimateMinutes(km) })
  }
  return legs
}

/** 距离文案：<1km 用米，其余一位小数公里 */
export function formatDistance(km: number): string {
  if (!Number.isFinite(km) || km <= 0) return '0 米'
  if (km < 1) return Math.round(km * 1000) + ' 米'
  return (km < 100 ? km.toFixed(1) : Math.round(km).toString()) + ' 公里'
}

/** 耗时文案：<60 分钟直接分钟，否则「X 小时 Y 分钟」 */
export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '0 分钟'
  const total = Math.round(minutes)
  if (total < 60) return total + ' 分钟'
  const hours = Math.floor(total / 60)
  const rest = total % 60
  return rest === 0 ? hours + ' 小时' : hours + ' 小时 ' + rest + ' 分钟'
}

export function formatLeg(leg: RouteLeg): string {
  return formatDistance(leg.km) + ' · ' + formatDuration(leg.minutes)
}
