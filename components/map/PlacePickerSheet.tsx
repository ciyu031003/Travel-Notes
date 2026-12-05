'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MapPin, Search, Sparkles, X } from '@/lib/mobile/icon-system'
import { Icon } from '@/components/mobile/Icon'
import { useModalLayer } from '@/hooks/use-modal-layer'
import { getAllCities } from '@/data/cities'
import { apiUrl } from '@/lib/api-base'
import { consumeSession, createSessionBudget, shouldDegrade, readMonthlyUsage, recordMonthlyUsage, DEFAULT_MONTHLY_LIMITS } from '@/lib/map/quota-guard'
import { useMapCapabilities } from '@/lib/map/use-map-capabilities'
import { useMapDisplayMode } from '@/lib/map/use-map-display-mode'
import { useCityHighlights } from '@/lib/map/use-city-highlights'
import { resolvePlaceFromLocationText } from '@/lib/map/city-coords'
import { clusterAttractions, zoomForBounds } from '@/lib/map/city-highlights'
import { useCityDistrictBounds } from '@/lib/map/use-city-district-bounds'
import { boundsCenter } from '@/lib/map/city-district'
import AmapView from './AmapView'
import TripOfflineMap from './TripOfflineMap'
import type { MapMarker, PlaceRef } from '@/lib/map/types'

/** 远端检索最少字数（高德关键字搜索 <2 字意义不大，也浪费配额） */
const MIN_QUERY = 2
/** 输入防抖：400ms（方案 v2 §4.2） */
const DEBOUNCE_MS = 400
/** 本地城市表最多展示条数 */
const LOCAL_LIMIT = 8
/** 无焦点时的全国视野中心（GCJ-02） */
const CHINA_CENTER = { lat: 34.5, lng: 104.5 }

interface RemotePlace {
  id: string
  name: string
  address?: string
  lat: number
  lng: number
  city?: string
  district?: string
  distance?: number
}

/** 本地城市 → PlaceRef（0 配额、离线可用） */
function localPlaces(query: string): PlaceRef[] {
  const q = query.trim()
  if (!q) return []
  return getAllCities()
    .filter((city) => city.name.includes(q) || city.nameEn.toLowerCase().includes(q.toLowerCase()))
    .slice(0, LOCAL_LIMIT)
    .map((city) => ({
      name: city.name,
      lat: city.lat,
      lng: city.lng,
      coordSys: 'gcj02' as const,
      source: 'city' as const,
      city: city.name,
    }))
}

/** 初始输入 → 本地城市焦点（0 配额，用于打开抽屉时地图对准城市） */
function resolveCityFocus(text: string): PlaceRef | null {
  const q = text.trim()
  if (!q) return null
  const all = getAllCities()
  const hit =
    all.find((city) => city.name === q) ||
    all.find((city) => q.startsWith(city.name)) ||
    all.find((city) => q.includes(city.name))
  if (!hit) return null
  return { name: hit.name, lat: hit.lat, lng: hit.lng, coordSys: 'gcj02', source: 'city', city: hit.name }
}

/**
 * 地点选择抽屉（P2）
 * ============================================================================
 * 交互与配额（方案 v2 §4.1 / D5）：
 *  · 本地优先：输入先在 data/cities.ts 里筛（0 配额、离线可用），命中即可点；
 *  · 远端补充：只有「已启用检索 + 字数够 + 会话预算未用尽」才请求 /api/map/search；
 *  · 会话预算：一次打开抽屉最多 4 次检索（quota-guard），超了只给本地结果 + 提示；
 *  · 结果只在内存里，不落盘（协议 3.5），关闭抽屉即丢弃；
 *  · 远端失败一律降级为「本地结果 + 一行人话说明」，不弹错误。
 */
export default function PlacePickerSheet({
  open,
  onClose,
  onSelect,
  initialQuery = '',
  cityHint,
  title = '选择地点',
}: {
  open: boolean
  onClose: () => void
  onSelect: (place: PlaceRef) => void
  initialQuery?: string
  cityHint?: string
  title?: string
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  /** 全屏弹层基座：焦点圈定/恢复、背景 inert、滚动锁、ESC/返回键关闭 */
  useModalLayer({ open, onClose, panelRef })
  const { capabilities } = useMapCapabilities()
  // 注意：不要把这个 hook 的返回值再 setState（每次渲染新对象 → effect 死循环）；直接用
  const displayMode = useMapDisplayMode()
  const [query, setQuery] = useState(initialQuery)
  const [remote, setRemote] = useState<RemotePlace[]>([])
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState('')
  const budgetRef = useRef(createSessionBudget())
  const requestSeqRef = useRef(0)
  const [monthlySearch, setMonthlySearch] = useState(0)
  /** 地图当前对准的城市（输入命中本地城市时自动移动，0 配额） */
  const [focus, setFocus] = useState<PlaceRef | null>(null)
  /** 用户在地图上点选的位置（未确认前不关闭抽屉） */
  const [pickedPoint, setPickedPoint] = useState<{ lat: number; lng: number; address?: string } | null>(null)
  const [regeoLoading, setRegeoLoading] = useState(false)
  /** 附近景点推荐（P2.5）：仅会话内存，按城市名去重，不落盘 */
  const [nearby, setNearby] = useState<{ cityName: string; items: RemotePlace[] } | null>(null)
  const nearbyCacheRef = useRef<Map<string, RemotePlace[]>>(new Map())

  useEffect(() => {
    if (!open) return
    setMonthlySearch(readMonthlyUsage('search'))
  }, [open])

  const monthlyDegraded = shouldDegrade(monthlySearch, DEFAULT_MONTHLY_LIMITS.search)
  const remoteEnabled = capabilities.searchEnabled && !monthlyDegraded

  useEffect(() => {
    if (!open) return
    setQuery(initialQuery)
    setRemote([])
    setNearby(null)
    setNotice('')
    setPickedPoint(null)
    setFocus(initialQuery.trim() ? resolveCityFocus(initialQuery) : null)
    budgetRef.current = createSessionBudget()
  }, [open, initialQuery])

  const local = useMemo(() => localPlaces(query), [query])

  /** 输入命中本地城市 → 地图自动对准（用户已手动点选时不抢焦点） */
  useEffect(() => {
    if (!open || pickedPoint) return
    const first = local[0]
    if (first) setFocus(first)
  }, [open, local, pickedPoint])

  /** 空查询时的常用目的地（0 配额，来自本地城市表） */
  const quickCities = useMemo(() => {
    const names = ['北京', '上海', '大理', '厦门', '青岛', '成都', '杭州', '西安']
    const all = getAllCities()
    return names
      .map((name) => all.find((city) => city.name === name))
      .filter((city): city is NonNullable<typeof city> => Boolean(city))
      .slice(0, 6)
  }, [])

  const runRemoteSearch = useCallback(
    async (text: string) => {
      const q = text.trim()
      if (!remoteEnabled || q.length < MIN_QUERY) return
      const budget = consumeSession(budgetRef.current, 'search')
      if (!budget.allowed) {
        setNotice('本次检索次数已用完，可继续从本地城市里选')
        return
      }
      budgetRef.current = budget.budget
      const seq = requestSeqRef.current + 1
      requestSeqRef.current = seq
      setLoading(true)
      try {
        const params = new URLSearchParams({ q })
        if (cityHint) params.set('city', cityHint)
        const res = await fetch(apiUrl('/api/map/search?' + params.toString()), { credentials: 'include' })
        const data = (await res.json().catch(() => null)) as { items?: RemotePlace[]; degraded?: boolean; reason?: string } | null
        if (seq !== requestSeqRef.current) return
        if (!res.ok || data?.degraded) {
          setRemote([])
          setNotice('在线检索暂不可用，可先用本地城市（离线可用）')
          return
        }
        recordMonthlyUsage('search', 1)
        setRemote(Array.isArray(data?.items) ? data.items.slice(0, 10) : [])
        setNotice('')
      } catch {
        if (seq === requestSeqRef.current) {
          setRemote([])
          setNotice('网络不可用，可先用本地城市（离线可用）')
        }
      } finally {
        if (seq === requestSeqRef.current) setLoading(false)
      }
    },
    [cityHint, remoteEnabled],
  )

  useEffect(() => {
    if (!open) return
    const q = query.trim()
    if (q.length < MIN_QUERY) {
      setRemote([])
      return
    }
    const timer = window.setTimeout(() => void runRemoteSearch(q), DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [query, open, runRemoteSearch])

  /**
   * 附近景点推荐（P2.5，方案 §4.1：选点后按周边搜索取一页 25 条，仅会话内存）：
   *  · 只在命中一个本地城市、且检索可用、会话预算还有余量时触发；
   *  · 结果用来「帮用户从城市进一步落到具体景点」，点选即回填；
   *  · 失败静默（不打扰用户用本地城市）。
   */
  useEffect(() => {
    if (!open || !remoteEnabled) return
    const first = local[0]
    if (!first) {
      setNearby(null)
      return
    }
    const cityName = first.name
    if (nearby?.cityName === cityName) return
    const cached = nearbyCacheRef.current.get(cityName)
    if (cached) {
      setNearby({ cityName, items: cached })
      return
    }
    const timer = window.setTimeout(async () => {
      const budget = consumeSession(budgetRef.current, 'search')
      if (!budget.allowed) return
      budgetRef.current = budget.budget
      try {
        const params = new URLSearchParams({
          lat: String(first.lat),
          lng: String(first.lng),
          types: '110000',
        })
        const res = await fetch(apiUrl('/api/map/search?' + params.toString()), { credentials: 'include' })
        const data = (await res.json().catch(() => null)) as { items?: RemotePlace[]; degraded?: boolean } | null
        if (!res.ok || data?.degraded || !Array.isArray(data?.items)) return
        const items = data.items.slice(0, 8)
        nearbyCacheRef.current.set(cityName, items)
        recordMonthlyUsage('search', 1)
        setNearby({ cityName, items })
      } catch {
        // 静默：本地城市仍可点
      }
    }, 600)
    return () => window.clearTimeout(timer)
  }, [open, remoteEnabled, local, nearby])

  const pick = useCallback(
    (place: PlaceRef) => {
      onSelect(place)
      onClose()
    },
    [onClose, onSelect],
  )

  /** 地图点击：先落点，再尝试逆地理补地址（无 Key / 超预算时只显示经纬度） */
  const handleMapClick = useCallback(
    async (point: { lat: number; lng: number }) => {
      setPickedPoint({ lat: point.lat, lng: point.lng })
      if (!remoteEnabled) return
      const budget = consumeSession(budgetRef.current, 'regeo')
      if (!budget.allowed) return
      budgetRef.current = budget.budget
      setRegeoLoading(true)
      try {
        const res = await fetch(apiUrl('/api/map/regeo?lat=' + point.lat + '&lng=' + point.lng), { credentials: 'include' })
        const data = (await res.json().catch(() => null)) as { result?: { formattedAddress?: string; city?: string; district?: string }; degraded?: boolean } | null
        if (!res.ok || data?.degraded || !data?.result) return
        const address = data.result.formattedAddress || [data.result.city, data.result.district].filter(Boolean).join('')
        if (address) setPickedPoint((prev) => (prev ? { ...prev, address } : prev))
        recordMonthlyUsage('regeo', 1)
      } catch {
        // 静默：保留经纬度即可确认
      } finally {
        setRegeoLoading(false)
      }
    },
    [remoteEnabled],
  )

  /** 地图上要画的地点：手动点选 > 当前对准的城市 */
  const pickedPlace = useMemo<PlaceRef | null>(() => {
    if (!pickedPoint) return null
    return {
      name: pickedPoint.address || '地图选点',
      address: pickedPoint.address,
      lat: pickedPoint.lat,
      lng: pickedPoint.lng,
      coordSys: 'gcj02',
      source: 'manual',
    }
  }, [pickedPoint])

  /**
   * 当前聚焦的城市名：本地城市表选中（source='city'）优先，其次 place.city；
   * 用户逐字输入时也能从文本里解析出城市 → 地图自动切到该城市范围并加载景点。
   */
  const cityName = useMemo(() => {
    if (focus?.city) return focus.city
    if (focus?.source === 'city') return focus.name
    const resolved = resolvePlaceFromLocationText(query)
    return resolved?.city || resolved?.name || null
  }, [focus, query])

  const { data: cityData, loading: cityLoading } = useCityHighlights(cityName, open)
  /** 真实城市边界（DistrictSearch）：把「城市范围」换成行政区 bbox，而不是景点近似 */
  const districtBounds = useCityDistrictBounds(cityName, open && Boolean(cityName))

  /** 城市景点 → 3D 图标标记（5A 金色徽章 / 游乐园过山车 / 其他景点小圆点） */
  const attractionMarkers = useMemo<MapMarker[]>(() => {
    const list: MapMarker[] = []
    // 与城市景点地图同口径：同分类近邻合成「带数字」的 3D 徽章
    for (const cluster of clusterAttractions(cityData?.attractions || [], 0.04, ['five-a'])) {
      // 其他景点交给原生 POI 图层（官方图标），这里只画 5A 与游乐园
      if (cluster.category === 'scenic') continue
      const label = cluster.count > 1 ? cluster.names[0] + ' 等 ' + cluster.count + ' 处' : cluster.names[0]
      list.push({
        id: 'city-' + cluster.category + '-' + cluster.lat.toFixed(4),
        place: { name: label, lat: cluster.lat, lng: cluster.lng, coordSys: 'gcj02', source: 'amap' },
        kind: cluster.category,
        count: cluster.count,
        label,
      })
    }
    return list
  }, [cityData])

  const mapMarkers = useMemo<MapMarker[]>(() => {
    const list: PlaceRef[] = []
    if (pickedPlace) list.push(pickedPlace)
    else if (focus) list.push(focus)
    const own = list.map((place, index) => ({ id: 'picker-' + index, place, label: place.name }))
    // 选城后把该城市的著名景点一起画上（5A / 游乐园用 3D 悬浮图标）
    return pickedPlace ? own : [...attractionMarkers, ...own]
  }, [pickedPlace, focus, attractionMarkers])

  /** 地图视野：选点 > 城市边界中心 > 城市中心（接口返回）> 本地城市兜底 > 全国 */
  const mapCenter = useMemo(() => {
    if (pickedPoint) return { lat: pickedPoint.lat, lng: pickedPoint.lng }
    if (districtBounds) return boundsCenter(districtBounds)
    if (cityData?.center) return cityData.center
    if (focus) return { lat: focus.lat, lng: focus.lng }
    return CHINA_CENTER
  }, [pickedPoint, districtBounds, cityData, focus])

  // 城市范围：真实行政区边界 > 景点包围盒 > 固定档位；手动点选后放大到街道级
  const mapZoom = pickedPoint
    ? 15
    : districtBounds
      ? zoomForBounds(districtBounds)
      : cityData
        ? zoomForBounds(cityData.bounds)
        : focus
          ? 11
          : 4

  const cityCounts = cityData?.counts ?? { fiveA: 0, themePark: 0, scenic: 0 }

  /**
   * 已选位置的展示名：优先反地理地址/景点名 → 城市名 → 「所选位置」。
   * 之前一律显示「地图选点」，用户回填到目的地后完全看不出选了哪里。
   */
  const pickedDisplayName = pickedPoint
    ? (pickedPoint.address || '').trim() || (cityName ? cityName + ' 附近' : '所选位置')
    : ''

  const confirmPicked = useCallback(() => {
    if (!pickedPoint) return
    const name = pickedPoint.address?.trim() || (cityName ? cityName + ' 附近' : '所选位置')
    pick({
      name,
      address: pickedPoint.address,
      lat: pickedPoint.lat,
      lng: pickedPoint.lng,
      coordSys: 'gcj02',
      source: 'manual',
    })
  }, [pickedPoint, pick])

  const pickRemote = useCallback(
    (item: RemotePlace) => {
      pick({
        name: item.name,
        address: item.address,
        lat: item.lat,
        lng: item.lng,
        coordSys: 'gcj02',
        source: 'amap',
        city: item.city,
        district: item.district,
      })
    },
    [pick],
  )

  // 全屏弹层没有抽屉的"退场动画"，直接用挂载/卸载控制可见性（关闭时不留 DOM，避免遮挡点击）
  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[140] overflow-hidden bg-[var(--m-bg)]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      ref={panelRef}
      tabIndex={-1}
    >
      {/*
        全屏地图（2026-12 改版）：此前选点是小抽屉里的 168px 小图，找地点非常难。
        现在地图铺满整屏，搜索/城市切换浮在顶部，结果与已选位置浮在底部面板。
        有 Key 时是高德实时图（可拖动、缩放、点选任意位置）；无 Key/离线时用离线示意图。
      */}
      <div className="absolute inset-0" data-testid="picker-map">
          {capabilities.enabled ? (
            <AmapView
              center={mapCenter}
              zoom={mapZoom}
              markers={mapMarkers}
              poiLayer
              onMarkerClick={(id) => {
                // 点景点图标 = 选中这个景点（填入已选位置，点「用这个位置」即回填目的地）
                const marker = attractionMarkers.find((item) => item.id === id)
                if (!marker) return
                setPickedPoint({ lat: marker.place.lat, lng: marker.place.lng, address: marker.label || marker.place.name })
              }}
              dark={displayMode.dark}
              liteMode={displayMode.liteMode}
              onMapClick={handleMapClick}
              ariaLabel="地图选点：点击地图任意位置选择地点"
              className="h-full w-full"
            />
          ) : (
            <TripOfflineMap places={pickedPlace ? [pickedPlace] : focus ? [focus] : []} focus={Boolean(focus || pickedPlace)} />
          )}
          <span className="pointer-events-none absolute left-3 top-[calc(env(safe-area-inset-top)+108px)] rounded-full bg-[var(--m-surface-solid)]/92 px-2.5 py-1 text-[11px] font-medium text-[var(--m-muted)] shadow-[var(--m-shadow-sm)]">
            {capabilities.enabled ? (cityName ? cityName + ' · 拖动地图选点' : '拖动地图选点') : '离线示意图 · 仅城市定位'}
          </span>
      </div>

      {/* 悬浮头部：关闭 + 搜索（全屏下搜索必须触手可及） */}
      <header className="absolute inset-x-0 top-0 z-20 px-3 pb-2 pt-[calc(env(safe-area-inset-top)+10px)]">
        <div className="flex items-center gap-2 rounded-[16px] bg-[var(--m-surface-solid)]/95 p-1.5 shadow-[var(--m-shadow-md)] backdrop-blur">
          <button type="button" onClick={onClose} aria-label="关闭" className="m-icon-btn shrink-0 text-[var(--m-muted)]">
            <Icon icon={X} size="sm" />
          </button>
          <label className="relative block min-w-0 flex-1">
            <span className="sr-only">搜索地点</span>
            <Icon icon={Search} size="sm" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--m-muted)]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索城市、景点或地址"
              autoFocus
              className="h-10 w-full rounded-[12px] bg-transparent pl-9 pr-2 text-[15px] text-[var(--m-text)] outline-none placeholder:text-[var(--m-muted)]"
            />
          </label>
        </div>
        {query.trim().length === 0 && quickCities.length > 0 && (
          <div data-testid="quick-cities" className="mt-2 -mx-3 flex gap-1.5 overflow-x-auto px-3">
            {quickCities.map((city) => (
              <button
                key={'quick-' + city.id}
                type="button"
                onClick={() => setQuery(city.name)}
                className="inline-flex h-8 shrink-0 items-center rounded-full border border-[var(--m-line)] bg-[var(--m-surface-solid)]/92 px-3 text-[13px] font-medium text-[var(--m-text)] shadow-[var(--m-shadow-sm)]"
              >
                {city.name}
              </button>
            ))}
          </div>
        )}
      </header>

      {/* 底部面板：已选位置 / 城市景点 / 搜索结果（可滚动，不遮挡地图拖动） */}
      <div className="absolute inset-x-0 bottom-0 z-20 max-h-[52%] overflow-y-auto rounded-t-[20px] bg-[var(--m-surface-solid)]/97 px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3 shadow-[var(--m-shadow-lg)] backdrop-blur">
        <div className="mb-2 flex justify-center">
          <span className="h-1 w-10 rounded-full bg-[var(--m-line)]" aria-hidden="true" />
        </div>

        {/* 城市景点图例：5A ×N / 游乐园 ×N / 景点 ×N（选城后自动出现） */}
        {(cityLoading || cityCounts.fiveA > 0 || cityCounts.themePark > 0 || cityCounts.scenic > 0) && (
          <div className="flex gap-1.5 overflow-x-auto" data-testid="picker-city-highlights">
            {cityLoading && <span className="text-[11px] text-[var(--m-faint)]">正在找这座城市的景点…</span>}
            {cityCounts.fiveA > 0 && (
              <span className="inline-flex flex-none items-center gap-1 rounded-full bg-[var(--m-surface-2)] px-2.5 py-1 text-[11px] text-[var(--m-muted)]">
                <span className="inline-block h-3 w-3 flex-none" aria-hidden="true" />
                5A ×{cityCounts.fiveA}
              </span>
            )}
            {cityCounts.themePark > 0 && (
              <span className="inline-flex flex-none items-center rounded-full bg-[var(--m-surface-2)] px-2.5 py-1 text-[11px] text-[var(--m-muted)]">
                游乐园 ×{cityCounts.themePark}
              </span>
            )}
            {cityCounts.scenic > 0 && (
              <span className="inline-flex flex-none items-center rounded-full bg-[var(--m-surface-2)] px-2.5 py-1 text-[11px] text-[var(--m-muted)]">
                景点 ×{cityCounts.scenic}
              </span>
            )}
          </div>
        )}

        {pickedPoint && (
          <div className="flex items-center gap-2 rounded-[12px] bg-[var(--m-surface-2)] px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-[var(--m-text)]">已选位置</p>
              <p className="truncate text-[11px] leading-[16px] text-[var(--m-muted)]">
                {regeoLoading ? '正在获取地址…' : pickedDisplayName}
              </p>
            </div>
            <button
              type="button"
              onClick={confirmPicked}
              className="inline-flex h-9 shrink-0 items-center rounded-full bg-[var(--m-accent-strong)] px-4 text-[13px] font-semibold text-[var(--m-on-accent)]"
            >
              用这个位置
            </button>
          </div>
        )}

        {notice && <p role="status" className="text-[13px] leading-[18px] text-[var(--m-muted)]">{notice}</p>}

        {local.length > 0 && (
          <section>
            <p className="mb-1 flex items-center gap-1 text-[13px] font-semibold text-[var(--m-muted)]">
              <Icon icon={MapPin} size="sm" />
              本地城市（离线可用）
            </p>
            <ul className="divide-y divide-[var(--m-line)]">
              {local.map((place) => (
                <li key={'local-' + place.name}>
                  <button
                    type="button"
                    onClick={() => pick(place)}
                    className="flex min-h-11 w-full items-center gap-2 px-1 py-2 text-left"
                  >
                    <span className="min-w-0 flex-1 truncate text-[15px] text-[var(--m-text)]">{place.name}</span>
                    <span className="shrink-0 text-[13px] text-[var(--m-faint)]">城市中心</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {nearby && nearby.items.length > 0 && (
          <section data-testid="nearby-places">
            <p className="mb-1 flex items-center gap-1 text-[13px] font-semibold text-[var(--m-muted)]">
              <Icon icon={Sparkles} size="sm" />
              {nearby.cityName} · 附近景点推荐（来自高德 · 实时）
            </p>
            <ul className="divide-y divide-[var(--m-line)]">
              {nearby.items.map((item) => (
                <li key={'nearby-' + item.id}>
                  <button
                    type="button"
                    onClick={() => pickRemote(item)}
                    className="flex min-h-11 w-full flex-col justify-center gap-0.5 px-1 py-2 text-left"
                  >
                    <span className="truncate text-[15px] text-[var(--m-text)]">{item.name}</span>
                    {item.address && <span className="truncate text-[13px] text-[var(--m-faint)]">{item.address}</span>}
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-[11px] text-[var(--m-faint)]">推荐结果不保存，关闭后不再保留</p>
          </section>
        )}

        {(loading || remote.length > 0) && (
          <section>
            <p className="mb-1 flex items-center gap-1 text-[13px] font-semibold text-[var(--m-muted)]">
              <Icon icon={Sparkles} size="sm" />
              高德实时结果{loading ? '（搜索中…）' : ''}
            </p>
            <ul className="divide-y divide-[var(--m-line)]">
              {remote.map((item) => (
                <li key={'remote-' + item.id}>
                  <button
                    type="button"
                    onClick={() => pickRemote(item)}
                    className="flex min-h-11 w-full flex-col justify-center gap-0.5 px-1 py-2 text-left"
                  >
                    <span className="truncate text-[15px] text-[var(--m-text)]">{item.name}</span>
                    {item.address && <span className="truncate text-[13px] text-[var(--m-faint)]">{item.address}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {query.trim().length >= MIN_QUERY && local.length === 0 && remote.length === 0 && !loading && (
          <p className="text-[13px] leading-[18px] text-[var(--m-muted)]">
            没有匹配结果。
            {remoteEnabled ? '可以换个说法，或直接手输地点名。' : '在线检索暂不可用，可直接手输地点名。'}
          </p>
        )}
      </div>
    </div>
  )
}