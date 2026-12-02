/**
 * WGS-84 ⇄ GCJ-02 坐标转换（本地算法，**不消耗高德配额**、离线可用）
 * ============================================================================
 * 为什么需要：高德地图/检索全部使用 GCJ-02（俗称「火星坐标」），而照片 EXIF、
 * GPS、公开地理数据是 WGS-84。城市级点位差 300–500m 肉眼几乎无感，但**景点级
 * 标记会明显偏移**，所以进高德图层前必须转换。
 *
 * 口径（与方案 v2 §5 一致）：
 *  · 落库坐标一律 GCJ-02（PlaceRef.coordSys = 'gcj02'）；
 *  · WGS-84 只出现在「来源数据」侧（EXIF、旧数据、公开数据集）；
 *  · **只有中国大陆境内才偏移**：判据用「简化多边形 + 海南岛矩形」，
 *    而不是经纬度外接矩形 —— 矩形会把日本/韩国/越南/泰国全判成境内（实测京都偏 535m、
 *    首尔偏 459m、曼谷偏 183m），对海外行程是实际错误。简化多边形的边界误差约 10–30km，
 *    只用于「要不要做偏移」这一件事，精度足够；港澳台按简化边界归为不偏移（简化取舍，
 *    若将来有港澳台行程的精确需求，在 P1.5 一并按行政区细化）。
 *
 * 算法是公开的通用实现（非测绘数据），只做坐标数值变换，不产生任何测绘成果。
 */

/** GCJ-02 偏移参数（公开通用常量） */
const A = 6378245.0
const EE = 0.00669342162296594323

/** 经纬度点 */
export interface LatLng {
  lat: number
  lng: number
}

/** 中国大陆简化轮廓（[lng, lat]，约 50 点；只用于「是否偏移」判定） */
const CHINA_MAINLAND_POLYGON: ReadonlyArray<readonly [number, number]> = [
  [73.5, 39.4], [75.0, 40.5], [80.2, 45.0], [82.5, 45.5], [85.0, 47.0],
  [87.4, 49.0], [90.0, 47.8], [96.0, 53.5], [105.0, 53.5], [110.0, 50.0],
  [116.0, 49.9], [120.0, 53.3], [126.5, 53.5], [130.7, 48.5], [134.5, 48.4],
  [134.8, 45.0], [131.0, 45.0], [130.5, 42.5], [131.3, 41.5], [126.0, 41.0],
  [124.4, 40.0], [121.5, 39.0], [117.5, 39.0], [119.0, 37.5], [122.7, 37.4],
  [121.0, 37.0], [120.0, 34.5], [121.8, 32.0], [121.9, 30.9], [122.0, 29.0],
  [120.0, 26.5], [118.5, 24.5], [116.5, 23.4], [113.5, 22.5], [110.5, 21.5],
  [108.7, 21.5], [106.7, 22.8], [105.5, 23.0], [103.5, 22.5], [101.5, 21.2],
  [99.5, 22.4], [97.5, 23.9], [98.5, 25.9], [97.5, 28.0], [95.0, 29.0],
  [92.0, 27.5], [88.5, 27.3], [85.0, 28.3], [81.0, 30.3], [79.0, 32.5],
  [76.0, 35.5], [74.5, 37.5],
]

/** 海南岛矩形（lng 108.5–111.5 / lat 18.0–20.2，简化轮廓没包含它） */
const HAINAN_BOX = { minLng: 108.5, maxLng: 111.5, minLat: 18.0, maxLat: 20.2 }

/** 射线法：点是否在多边形内（[lng, lat] 顶点，奇偶规则） */
function pointInPolygon(lng: number, lat: number, polygon: ReadonlyArray<readonly [number, number]>): boolean {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [xi, yi] = polygon[i]
    const [xj, yj] = polygon[j]
    const intersect = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi
    if (intersect) inside = !inside
  }
  return inside
}

/** 是否在中国大陆境内（决定是否需要做 GCJ-02 偏移） */
export function isInChinaMainland({ lat, lng }: LatLng): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false
  if (
    lng >= HAINAN_BOX.minLng &&
    lng <= HAINAN_BOX.maxLng &&
    lat >= HAINAN_BOX.minLat &&
    lat <= HAINAN_BOX.maxLat
  ) {
    return true
  }
  return pointInPolygon(lng, lat, CHINA_MAINLAND_POLYGON)
}

/** @deprecated 语义与 isInChinaMainland 相反，保留是为了不破坏既有调用；新代码请直接用 isInChinaMainland */
export function isOutOfChina(point: LatLng): boolean {
  return !isInChinaMainland(point)
}

function transformLat(x: number, y: number): number {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x))
  ret += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0
  ret += ((20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin((y / 3.0) * Math.PI)) * 2.0) / 3.0
  ret += ((160.0 * Math.sin((y / 12.0) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30.0)) * 2.0) / 3.0
  return ret
}

function transformLng(x: number, y: number): number {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x))
  ret += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0
  ret += ((20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin((x / 3.0) * Math.PI)) * 2.0) / 3.0
  ret += ((150.0 * Math.sin((x / 12.0) * Math.PI) + 300.0 * Math.sin((x / 30.0) * Math.PI)) * 2.0) / 3.0
  return ret
}

/**
 * WGS-84 → GCJ-02。
 * 仅中国大陆境内做偏移；境外（含日韩/东南亚）原样返回 —— 见文件头说明。
 */
export function wgs84ToGcj02(point: LatLng): LatLng {
  const { lat, lng } = point
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { lat, lng }
  if (!isInChinaMainland(point)) return { lat, lng }

  let dLat = transformLat(lng - 105.0, lat - 35.0)
  let dLng = transformLng(lng - 105.0, lat - 35.0)
  const radLat = (lat / 180.0) * Math.PI
  let magic = Math.sin(radLat)
  magic = 1 - EE * magic * magic
  const sqrtMagic = Math.sqrt(magic)
  dLat = (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * Math.PI)
  dLng = (dLng * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * Math.PI)

  return { lat: lat + dLat, lng: lng + dLng }
}

/**
 * GCJ-02 → WGS-84（迭代反解）。
 * iterations 限幅 1–10（缺省 3），避免传入 Infinity 造成死循环。
 */
export function gcj02ToWgs84(point: LatLng, iterations = 3): LatLng {
  const { lat, lng } = point
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { lat, lng }
  if (!isInChinaMainland(point)) return { lat, lng }

  const safeIterations = Number.isFinite(iterations) ? Math.min(10, Math.max(1, Math.trunc(iterations))) : 3
  let wgs: LatLng = { lat, lng }
  for (let i = 0; i < safeIterations; i += 1) {
    const gcj = wgs84ToGcj02(wgs)
    wgs = {
      lat: wgs.lat - (gcj.lat - lat),
      lng: wgs.lng - (gcj.lng - lng),
    }
  }
  return wgs
}

/** 两点球面距离（米，Haversine；本地计算 0 配额、离线可用） */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const R = 6371008.8
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}
