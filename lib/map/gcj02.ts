/**
 * WGS-84 ⇄ GCJ-02 坐标转换（本地算法，**不消耗高德配额**、离线可用）
 * ============================================================================
 * 为什么需要：高德地图/检索全部使用 GCJ-02（俗称「火星坐标」），而照片 EXIF、
 * GPS、公开地理数据（含本项目 data/cities.ts 的城市中心）是 WGS-84。城市级点位差
 * 300–500m 肉眼几乎无感，但**景点级标记会明显偏移**，所以进高德图层前必须转换。
 *
 * 境内判定（B1 评审修复）：
 *  · 用 data/china-outline.v1.json 的**省级轮廓环**做点在多边形内判定（由
 *    scripts/gen-map-geo-artifacts.mjs 从 data/china-geo.json 生成，339 个环）；
 *  · 不再用手写的 50 点外接多边形 —— 手写版曾把深圳/大连/珠海/汕头/湛江/北海/舟山
 *    判成境外（沿海偏移丢失），又把乌兰巴托/廷布/列城判成境内（凭空偏移 450m）。
 *  · 小面积省级单元（澳门/香港等）在生成时整环保留，避免被抽稀掉。
 *
 * ⚠️ 体积：轮廓产物约 150KB，**只在服务端/脚本/测试里用**；客户端请用
 *    data/cities-gcj.v1.json（预转换好的 GCJ 城市表），不要把本模块打进客户端包。
 *
 * 算法是公开的通用实现（非测绘数据），只做坐标数值变换，不产生任何测绘成果。
 */
import chinaOutline from '@/data/china-outline.v1.json'

/** GCJ-02 偏移参数（公开通用常量） */
const A = 6378245.0
const EE = 0.00669342162296594323

/** 经纬度点 */
export interface LatLng {
  lat: number
  lng: number
}

type OutlineRing = number[][]
interface ChinaOutline {
  version: number
  rings: OutlineRing[]
}

const OUTLINE = chinaOutline as unknown as ChinaOutline

/**
 * 离任一环顶点小于该阈值（度，约 3km）也算境内 —— 抽稀会把厦门岛/舟山群岛这类
 * 小岛的外环削掉，导致岛上城市被判境外（曾实测厦门未转换）。
 */
const NEAR_BOUNDARY_DEGREES = 0.03

function nearBoundary(lng: number, lat: number): boolean {
  const limit = NEAR_BOUNDARY_DEGREES * NEAR_BOUNDARY_DEGREES
  for (let r = 0; r < OUTLINE.rings.length; r += 1) {
    const ring = OUTLINE.rings[r]
    for (let i = 0; i < ring.length; i += 1) {
      const dx = ring[i][0] - lng
      const dy = ring[i][1] - lat
      if (dx * dx + dy * dy <= limit) return true
    }
  }
  return false
}

/** 射线法：点是否在任一环内（奇偶规则；多环合并即「任一省份内」） */
function pointInRings(rings: OutlineRing[], lng: number, lat: number): boolean {
  let inside = false
  for (let r = 0; r < rings.length; r += 1) {
    const ring = rings[r]
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const xi = ring[i][0]
      const yi = ring[i][1]
      const xj = ring[j][0]
      const yj = ring[j][1]
      const intersect = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi
      if (intersect) inside = !inside
    }
  }
  return inside
}

/** 是否在中国境内（含海南/台湾/港澳；决定是否需要做 GCJ-02 偏移） */
export function isInChinaMainland({ lat, lng }: LatLng): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false
  return pointInRings(OUTLINE.rings, lng, lat) || nearBoundary(lng, lat)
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
 * 仅中国境内偏移；境外（日韩/东南亚/蒙古/南亚）原样返回 —— 判定见文件头。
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