/**
 * 地图视野适配（多点）：把「一组点位」收进一个合理的城市/区域视野
 * ============================================================================
 * 问题（真实反馈）：选定大理的 10 个景点后，地图却显示全国地图、连线缩在左下角。
 * 根因：地图层对**所有**点位调 setFitView；只要混进一个坐标异常的点（导入数据/手输坐标），
 * 视野就被拉到全国。
 *
 * 做法：先剔除离群点（按「到中位中心的距离」做稳健过滤），再按剩余点算 bbox → center + zoom。
 *  · 同城 10 个景点 → zoom 12~14（城市/区域）；
 *  · 跨城多点（北京→上海）→ 中位距离大、阈值随之放大，不会被误删；
 *  · 点数 ≤2 时不剔除（没有参照）。
 */

export interface FitPoint {
  lat: number
  lng: number
}

export interface FitViewport {
  center: { lat: number; lng: number }
  zoom: number
  /** 参与计算的「正常点」 */
  inliers: FitPoint[]
  /** 被判为离群、未参与视野计算的点 */
  outliers: FitPoint[]
}

const EARTH_RADIUS_KM = 6371

function toRad(deg: number): number {
  return (deg * Math.PI) / 180
}

/** 球面距离（公里） */
export function distanceKm(a: FitPoint, b: FitPoint): number {
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

/** 离群点阈值：至少 180km，或中位距离的 3 倍（跨城行程自动放宽） */
export const OUTLIER_MIN_KM = 180

export function splitOutliers(points: readonly FitPoint[]): { inliers: FitPoint[]; outliers: FitPoint[] } {
  const valid = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
  if (valid.length <= 2) return { inliers: valid, outliers: [] }

  const center = { lat: median(valid.map((p) => p.lat)), lng: median(valid.map((p) => p.lng)) }
  const distances = valid.map((p) => distanceKm(p, center))
  const midDistance = median(distances)
  const threshold = Math.max(OUTLIER_MIN_KM, midDistance * 3)

  const inliers: FitPoint[] = []
  const outliers: FitPoint[] = []
  valid.forEach((point, index) => {
    if (distances[index] <= threshold) inliers.push(point)
    else outliers.push(point)
  })
  // 极端情况（全部被判离群）时退回全部点，宁可缩放远一点也不丢内容
  if (inliers.length === 0) return { inliers: valid, outliers: [] }
  return { inliers, outliers }
}

/** bbox 跨度（度，取经纬度较大者）→ 缩放级别（整数，3-18） */
export function zoomForSpan(span: number): number {
  if (!Number.isFinite(span) || span <= 0) return 15
  if (span <= 0.02) return 14
  if (span <= 0.05) return 13
  if (span <= 0.12) return 12
  if (span <= 0.3) return 11
  if (span <= 0.7) return 10
  if (span <= 1.5) return 9
  if (span <= 3) return 8
  if (span <= 8) return 7
  return 6
}

/** 一组点位 → { center, zoom, inliers, outliers }；空数组返回 null */
export function fitViewportForPoints(points: readonly FitPoint[]): FitViewport | null {
  const valid = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
  if (valid.length === 0) return null
  const { inliers, outliers } = splitOutliers(valid)
  const range = inliers.length > 0 ? inliers : valid
  const lats = range.map((p) => p.lat)
  const lngs = range.map((p) => p.lng)
  const minLat = Math.min(...lats)
  const maxLat = Math.max(...lats)
  const minLng = Math.min(...lngs)
  const maxLng = Math.max(...lngs)
  const span = Math.max(maxLat - minLat, maxLng - minLng)
  // 单点：给一个城市级 zoom；两点/多点按跨度
  const zoom = range.length <= 1 ? 13 : zoomForSpan(span * 1.25)
  return {
    center: { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 },
    zoom,
    inliers: range,
    outliers,
  }
}
/**
 * 由「跨度 + 容器像素尺寸」直接算缩放级别（不依赖 AMap setFitView 的像素/内边距策略）。
 *
 * 依据：高德/Web 墨卡托下 zoom z 时每度经度占 256*2^z/360 像素；
 * 纬度方向按中心纬度做 cos 修正（越高纬同样的度数占的像素越少）。
 * 取经/纬两个方向的较小值（保证两个方向都装得下），再留一点边距后向下取整。
 */
export function zoomForFit(
  spanLat: number,
  spanLng: number,
  widthPx: number,
  heightPx: number,
  centerLat: number,
  options: { padding?: number; markerPx?: number } = {},
): number {
  const padding = options.padding ?? 0.9
  /** 圆点 marker 的直径：边缘点位有一半露在 bbox 外，不扣掉就会被裁掉 */
  const markerPx = options.markerPx ?? 44
  const w = Math.max(80, (widthPx - markerPx * 0.6) * padding)
  const h = Math.max(60, (heightPx - markerPx) * padding)
  const cos = Math.max(0.2, Math.cos((centerLat * Math.PI) / 180))
  const spans: number[] = []
  if (spanLng > 0) spans.push(Math.log2((w * 360) / (spanLng * 256)))
  if (spanLat > 0) spans.push(Math.log2((h * 360) / ((spanLat / cos) * 256)))
  if (spans.length === 0) return 13
  // 保留一位小数：高德 2.0 支持小数缩放，整数档位在小卡片里不是"裁掉边缘"就是"缩得太远"
  const zoom = Math.round(Math.min(...spans) * 10) / 10
  return Math.max(3, Math.min(16, zoom))
}