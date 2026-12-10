/**
 * 高德 Web 服务（REST）客户端 —— **只允许服务端调用**
 * ============================================================================
 * 方案 v2 §3 D2：检索/逆地理一律走自有服务端代理，理由：
 *  · Web 服务 Key 永不出服务端（前端只拿到裁剪后的结果）；
 *  · 配额集中计数 + 按用户限流 + 超限统一降级；
 *  · 将来换供应商只改这一层。
 *
 * 合规要点（协议 3.5）：
 *  · **不做任何落盘缓存**（不写 DB / 不写文件）；
 *  · 只做「请求转发 + 字段裁剪」，返回给前端的字段严格限于展示必需；
 *  · 不返回 amap 原始响应（避免把 POI 明细/评分等非必要数据泄露到客户端）。
 */

export interface AmapPoi {
  id: string
  name: string
  address?: string
  lat: number
  lng: number
  distance?: number
  city?: string
  district?: string
  type?: string
}

export class AmapWebError extends Error {
  readonly code: string
  readonly httpStatus: number
  constructor(code: string, message: string, httpStatus = 502) {
    super(message)
    this.name = 'AmapWebError'
    this.code = code
    this.httpStatus = httpStatus
  }
}

const BASE = 'https://restapi.amap.com/v3'
const TIMEOUT_MS = 6000

export function readAmapWebKey(): string {
  const raw = process.env.AMAP_WEB_KEY
  return typeof raw === 'string' ? raw.trim() : ''
}

export function isAmapWebEnabled(): boolean {
  return process.env.AMAP_MAP_ENABLED !== '0' && readAmapWebKey().length > 0
}

interface RawPoi {
  id?: string
  name?: string
  address?: string | string[]
  location?: string
  distance?: string
  cityname?: string
  adname?: string
  type?: string
  /** 高德给的标签，如「5A景区」——5A 级景点识别靠它（POI 没有 A 级字段） */
  keytag?: string[] | string
}

interface RawSearchResponse {
  status?: string
  info?: string
  infocode?: string
  pois?: RawPoi[]
}

function normalizeAddress(address: string | string[] | undefined): string | undefined {
  if (Array.isArray(address)) return address.filter(Boolean).join('') || undefined
  return address && address !== '[]' ? address : undefined
}

/** 高德 location 字段是 'lng,lat' 字符串；解析失败返回 null（丢弃该条，不猜） */
function parseLocation(location: string | undefined): { lat: number; lng: number } | null {
  if (!location) return null
  const [lngRaw, latRaw] = location.split(',')
  const lng = Number(lngRaw)
  const lat = Number(latRaw)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return { lat, lng }
}

/** 把高德原始 POI 裁剪成前端展示所需字段（丢弃评分/图片/营业时间等） */
function shapePoi(poi: RawPoi): AmapPoi | null {
  const point = parseLocation(poi.location)
  if (!point || !poi.name) return null
  return {
    id: poi.id || point.lng + ',' + point.lat + ',' + poi.name,
    name: poi.name,
    address: normalizeAddress(poi.address),
    lat: point.lat,
    lng: point.lng,
    distance: poi.distance ? Number(poi.distance) : undefined,
    city: poi.cityname,
    district: poi.adname,
    type: poi.type,
  }
}

async function requestJson(path: string, params: Record<string, string>, key: string): Promise<RawSearchResponse> {
  const url = new URL(BASE + path)
  url.searchParams.set('key', key)
  for (const [k, v] of Object.entries(params)) {
    if (v) url.searchParams.set(k, v)
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url.toString(), { signal: controller.signal, cache: 'no-store' })
    if (!res.ok) throw new AmapWebError('UPSTREAM_HTTP', '高德服务返回 ' + res.status)
    return (await res.json()) as RawSearchResponse
  } catch (error) {
    if (error instanceof AmapWebError) throw error
    throw new AmapWebError('UPSTREAM_TIMEOUT', '高德服务请求超时或网络错误')
  } finally {
    clearTimeout(timer)
  }
}

function assertOk(data: RawSearchResponse): void {
  if (data.status === '1') return
  // 常见：INVALID_USER_KEY / DAILY_QUERY_OVER_LIMIT / INVALID_USER_SCODE
  const code = data.infocode || 'UPSTREAM_ERROR'
  throw new AmapWebError(code, data.info || '高德服务返回错误')
}

/**
 * 城市著名景点 + 城市中心（一次选城 = 2 次 Web 服务调用：district 取中心、place 取景点）
 *
 * 合规：与 searchPlaces 同口径——不落盘缓存、只裁剪展示必需字段、Key 不出服务端。
 * 配额：district 1 次 + place 1 次（每次选城），由调用路由按用户限流。
 */
export interface CityHighlightsBounds {
  minLat: number
  maxLat: number
  minLng: number
  maxLng: number
}

export async function fetchCityHighlights(city: string): Promise<{
  city: string
  center: { lat: number; lng: number } | null
  /** 景点包围盒：前端据此把地图缩放到「这座城市」的范围（而不是固定 zoom 11） */
  bounds: CityHighlightsBounds | null
  attractions: Array<{ id: string; name: string; lat: number; lng: number; keytag?: string; type?: string }>
}> {
  const key = readAmapWebKey()
  if (!key) throw new AmapWebError('NO_KEY', '尚未配置高德 Web 服务 Key', 503)
  const name = city.trim()
  if (!name) throw new AmapWebError('BAD_CITY', '缺少城市名', 400)

  // 1) 城市中心（district 的 center 是 'lng,lat'）
  let center: { lat: number; lng: number } | null = null
  try {
    const district = (await requestJson('/config/district', { keywords: name, subdistrict: '0', extensions: 'base' }, key)) as unknown as {
      status?: string
      info?: string
      infocode?: string
      districts?: Array<{ center?: string }>
    }
    assertOk(district as RawSearchResponse)
    const point = parseLocation(district.districts?.[0]?.center)
    if (point) center = point
  } catch {
    // 城市中心拿不到不致命：景点列表仍可用（前端用本地城市表兜底中心点）
  }

  // 2) 景点：风景名胜 + 公园/动物园/植物园 + 游乐场；5A 由 keytag/名称识别
  const data = await requestJson('/place/text', {
    keywords: '景点',
    city: name,
    types: '110000|110100|110200|110300|080501',
    offset: '25',
    page: '1',
    extensions: 'base',
  }, key)
  assertOk(data)
  const pois = Array.isArray(data.pois) ? data.pois : []
  const attractions = pois
    .map((poi) => {
      const point = parseLocation(poi.location)
      if (!point || !poi.name) return null
      return {
        id: poi.id || point.lng + ',' + point.lat + ',' + poi.name,
        name: poi.name,
        lat: point.lat,
        lng: point.lng,
        keytag: Array.isArray(poi.keytag) ? poi.keytag.join(',') : poi.keytag,
        type: poi.type,
      }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)

  // 包围盒：景点足够多时用它做「城市范围」适配；景点太少（<3）时不用，避免过度放大
  let bounds: CityHighlightsBounds | null = null
  if (attractions.length >= 3) {
    const lats = attractions.map((item) => item.lat)
    const lngs = attractions.map((item) => item.lng)
    bounds = {
      minLat: Math.min(...lats),
      maxLat: Math.max(...lats),
      minLng: Math.min(...lngs),
      maxLng: Math.max(...lngs),
    }
  }

  return { city: name, center, bounds, attractions }
}

export interface SearchPlacesParams {
  /** 关键字搜索（至少 2 个字） */
  keywords?: string
  /** 城市名（可选，提升相关性） */
  city?: string
  /** 周边搜索的中心点（与 keywords 二选一，优先周边） */
  center?: { lat: number; lng: number }
  radius?: number
  /** POI 分类，默认 110000（风景名胜） */
  types?: string
  limit?: number
}

/** 检索地点：有 center 走周边搜索，否则走关键字搜索；结果已裁剪、无缓存 */
export async function searchPlaces(params: SearchPlacesParams): Promise<AmapPoi[]> {
  const key = readAmapWebKey()
  if (!key) throw new AmapWebError('NO_KEY', '尚未配置高德 Web 服务 Key', 503)

  const limit = Math.min(25, Math.max(1, params.limit || 10))
  const common = { offset: String(limit), page: '1', extensions: 'base' }

  const data = params.center
    ? await requestJson('/place/around', {
        ...common,
        location: params.center.lng + ',' + params.center.lat,
        radius: String(Math.min(50000, Math.max(200, params.radius || 3000))),
        types: params.types || '110000',
      }, key)
    : await requestJson('/place/text', {
        ...common,
        keywords: (params.keywords || '').trim(),
        ...(params.city ? { city: params.city } : {}),
      }, key)

  assertOk(data)
  const pois = Array.isArray(data.pois) ? data.pois : []
  return pois.map(shapePoi).filter((poi): poi is AmapPoi => poi !== null)
}

export interface ReverseGeocodeResult {
  formattedAddress?: string
  province?: string
  city?: string
  district?: string
}

/** 逆地理：坐标 → 地址（一次调用，无缓存） */
export async function reverseGeocode(point: { lat: number; lng: number }): Promise<ReverseGeocodeResult> {
  const key = readAmapWebKey()
  if (!key) throw new AmapWebError('NO_KEY', '尚未配置高德 Web 服务 Key', 503)

  const url = new URL(BASE + '/geocode/regeo')
  url.searchParams.set('key', key)
  url.searchParams.set('location', point.lng + ',' + point.lat)
  url.searchParams.set('extensions', 'base')

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url.toString(), { signal: controller.signal, cache: 'no-store' })
    if (!res.ok) throw new AmapWebError('UPSTREAM_HTTP', '高德服务返回 ' + res.status)
    const data = (await res.json()) as {
      status?: string
      info?: string
      infocode?: string
      regeocode?: { formatted_address?: string; addressComponent?: { province?: string; city?: string; district?: string } }
    }
    assertOk(data as RawSearchResponse)
    const component = data.regeocode?.addressComponent
    return {
      formattedAddress: data.regeocode?.formatted_address,
      province: component?.province,
      city: component?.city || component?.province,
      district: component?.district,
    }
  } catch (error) {
    if (error instanceof AmapWebError) throw error
    throw new AmapWebError('UPSTREAM_TIMEOUT', '高德服务请求超时或网络错误')
  } finally {
    clearTimeout(timer)
  }
}
/* ------------------------------------------------------------------ */
/* 路径规划（驾车）：把「直线 + 估算」换成真实路线与真实耗时              */
/* ------------------------------------------------------------------ */

export interface DrivingRoute {
  /** 距离（公里，一位小数） */
  km: number
  /** 耗时（分钟，向上取整） */
  minutes: number
  /** 路线点（GCJ-02），已抽稀，供前端画线 */
  path: Array<{ lat: number; lng: number }>
}

/** 高德 polyline 是 "lng,lat;lng,lat;..."；解析失败返回 null（丢弃该段） */
function parsePolyline(polyline: unknown): Array<{ lat: number; lng: number }> {
  if (typeof polyline !== 'string' || !polyline) return []
  const points: Array<{ lat: number; lng: number }> = []
  for (const pair of polyline.split(';')) {
    const [lngRaw, latRaw] = pair.split(',')
    const lng = Number(lngRaw)
    const lat = Number(latRaw)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) continue
    points.push({ lat, lng })
  }
  return points
}

/** 等间隔抽稀到 maxPoints 个点（保留首尾，控制前端 payload 与绘制开销） */
export function thinPath(
  path: Array<{ lat: number; lng: number }>,
  maxPoints = 200,
): Array<{ lat: number; lng: number }> {
  if (path.length <= maxPoints) return path
  const out: Array<{ lat: number; lng: number }> = []
  const step = (path.length - 1) / (maxPoints - 1)
  for (let i = 0; i < maxPoints; i += 1) {
    out.push(path[Math.round(i * step)])
  }
  return out
}

/**
 * 解析高德驾车路径规划响应（纯函数，便于单测）：
 * · distance 单位米、duration 单位秒；
 * · 路径点来自 steps[].polyline（个别版本直接在 path 上给 polyline，一并兼容）；
 * · 任何关键字段缺失都返回 null，让调用方回退到估算（绝不展示半截数据）。
 */
export function parseDrivingRoute(raw: unknown, maxPoints = 200): DrivingRoute | null {
  const paths = (raw as { route?: { paths?: unknown } } | null)?.route?.paths
  if (!Array.isArray(paths) || paths.length === 0) return null
  const first = paths[0] as {
    distance?: unknown
    duration?: unknown
    steps?: Array<{ polyline?: unknown }>
    polyline?: unknown
  } | null
  if (!first) return null
  const meters = Number(first.distance)
  const seconds = Number(first.duration)
  if (!Number.isFinite(meters) || meters <= 0 || !Number.isFinite(seconds) || seconds <= 0) return null

  const points: Array<{ lat: number; lng: number }> = []
  if (Array.isArray(first.steps)) {
    for (const step of first.steps) points.push(...parsePolyline(step?.polyline))
  }
  if (points.length === 0) points.push(...parsePolyline(first.polyline))
  if (points.length < 2) return null

  return {
    km: Math.round((meters / 1000) * 10) / 10,
    minutes: Math.max(1, Math.ceil(seconds / 60)),
    path: thinPath(points, maxPoints),
  }
}

/** 驾车路径规划（服务端代理；失败抛 AmapWebError，调用方降级） */
export async function fetchDrivingRoute(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
): Promise<DrivingRoute> {
  const key = readAmapWebKey()
  if (!key || process.env.AMAP_MAP_ENABLED === '0') throw new AmapWebError('DISABLED', '路径规划未启用', 503)

  const url = new URL('https://restapi.amap.com/v3/direction/driving')
  url.searchParams.set('key', key)
  url.searchParams.set('origin', origin.lng + ',' + origin.lat)
  url.searchParams.set('destination', destination.lng + ',' + destination.lat)
  url.searchParams.set('extensions', 'all')
  url.searchParams.set('strategy', '0')

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url.toString(), { signal: controller.signal, cache: 'no-store' })
    if (!res.ok) throw new AmapWebError('UPSTREAM_HTTP', '高德服务返回 ' + res.status)
    const json = (await res.json()) as { status?: string; info?: string; infocode?: string }
    if (json.status !== '1') {
      throw new AmapWebError('UPSTREAM_STATUS', json.info || '路径规划失败', 502)
    }
    const route = parseDrivingRoute(json as unknown)
    if (!route) throw new AmapWebError('UPSTREAM_STATUS', '路径规划结果为空', 502)
    return route
  } catch (error) {
    if (error instanceof AmapWebError) throw error
    throw new AmapWebError('NETWORK', '路径规划请求失败', 502)
  } finally {
    clearTimeout(timer)
  }
}