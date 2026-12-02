#!/usr/bin/env node
/*
 * 生成地图坐标判定与城市 GCJ 表（P1.5 修复 B1/I1）
 * ============================================================================
 * 产出两个**构建期产物**（提交进仓库，客户端/脚本只读，不再跑几何计算）：
 *
 *  · data/china-outline.v1.json  中国大陆（含海南/台湾/港澳）简化轮廓环数组。
 *    来源：data/china-geo.json（项目已有的省级 GeoJSON，25240 点）。
 *    用途：gcj02.ts 判定「是否需要 GCJ-02 偏移」，替代此前手写的 50 点多边形
 *    （手写版把深圳/大连/珠海等沿海城市判成境外，把乌兰巴托/廷布判成境内）。
 *    简化：按「相邻点距离 < 阈值」逐点抽稀（默认 0.06°≈6km），保留首尾点。
 *
 *  · data/cities-gcj.v1.json  363 个城市中心的 **GCJ-02** 坐标（WGS→GCJ 转换后）。
 *    来源：data/cities.ts（公开城市中心，WGS-84）。
 *    用途：回填脚本（回填 GCJ 坐标）与地图卡落点，避免把 WGS 值直接标成 GCJ。
 *
 * 用法：node scripts/gen-map-geo-artifacts.mjs [--tolerance 0.06]
 * 幂等：重复执行覆盖同名产物；产物变化应随提交一起评审。
 */
import fs from 'node:fs'
import path from 'node:path'

const TOLERANCE = (() => {
  const idx = process.argv.indexOf('--tolerance')
  const value = idx >= 0 ? Number(process.argv[idx + 1]) : 0.06
  return Number.isFinite(value) && value > 0 ? value : 0.06
})()

/** 小环（澳门/香港这类面积很小的省级单元）不抽稀，原样保留，避免被简化掉 */
const SMALL_RING_POINTS = 200

/** 逐点抽稀：与上一个保留点的经纬度差都小于阈值时丢弃（保留首尾） */
function simplifyRing(ring, tolerance) {
  if (!Array.isArray(ring) || ring.length < 3) return null
  if (ring.length <= SMALL_RING_POINTS) {
    const raw = ring
      .filter((point) => Array.isArray(point) && Number.isFinite(Number(point[0])) && Number.isFinite(Number(point[1])))
      .map((point) => [Math.round(Number(point[0]) * 1000) / 1000, Math.round(Number(point[1]) * 1000) / 1000])
    return raw.length >= 4 ? raw : null
  }
  const out = []
  let last = null
  for (let i = 0; i < ring.length; i += 1) {
    const point = ring[i]
    if (!Array.isArray(point) || point.length < 2) continue
    const lng = Number(point[0])
    const lat = Number(point[1])
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue
    const isEnd = i === ring.length - 1
    if (!last || isEnd || Math.abs(lng - last[0]) >= tolerance || Math.abs(lat - last[1]) >= tolerance) {
      out.push([Math.round(lng * 1000) / 1000, Math.round(lat * 1000) / 1000])
      last = [lng, lat]
    }
  }
  return out.length >= 4 ? out : null
}

function buildOutline() {
  const geo = JSON.parse(fs.readFileSync(path.resolve('data/china-geo.json'), 'utf8'))
  const rings = []
  for (const feature of geo.features || []) {
    const geometry = feature.geometry
    if (!geometry) continue
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
    for (const polygon of polygons || []) {
      // 只取外环：内环（飞地/湖）对「是否在中国」判定影响可忽略，简化产物
      const ring = Array.isArray(polygon) ? polygon[0] : null
      const simplified = simplifyRing(ring, TOLERANCE)
      if (simplified) rings.push(simplified)
    }
  }
  return { version: 1, tolerance: TOLERANCE, source: 'data/china-geo.json', rings }
}

/* ── WGS→GCJ（与 lib/map/gcj02.ts 同一算法；脚本侧不 import TS，保持独立可执行） ── */
const A = 6378245.0
const EE = 0.00669342162296594323

function transformLat(x, y) {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x))
  ret += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0
  ret += ((20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin((y / 3.0) * Math.PI)) * 2.0) / 3.0
  ret += ((160.0 * Math.sin((y / 12.0) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30.0)) * 2.0) / 3.0
  return ret
}

function transformLng(x, y) {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x))
  ret += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0
  ret += ((20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin((x / 3.0) * Math.PI)) * 2.0) / 3.0
  ret += ((150.0 * Math.sin((x / 12.0) * Math.PI) + 300.0 * Math.sin((x / 30.0) * Math.PI)) * 2.0) / 3.0
  return ret
}

/** 离任一环顶点小于该阈值（度，约 3km）也算境内：覆盖厦门岛/舟山群岛这类被抽稀掉的岛屿 */
const NEAR_BOUNDARY_DEGREES = 0.03

function nearBoundary(rings, lng, lat) {
  const limit = NEAR_BOUNDARY_DEGREES * NEAR_BOUNDARY_DEGREES
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 1) {
      const dx = ring[i][0] - lng
      const dy = ring[i][1] - lat
      if (dx * dx + dy * dy <= limit) return true
    }
  }
  return false
}

function pointInRings(rings, lng, lat) {
  let inside = false
  for (const ring of rings) {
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

function wgs84ToGcj02(lng, lat, rings) {
  if (!pointInRings(rings, lng, lat) && !nearBoundary(rings, lng, lat)) return { lat, lng }
  let dLat = transformLat(lng - 105.0, lat - 35.0)
  let dLng = transformLng(lng - 105.0, lat - 35.0)
  const radLat = (lat / 180.0) * Math.PI
  let magic = Math.sin(radLat)
  magic = 1 - EE * magic * magic
  const sqrtMagic = Math.sqrt(magic)
  dLat = (dLat * 180.0) / ((A * (1 - EE)) / (magic * sqrtMagic) * Math.PI)
  dLng = (dLng * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * Math.PI)
  return { lat: lat + dLat, lng: lng + dLng }
}

const CITY_ENTRY =
  /\{\s*id:\s*'([^']+)',\s*name:\s*'([^']+)',\s*nameEn:\s*'[^']+',\s*lat:\s*(-?\d+(?:\.\d+)?),\s*lng:\s*(-?\d+(?:\.\d+)?)\s*\}/g

function buildCitiesGcj(rings) {
  const source = fs.readFileSync(path.resolve('data/cities.ts'), 'utf8')
  const cities = []
  let match
  CITY_ENTRY.lastIndex = 0
  while ((match = CITY_ENTRY.exec(source)) !== null) {
    const [, id, name, latRaw, lngRaw] = match
    const lat = Number(latRaw)
    const lng = Number(lngRaw)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue
    const gcj = wgs84ToGcj02(lng, lat, rings)
    cities.push({ id, name, lat: Math.round(gcj.lat * 100000) / 100000, lng: Math.round(gcj.lng * 100000) / 100000 })
  }
  return { version: 1, source: 'data/cities.ts', cities }
}

function main() {
  const outline = buildOutline()
  const points = outline.rings.reduce((sum, ring) => sum + ring.length, 0)
  fs.writeFileSync(path.resolve('data/china-outline.v1.json'), JSON.stringify(outline))
  const cities = buildCitiesGcj(outline.rings)
  fs.writeFileSync(path.resolve('data/cities-gcj.v1.json'), JSON.stringify(cities))
  console.log('[gen] rings=' + outline.rings.length + ' points=' + points + ' tolerance=' + TOLERANCE)
  console.log('[gen] cities=' + cities.cities.length)
  const sizeOut = fs.statSync(path.resolve('data/china-outline.v1.json')).size
  const sizeCity = fs.statSync(path.resolve('data/cities-gcj.v1.json')).size
  console.log('[gen] size outline=' + sizeOut + 'B cities=' + sizeCity + 'B')
}

main()