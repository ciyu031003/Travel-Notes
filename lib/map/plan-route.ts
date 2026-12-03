/**
 * 计划/行程 → 路线点位（纯函数，便于单测）
 * ============================================================================
 * 优先用块上落库的坐标（地图选点写入 SpacePlanItem.lat/lng，GCJ-02）；
 * 老数据只有 place 文本时，按本地城市表兜底解析（0 配额、离线可用）；
 * 解析不到的地点直接跳过（进「未定位」计数，不硬塞坐标）。
 *
 * 相邻重复点会被去掉：同城多块不应在路线图上叠出重复编号。
 */
import { resolvePlaceFromLocationText } from './city-coords'
import type { PlaceRef } from './types'

export interface RoutablePlanItem {
  id: number
  title?: string | null
  place?: string | null
  lat?: number | null
  lng?: number | null
  sortOrder?: number | null
}

export interface PlanRoute {
  places: PlaceRef[]
  /** 无法定位的块（地图上不出现，但界面要提示「N 处未定位」） */
  unresolved: RoutablePlanItem[]
}

function isValidCoordinate(lat: number | null | undefined, lng: number | null | undefined): boolean {
  return typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
}

/** 按 sortOrder 排序后生成路线点位 */
export function planRouteOf(items: readonly RoutablePlanItem[]): PlanRoute {
  const ordered = [...items].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
  const places: PlaceRef[] = []
  const unresolved: RoutablePlanItem[] = []

  for (const item of ordered) {
    const text = item.place || item.title || ''
    // 文本里能解析出城市时一并带上：离线示意图只认城市级，没 city 的景点会落不了点
    const cityFromText = text ? resolvePlaceFromLocationText(text) : null
    const place = isValidCoordinate(item.lat, item.lng)
      ? ({
          name: text || '地图选点',
          lat: item.lat as number,
          lng: item.lng as number,
          coordSys: 'gcj02' as const,
          source: 'manual' as const,
          ...(cityFromText?.city ? { city: cityFromText.city } : {}),
        } satisfies PlaceRef)
      : resolvePlaceFromLocationText(item.place || item.title)

    if (!place) {
      unresolved.push(item)
      continue
    }
    const prev = places[places.length - 1]
    if (prev && prev.lat === place.lat && prev.lng === place.lng) continue
    places.push(place)
  }

  return { places, unresolved }
}
