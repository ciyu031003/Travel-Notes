'use client'

import { loadAmap, type AmapNamespace } from './amap-loader'
import { zoomForBounds, type CityBounds } from './city-highlights'

/**
 * 城市精确边界（高德 DistrictSearch，JS 服务）
 * ============================================================================
 * 为什么需要：选城后地图要「自动切到该城市范围」。纯靠景点包围盒只是近似——
 * 景点集中在城区时范围会明显偏小，城市没景点时甚至没有包围盒。
 * 高德 `AMap.DistrictSearch` 能直接给出行政区边界（boundaries），据此算 bbox：
 * 地图按真实城市范围适配，比景点近似更稳。
 *
 * 前提：JS API Key 需要配「安全密钥」（securityJsCode），否则服务类调用会报
 * INVALID_USER_SCODE。密钥通过 NEXT_PUBLIC_AMAP_SECURITY_CODE 注入（客户端）。
 *
 * 失败一律返回 null：调用方回退到「景点包围盒 / 固定 zoom」，绝不因为一次服务调用失败挡住地图。
 */

const PLUGIN_TIMEOUT_MS = 6000
const SEARCH_TIMEOUT_MS = 6000

export function boundsCenter(bounds: CityBounds): { lat: number; lng: number } {
  return {
    lat: (bounds.minLat + bounds.maxLat) / 2,
    lng: (bounds.minLng + bounds.maxLng) / 2,
  }
}

/** 加载 JS 插件（失败/超时返回 false，不抛错） */
function loadPlugin(amap: AmapNamespace, name: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof amap.plugin !== 'function') {
      resolve(false)
      return
    }
    let done = false
    const timer = setTimeout(() => {
      if (!done) resolve(false)
    }, PLUGIN_TIMEOUT_MS)
    try {
      amap.plugin([name], () => {
        if (done) return
        done = true
        clearTimeout(timer)
        resolve(true)
      })
    } catch {
      clearTimeout(timer)
      resolve(false)
    }
  })
}

/** 解析 DistrictSearch 返回的 boundaries → bbox（多段多边形取并集） */
export function boundsFromDistrictResult(result: unknown): CityBounds | null {
  const list = (result as { districtList?: Array<{ boundaries?: unknown }> } | null)?.districtList
  const boundaries = Array.isArray(list) && list[0] ? list[0].boundaries : null
  if (!Array.isArray(boundaries) || boundaries.length === 0) return null
  let minLat = Number.POSITIVE_INFINITY
  let maxLat = Number.NEGATIVE_INFINITY
  let minLng = Number.POSITIVE_INFINITY
  let maxLng = Number.NEGATIVE_INFINITY
  const take = (point: unknown) => {
    const pair = point as { lng?: unknown; lat?: unknown } | [number, number] | null
    const lng = Array.isArray(pair) ? Number(pair[0]) : Number((pair as { lng?: unknown } | null)?.lng)
    const lat = Array.isArray(pair) ? Number(pair[1]) : Number((pair as { lat?: unknown } | null)?.lat)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return
    minLat = Math.min(minLat, lat)
    maxLat = Math.max(maxLat, lat)
    minLng = Math.min(minLng, lng)
    maxLng = Math.max(maxLng, lng)
  }
  for (const path of boundaries) {
    if (!Array.isArray(path)) continue
    for (const point of path) take(point)
  }
  if (!Number.isFinite(minLat) || !Number.isFinite(minLng)) return null
  // 退化成一个点（没有有效多边形）时视为失败，让调用方回退
  if (maxLat - minLat <= 0 && maxLng - minLng <= 0) return null
  return { minLat, maxLat, minLng, maxLng }
}

/** 查询城市行政区边界；任何失败都返回 null */
export async function fetchCityDistrictBounds(city: string): Promise<CityBounds | null> {
  const name = (city || '').trim()
  if (!name) return null
  const { amap } = await loadAmap({})
  if (!amap) return null
  const loaded = await loadPlugin(amap, 'AMap.DistrictSearch')
  if (!loaded) return null
  const DistrictSearch = (amap as unknown as { DistrictSearch?: new (options: Record<string, unknown>) => { search: (keyword: string, cb: (status: string, result: unknown) => void) => void } }).DistrictSearch
  if (typeof DistrictSearch !== 'function') return null
  return await new Promise<CityBounds | null>((resolve) => {
    let done = false
    const finish = (value: CityBounds | null) => {
      if (done) return
      done = true
      resolve(value)
    }
    const timer = setTimeout(() => finish(null), SEARCH_TIMEOUT_MS)
    try {
      const search = new DistrictSearch({ level: 'city', subdistrict: 0, extensions: 'all' })
      search.search(name, (status, result) => {
        clearTimeout(timer)
        finish(status === 'complete' ? boundsFromDistrictResult(result) : null)
      })
    } catch {
      clearTimeout(timer)
      finish(null)
    }
  })
}

/** 由边界直接给 zoom（给不方便 setBounds 的老 SDK 版本用） */
export function zoomForDistrict(bounds: CityBounds | null | undefined): number {
  return zoomForBounds(bounds)
}
