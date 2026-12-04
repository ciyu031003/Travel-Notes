/**
 * 城市著名景点（地图高亮层）
 * ============================================================================
 * 数据来自服务端高德 Web 服务代理（/api/map/city-highlights），前端只拿裁剪后的字段：
 * `{ name, lat, lng, category, tag }`。
 *
 * 分类口径（对齐产品要求）：
 *  · 5A 级景点：高德 POI 的 keytag/名称里带 5A → category='five-a'，地图上用 3D 悬浮徽章 + 数字；
 *  · 游乐园：POI 类型 0805xx 或名称含 乐园/游乐园/主题公园 → category='theme-park'，用 3D 过山车图标；
 *  · 其他景点：风景名胜类 → category='scenic'，用普通点位，避免地图被图标淹没。
 *
 * 纯函数，便于单测；不依赖浏览器/网络。
 */

export type AttractionCategory = 'five-a' | 'theme-park' | 'scenic'

export interface Attraction {
  id: string
  name: string
  lat: number
  lng: number
  category: AttractionCategory
  /** 原始类型描述（只用于无障碍说明，不展示长文本） */
  tag?: string
}

export interface CityBounds {
  minLat: number
  maxLat: number
  minLng: number
  maxLng: number
}

export interface CityHighlights {
  city: string
  center: { lat: number; lng: number } | null
  /** 景点包围盒（无 Key/景点太少时为 null） */
  bounds?: CityBounds | null
  attractions: Attraction[]
  counts: { fiveA: number; themePark: number; scenic: number }
}

export interface RawAttractionPoi {
  id?: string
  name?: string
  lat?: number
  lng?: number
  keytag?: string
  type?: string
}

const THEME_PARK_TYPE_PREFIX = '0805'
const THEME_PARK_NAME_RE = /乐园|游乐园|主题公园|欢乐谷|方特|迪士尼|环球影城/
const FIVE_A_RE = /5A|五A|AAAAA/i

export function classifyAttraction(poi: RawAttractionPoi): AttractionCategory {
  const keytag = poi.keytag || ''
  const name = poi.name || ''
  if (FIVE_A_RE.test(keytag) || FIVE_A_RE.test(name)) return 'five-a'
  const type = poi.type || ''
  if (type.startsWith(THEME_PARK_TYPE_PREFIX) || THEME_PARK_NAME_RE.test(name)) return 'theme-park'
  return 'scenic'
}

export function toAttraction(poi: RawAttractionPoi): Attraction | null {
  if (!poi.name) return null
  if (typeof poi.lat !== 'number' || typeof poi.lng !== 'number') return null
  if (!Number.isFinite(poi.lat) || !Number.isFinite(poi.lng)) return null
  return {
    id: poi.id || poi.lng + ',' + poi.lat + ',' + poi.name,
    name: poi.name,
    lat: poi.lat,
    lng: poi.lng,
    category: classifyAttraction(poi),
    tag: poi.keytag || poi.type,
  }
}

export function summarizeAttractions(attractions: readonly Attraction[]): CityHighlights['counts'] {
  const counts = { fiveA: 0, themePark: 0, scenic: 0 }
  for (const attraction of attractions) {
    if (attraction.category === 'five-a') counts.fiveA += 1
    else if (attraction.category === 'theme-park') counts.themePark += 1
    else counts.scenic += 1
  }
  return counts
}

export interface AttractionCluster {
  category: AttractionCategory
  lat: number
  lng: number
  count: number
  names: string[]
}

/**
 * 把同一分类、彼此很近的景点聚成一个「带数字的徽章」。
 *
 * 为什么需要：城市里 5A 景点常常挤在几公里内（如北京故宫/天坛/天安门），
 * 逐个画图标会叠成一坨、完全看不清。聚成「5A ×3」正是用户要的「显示数字 3」。
 * 阈值 0.04°（约 4km，纬度方向；经度方向按城市纬度近似）——足够把同片区景点合在一起，
 * 又不会把城市两端的不同景区误合并。
 */
export function clusterAttractions(
  attractions: readonly Attraction[],
  thresholdDeg = 0.04,
  /** 这些分类**整体**合成一枚徽章（5A 用：城市里 5A 数量本身就是「数字徽章」要表达的信息） */
  alwaysMerge: readonly AttractionCategory[] = [],
): AttractionCluster[] {
  const clusters: AttractionCluster[] = []
  for (const attraction of attractions) {
    const target = clusters.find(
      (cluster) =>
        cluster.category === attraction.category &&
        (alwaysMerge.includes(attraction.category) ||
          (Math.abs(cluster.lat - attraction.lat) <= thresholdDeg &&
            Math.abs(cluster.lng - attraction.lng) <= thresholdDeg)),
    )
    if (target) {
      // 用加权平均保持徽章落在这一片的中心
      target.lat = (target.lat * target.count + attraction.lat) / (target.count + 1)
      target.lng = (target.lng * target.count + attraction.lng) / (target.count + 1)
      target.count += 1
      target.names.push(attraction.name)
      continue
    }
    clusters.push({
      category: attraction.category,
      lat: attraction.lat,
      lng: attraction.lng,
      count: 1,
      names: [attraction.name],
    })
  }
  return clusters
}

/** 去重 + 截断：高德同一景点可能在多个分类里重复返回 */
export function mergeAttractions(list: readonly Attraction[], limit = 30): Attraction[] {
  const seen = new Set<string>()
  const out: Attraction[] = []
  for (const attraction of list) {
    const key = attraction.name + '|' + attraction.lat.toFixed(4) + ',' + attraction.lng.toFixed(4)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(attraction)
    if (out.length >= limit) break
  }
  return out
}
/**
 * 由包围盒估算「城市范围」缩放级别（高德 zoom 3-18）。
 * 不直接调 setBounds：一是老版本 SDK 可能没有该 API，二是固定几档 zoom 更稳，
 * 避免每次选城都把用户的缩放习惯打乱。
 */
export function zoomForBounds(bounds: CityBounds | null | undefined): number {
  if (!bounds) return 11
  const spanLng = Math.abs(bounds.maxLng - bounds.minLng)
  const spanLat = Math.abs(bounds.maxLat - bounds.minLat)
  const span = Math.max(spanLng, spanLat)
  if (!Number.isFinite(span) || span <= 0) return 11
  if (span <= 0.05) return 14
  if (span <= 0.12) return 13
  if (span <= 0.25) return 12
  if (span <= 0.6) return 11
  if (span <= 1.2) return 10
  if (span <= 2.5) return 9
  if (span <= 5) return 8
  return 6
}
