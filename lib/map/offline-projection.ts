/**
 * 离线降级地图 · 点位匹配（纯函数，供 TripOfflineMap 与单测使用）
 * ============================================================================
 * P3 的离线底图是项目自有的中国地图几何产物（public/map/china-paths.v1.json，
 * 构建期已投影成 SVG path + 城市 x/y），**不含任何高德瓦片/数据**，所以离线可用、
 * 也绕开了「离线高德不可用」的授权问题。
 *
 * 地图产物里的点位是「城市级」的 x/y；我们的地点是 GCJ-02 经纬度，因此按
 * 「城市名 → 产物城市」匹配来落点（城市级足够表达『这趟旅行在哪』）。
 * 景点级精确落点需要投影参数，留给 P2b/P5 再细化；匹配不到的照常进文字列表。
 */
import type { ArtifactCity } from '@/lib/map-artifact'
import type { PlaceRef } from './types'

/** 在产物城市表里为地点找落点：精确名 → 包含匹配 → null */
export function matchArtifactCity(cities: ArtifactCity[], place: PlaceRef): ArtifactCity | null {
  const candidates = [place.city, place.name].filter((value): value is string => Boolean(value && value.trim()))
  for (const candidate of candidates) {
    const exact = cities.find((city) => city.name === candidate)
    if (exact) return exact
  }
  for (const candidate of candidates) {
    const hit = cities.find((city) => candidate.includes(city.name))
    if (hit) return hit
  }
  return null
}

/** 批量匹配：返回可落点与不可落点（后者仍出现在文字列表里） */
export function matchArtifactCities(
  cities: ArtifactCity[],
  places: PlaceRef[],
): { pinned: Array<{ place: PlaceRef; city: ArtifactCity }>; unpinned: PlaceRef[] } {
  const pinned: Array<{ place: PlaceRef; city: ArtifactCity }> = []
  const unpinned: PlaceRef[] = []
  for (const place of places) {
    const city = matchArtifactCity(cities, place)
    if (city) pinned.push({ place, city })
    else unpinned.push(place)
  }
  return { pinned, unpinned }
}
