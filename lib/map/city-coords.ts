/**
 * 旅行地点文本 → PlaceRef（P1.5 存量回填 & 地图卡兜底）
 * ============================================================================
 * 为什么先走本地城市表而不是高德逆地理：
 *  · 存量 65+ 条 Travel 的 location 是「大理 / 青岛 / 厦门三日」这类**城市级文本**，
 *    本地 data/cities.ts 就能给出城市中心点，**0 配额、离线可用、无网络依赖**；
 *  · 高德逆地理只在用户「地图选点」时按点调用（P2），不再为存量数据烧基础 LBS 配额；
 *  · 命中不了的（景点名/外文/拼写差异）留 NULL，地图卡继续按文本兜底显示地点信息，
 *    等 P2 的选点能力补上精确坐标。
 *
 * 坐标口径（I1 评审修复）：data/cities.ts 的城市中心是 **WGS-84**，这里统一取
 * data/cities-gcj.v1.json 的 **GCJ-02** 版本落库 —— 不再把 WGS 值直接标成 GCJ
 * （否则城市级会偏 300–550m，景点级更明显）。
 */
import { findCityByName } from '@/data/cities'
import { findProvinceByLocation } from '@/lib/province-map'
import citiesGcj from '@/data/cities-gcj.v1.json'
import type { PlaceRef } from './types'

/**
 * 城市中心坐标表（GCJ-02，构建期由 scripts/gen-map-geo-artifacts.mjs 从 data/cities.ts 转换）。
 * 为什么不在运行时转换：轮廓判定产物约 150KB，只适合服务端/脚本；客户端用预转换表（约 23KB）。
 */
type GcjCity = { id: string; name: string; lat: number; lng: number }
const GCJ_CITIES = (citiesGcj as { cities: GcjCity[] }).cities
const GCJ_BY_NAME = new Map(GCJ_CITIES.map((city) => [city.name, city]))
const GCJ_BY_ID = new Map(GCJ_CITIES.map((city) => [city.id, city]))

/** 从旅行地点文本解析出 PlaceRef；无法解析返回 null（调用方保持 NULL 坐标） */
export function resolvePlaceFromLocationText(location: string | null | undefined): PlaceRef | null {
  const raw = (location || '').trim()
  if (!raw) return null
  const city = findCityByName(raw)
  if (!city) return null
  const gcj = GCJ_BY_ID.get(city.id) || GCJ_BY_NAME.get(city.name)
  if (!gcj) return null
  const province = findProvinceByLocation(raw)
  return {
    name: raw,
    lat: gcj.lat,
    lng: gcj.lng,
    coordSys: 'gcj02',
    source: 'city',
    city: city.name,
    province: province?.name,
  }
}

/** 批量解析统计（回填脚本与单测共用）：命中/未命中都返回可读明细 */
export interface BatchResolveResult {
  resolved: Array<{ id: number; location: string; place: PlaceRef }>
  unresolved: Array<{ id: number; location: string }>
}

export function resolveTravelLocations(
  rows: Array<{ id: number; location?: string | null }>,
): BatchResolveResult {
  const resolved: BatchResolveResult['resolved'] = []
  const unresolved: BatchResolveResult['unresolved'] = []
  for (const row of rows) {
    const place = resolvePlaceFromLocationText(row.location)
    if (place) resolved.push({ id: row.id, location: (row.location || '').trim(), place })
    else unresolved.push({ id: row.id, location: (row.location || '').trim() })
  }
  return { resolved, unresolved }
}