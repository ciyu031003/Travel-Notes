'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { BedDouble, Clock, Landmark, MapPin, Mountain, Pencil, Search, Sparkles, UtensilsCrossed, X } from '@/lib/mobile/icon-system'
import { Icon } from '@/components/mobile/Icon'
import { useModalLayer } from '@/hooks/use-modal-layer'
import { getAllCities } from '@/data/cities'
import { apiUrl } from '@/lib/api-base'
import { consumeSession, createSessionBudget, shouldDegrade, readMonthlyUsage, recordMonthlyUsage, DEFAULT_MONTHLY_LIMITS } from '@/lib/map/quota-guard'
import { useMapCapabilities } from '@/lib/map/use-map-capabilities'
import { useMapDisplayMode } from '@/lib/map/use-map-display-mode'
import { useCityHighlights } from '@/lib/map/use-city-highlights'
import { resolvePlaceFromLocationText } from '@/lib/map/city-coords'
import { clusterAttractions, zoomForBounds, type Attraction } from '@/lib/map/city-highlights'
import { useCityDistrictBounds } from '@/lib/map/use-city-district-bounds'
import { armMapRuntime } from '@/lib/map/use-map-runtime'
import { boundsCenter } from '@/lib/map/city-district'
import AmapView, { type AmapViewHandle } from './AmapView'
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
  /** 高德 POI 类型（编码或中文串），用于结果行分类图标 */
  type?: string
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

/** 距离文案：接口给的是米（周边搜索才有） */
function formatMeters(meters?: number): string {
  if (typeof meters !== 'number' || !Number.isFinite(meters) || meters <= 0) return ''
  if (meters < 1000) return Math.round(meters) + 'm'
  return (meters / 1000).toFixed(1) + 'km'
}

/** 检索结果分类：高德 type 既可能是编码（11xxxx），也可能是中文串 */
function categoryOf(type?: string) {
  const raw = (type || '').toLowerCase()
  if (raw.startsWith('05') || raw.includes('餐饮') || raw.includes('美食')) return { icon: UtensilsCrossed, label: '餐饮' }
  if (raw.startsWith('10') || raw.includes('住宿') || raw.includes('酒店')) return { icon: BedDouble, label: '住宿' }
  if (raw.startsWith('11') || raw.includes('景点') || raw.includes('风景')) return { icon: Mountain, label: '景点' }
  if (raw.startsWith('14') || raw.includes('文化') || raw.includes('博物馆')) return { icon: Landmark, label: '文化' }
  return { icon: MapPin, label: '地点' }
}

/** 命中关键词高亮（不用 dangerouslySetInnerHTML） */
function Highlighted({ text, query }: { text: string; query: string }) {
  const keyword = query.trim()
  if (!keyword) return <>{text}</>
  const index = text.toLowerCase().indexOf(keyword.toLowerCase())
  if (index < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, index)}
      <mark className="bg-transparent font-semibold text-[var(--m-accent-strong)]">
        {text.slice(index, index + keyword.length)}
      </mark>
      {text.slice(index + keyword.length)}
    </>
  )
}

/** 检索结果行：分类图标 + 名称命中高亮 + 地址/距离 */
function ResultRow({
  item,
  query,
  onPick,
}: {
  item: RemotePlace
  query: string
  onPick: (item: RemotePlace) => void
}) {
  const category = categoryOf(item.type)
  const distance = formatMeters(item.distance)
  return (
    <button type="button" onClick={() => onPick(item)} className="flex min-h-11 w-full items-center gap-2.5 px-1 py-2 text-left">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--m-surface-2)] text-[var(--m-muted)]">
        <Icon icon={category.icon} size="sm" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] text-[var(--m-text)]">
          <Highlighted text={item.name} query={query} />
        </span>
        <span className="block truncate text-[12px] leading-[16px] text-[var(--m-faint)]">
          {[category.label, item.address].filter(Boolean).join(' · ')}
        </span>
      </span>
      {distance && <span className="shrink-0 text-[12px] text-[var(--m-muted)]">{distance}</span>}
    </button>
  )
}

/** 最近使用（本机自己的选择，不是高德服务数据；只存展示必需字段） */
const RECENTS_KEY = 'tn:map:recents:v1'
const RECENTS_LIMIT = 6

function readRecents(): PlaceRef[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(RECENTS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is PlaceRef => {
        const value = item as Partial<PlaceRef> | null
        return Boolean(
          value &&
            typeof value.name === 'string' &&
            value.name.trim() &&
            typeof value.lat === 'number' &&
            Number.isFinite(value.lat) &&
            typeof value.lng === 'number' &&
            Number.isFinite(value.lng),
        )
      })
      .map((item) => ({
        ...item,
        coordSys: 'gcj02' as const,
        source: (item.source as PlaceRef['source']) || 'manual',
      }))
      .slice(0, RECENTS_LIMIT)
  } catch {
    return []
  }
}

function rememberPlace(place: PlaceRef): PlaceRef[] {
  const next = [
    place,
    ...readRecents().filter(
      (item) =>
        !(item.name === place.name && Math.abs(item.lat - place.lat) < 1e-5 && Math.abs(item.lng - place.lng) < 1e-5),
    ),
  ].slice(0, RECENTS_LIMIT)
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENTS_KEY, JSON.stringify(next))
    } catch {
      // 存储不可用不影响选点
    }
  }
  return next
}

/** 同坐标判断（5 位小数，约 1m） */
function isSamePoint(a: { lat: number; lng: number } | null, b: { lat: number; lng: number }): boolean {
  return Boolean(a && Math.abs(a.lat - b.lat) < 1e-5 && Math.abs(a.lng - b.lng) < 1e-5)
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
  const [pickedPoint, setPickedPoint] = useState<{ lat: number; lng: number; address?: string; name?: string } | null>(null)
  /** 落点方式：center=拖动/点按地图；marker=点了自绘景点徽章；poi=点了高德原生 POI 热点 */
  const [pickedVia, setPickedVia] = useState<'center' | 'marker' | 'poi' | null>(null)
  /** 已选地址可编辑（逆地理只有 3 次预算，取不到地址时不能是死路） */
  const [editingAddress, setEditingAddress] = useState(false)
  const [addressDraft, setAddressDraft] = useState('')
  const [regeoLoading, setRegeoLoading] = useState(false)
  const mapRef = useRef<AmapViewHandle | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const regeoSeqRef = useRef(0)
  const regeoAbortRef = useRef<AbortController | null>(null)
  /** 会话内坐标→地址去重（不落盘；相同坐标不重复扣逆地理预算） */
  const regeoCacheRef = useRef<Map<string, string>>(new Map())
  /** 同一坐标正在请求中：地图 click 与 POI hotspotclick 会几乎同时触发，避免双扣预算 */
  const regeoInflightRef = useRef<Set<string>>(new Set())
  const editingRef = useRef(false)
  const pickedViaRef = useRef<'center' | 'marker' | 'poi' | null>(null)
  const markerGuardRef = useRef(0)
  /** 附近景点推荐（P2.5）：仅会话内存，按城市名去重，不落盘 */
  const [nearby, setNearby] = useState<{ cityName: string; items: RemotePlace[] } | null>(null)
  /** 「搜索此区域」的结果（P1）：只在内存里，切点/关闭即清 */
  const [areaItems, setAreaItems] = useState<RemotePlace[] | null>(null)
  const [areaLoading, setAreaLoading] = useState(false)
  /** 最近使用（本机选择，最多 6 条） */
  const [recents, setRecents] = useState<PlaceRef[]>([])
  const nearbyCacheRef = useRef<Map<string, RemotePlace[]>>(new Map())

  useEffect(() => {
    if (!open) return
    setMonthlySearch(readMonthlyUsage('search'))
  }, [open])

  editingRef.current = editingAddress
  pickedViaRef.current = pickedVia
  /**
   * 打开后把焦点交给搜索框（useModalLayer 默认会 focus 面板里第一个可聚焦元素 = 关闭键，
   * 那会让用户先看到一圈焦点框、还要多点一下才能输入）。
   */
  useEffect(() => {
    if (!open) return
    const frame = window.requestAnimationFrame(() => searchInputRef.current?.focus({ preventScroll: true }))
    return () => window.cancelAnimationFrame(frame)
  }, [open])

  /**
   * 打开选点器 = 用户明确要用地图：此刻才启用地图运行时（加载高德 SDK）。
   * useLayoutEffect 会在 AmapView 的 passive effect 之前执行，首帧就能加载。
   */
  useLayoutEffect(() => {
    if (open) armMapRuntime()
  }, [open])

  const monthlyDegraded = shouldDegrade(monthlySearch, DEFAULT_MONTHLY_LIMITS.search)
  const remoteEnabled = capabilities.searchEnabled && !monthlyDegraded

  useEffect(() => {
    if (!open) {
      regeoAbortRef.current?.abort()
      return
    }
    setQuery(initialQuery)
    setRemote([])
    setNearby(null)
    setNotice('')
    setPickedPoint(null)
    setPickedVia(null)
    setAreaItems(null)
    setAreaLoading(false)
    setRecents(readRecents())
    setEditingAddress(false)
    setAddressDraft('')
    setRegeoLoading(false)
    regeoSeqRef.current += 1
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
          types: '110000|110100|110200|110300|080501',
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
      // 只在用户真正选中后记录（本机最近使用，不是高德服务数据）
      setRecents(rememberPlace(place))
      onSelect(place)
      onClose()
    },
    [onClose, onSelect],
  )

  /**
   * 逆地理（P0）
   * ---------------------------------------------------------------------------
   * · 预算 3 次/会话；同一坐标只请求一次（会话内去重，不落盘）；
   * · 每次请求带 AbortController + 序号：慢响应回来不会把旧地址写到新落点上；
   * · 失败只给一行提示，不阻断「用这个位置」——名字可以直接手填。
   */
  const resolveAddress = useCallback(
    async (point: { lat: number; lng: number }) => {
      if (!remoteEnabled) return
      const key = point.lat.toFixed(5) + ',' + point.lng.toFixed(5)
      const cached = regeoCacheRef.current.get(key)
      if (cached) {
        setPickedPoint((prev) => (isSamePoint(prev, point) && prev ? { ...prev, address: cached } : prev))
        if (!editingRef.current && pickedViaRef.current !== 'poi') setAddressDraft(cached)
        return
      }
      if (regeoInflightRef.current.has(key)) return
      const budget = consumeSession(budgetRef.current, 'regeo')
      if (!budget.allowed) {
        setNotice('地址查询次数已用完，可以直接手填地点名')
        return
      }
      budgetRef.current = budget.budget
      regeoInflightRef.current.add(key)
      const seq = regeoSeqRef.current + 1
      regeoSeqRef.current = seq
      regeoAbortRef.current?.abort()
      const controller = new AbortController()
      regeoAbortRef.current = controller
      setRegeoLoading(true)
      try {
        const res = await fetch(apiUrl('/api/map/regeo?lat=' + point.lat + '&lng=' + point.lng), {
          credentials: 'include',
          signal: controller.signal,
        })
        const data = (await res.json().catch(() => null)) as {
          result?: { formattedAddress?: string; city?: string; district?: string }
          degraded?: boolean
        } | null
        if (seq !== regeoSeqRef.current) return
        if (!res.ok || data?.degraded || !data?.result) {
          setNotice('没能取到地址，可以直接手填地点名')
          return
        }
        const address =
          data.result.formattedAddress || [data.result.city, data.result.district].filter(Boolean).join('')
        if (!address) return
        regeoCacheRef.current.set(key, address)
        recordMonthlyUsage('regeo', 1)
        setPickedPoint((prev) => (isSamePoint(prev, point) && prev ? { ...prev, address } : prev))
        if (!editingRef.current && pickedViaRef.current !== 'poi') setAddressDraft(address)
      } catch (error) {
        if ((error as Error)?.name === 'AbortError') return
        if (seq === regeoSeqRef.current) setNotice('网络不可用，可以直接手填地点名')
      } finally {
        regeoInflightRef.current.delete(key)
        if (seq === regeoSeqRef.current) setRegeoLoading(false)
      }
    },
    [remoteEnabled],
  )

  /** 统一落点：拖动结束 / 点按地图 / 点景点标记都走这里 */
  const pickAtCenter = useCallback(
    (point: { lat: number; lng: number }, via: 'center' | 'marker', options?: { pan?: boolean }) => {
      if (options?.pan) mapRef.current?.panTo(point)
      setAreaItems(null)
      setPickedVia(via)
      setEditingAddress(false)
      setAddressDraft('')
      setPickedPoint((prev) => (isSamePoint(prev, point) ? prev : { lat: point.lat, lng: point.lng }))
      if (via === 'center') void resolveAddress(point)
    },
    [resolveAddress],
  )

  /** 点按地图：地图平滑把该点移到中心，中心针落点（双模式之一） */
  const handleMapClick = useCallback(
    (point: { lat: number; lng: number }) => {
      // 景点标记的点击可能同时触发 map click：300ms 内以标记为准
      if (Date.now() - markerGuardRef.current < 300) return
      pickAtCenter(point, 'center', { pan: true })
    },
    [pickAtCenter],
  )

  /** 拖动结束：中心针位置即选中点（双模式之一） */
  const handleDragEnd = useCallback(
    (point: { lat: number; lng: number }) => {
      pickAtCenter(point, 'center')
    },
    [pickAtCenter],
  )

  /**
   * 点击底图 POI 热点（P0 修复）：直接选中这个景点。
   * 高德 hotspotclick 只给 id/name/坐标，地址仍走一次逆地理补全；
   * 名称保留 POI 名，不被格式化地址覆盖。
   */
  const handlePoiClick = useCallback(
    (poi: { id: string; name: string; lat: number; lng: number }) => {
      markerGuardRef.current = Date.now()
      const name = poi.name.trim() || '地图景点'
      setPickedVia('poi')
      setEditingAddress(false)
      setAddressDraft(name)
      setPickedPoint({ lat: poi.lat, lng: poi.lng, name })
      void resolveAddress({ lat: poi.lat, lng: poi.lng })
    },
    [resolveAddress],
  )

  /** 地图上要画的地点：手动点选 > 当前对准的城市 */
  const pickedPlace = useMemo<PlaceRef | null>(() => {
    if (!pickedPoint) return null
    return {
      name: pickedPoint.name || pickedPoint.address || '地图选点',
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
    const own: PlaceRef[] = []
    if (pickedPoint) {
      // 拖动/点按落点由中心针表达，不再叠一个 marker；点景点（自绘或高德热点）时画选中点
      if ((pickedVia === 'marker' || pickedVia === 'poi') && pickedPlace) own.push(pickedPlace)
    } else if (focus) {
      own.push(focus)
    }
    const markers = own.map((place, index) => ({ id: 'picker-' + index, place, label: place.name }))
    // 选城后把该城市的著名景点一起画上（5A / 游乐园用 3D 悬浮图标）
    return pickedPoint && (pickedVia === 'marker' || pickedVia === 'poi')
      ? markers
      : [...attractionMarkers, ...markers]
  }, [pickedPoint, pickedVia, pickedPlace, focus, attractionMarkers])

  /** 地图视野：城市边界中心 > 城市中心（接口返回）> 本地城市兜底 > 全国 */
  const mapCenter = useMemo(() => {
    if (districtBounds) return boundsCenter(districtBounds)
    if (cityData?.center) return cityData.center
    if (focus) return { lat: focus.lat, lng: focus.lng }
    return CHINA_CENTER
  }, [districtBounds, cityData, focus])

  // 城市范围：真实行政区边界 > 景点包围盒 > 固定档位；选点不再改变 zoom（避免拖完突然放大）
  const mapZoom = districtBounds
    ? zoomForBounds(districtBounds)
    : cityData
      ? zoomForBounds(cityData.bounds)
      : focus
        ? 11
        : 4

  /** 城市切换/城市数据到位时，把地图平移到该城市（选点不动视野） */
  useEffect(() => {
    if (!open) return
    mapRef.current?.panTo({ lat: mapCenter.lat, lng: mapCenter.lng }, mapZoom)
  }, [open, mapCenter.lat, mapCenter.lng, mapZoom])

  /** 输入变化时清掉「这一带」结果，避免和搜索结果同时出现 */
  useEffect(() => {
    setAreaItems(null)
  }, [query])

  /** 「搜索此区域」：按当前落点/视野中心做一次周边景点搜索（占用 1 次 search 预算） */
  const searchThisArea = useCallback(async () => {
    if (!remoteEnabled) return
    const point = pickedPoint || mapRef.current?.getView()?.center || mapCenter
    const budget = consumeSession(budgetRef.current, 'search')
    if (!budget.allowed) {
      setNotice('本次检索次数已用完，可继续从本地城市里选')
      return
    }
    budgetRef.current = budget.budget
    setAreaLoading(true)
    try {
      const params = new URLSearchParams({
        lat: String(point.lat),
        lng: String(point.lng),
        types: '110000|110100|110200|110300|080501',
      })
      const res = await fetch(apiUrl('/api/map/search?' + params.toString()), { credentials: 'include' })
      const data = (await res.json().catch(() => null)) as { items?: RemotePlace[]; degraded?: boolean } | null
      if (!res.ok || data?.degraded || !Array.isArray(data?.items)) {
        setAreaItems([])
        setNotice('这一带的景点暂时取不到，可以直接用地图选点')
        return
      }
      recordMonthlyUsage('search', 1)
      setAreaItems(data.items.slice(0, 8))
      setNotice('')
    } catch {
      setAreaItems([])
      setNotice('网络不可用，可以直接用地图选点')
    } finally {
      setAreaLoading(false)
    }
  }, [remoteEnabled, pickedPoint, mapCenter])

  /** 找不到时：把输入的文字当地点名，坐标取当前落点/地图中心 */
  const pickCustom = useCallback(() => {
    const name = query.trim()
    if (!name) return
    const point = pickedPoint || mapRef.current?.getView()?.center || mapCenter
    pick({ name, lat: point.lat, lng: point.lng, coordSys: 'gcj02', source: 'manual' })
  }, [query, pickedPoint, mapCenter, pick])

  const cityCounts = cityData?.counts ?? { fiveA: 0, themePark: 0, scenic: 0 }
  /** 城市景点列表筛选：地图上图标可能被底图 POI 抢走，列表保证每个景区都能直接选 */
  const [attractionFilter, setAttractionFilter] = useState<'all' | 'five-a' | 'theme-park' | 'scenic'>('all')
  const filteredAttractions = useMemo(() => {
    const list = cityData?.attractions || []
    const order: Record<string, number> = { 'five-a': 0, 'theme-park': 1, scenic: 2 }
    return list
      .filter((item) => attractionFilter === 'all' || item.category === attractionFilter)
      .slice()
      .sort((a, b) => (order[a.category] ?? 9) - (order[b.category] ?? 9))
      .slice(0, 40)
  }, [cityData, attractionFilter])

  const pickAttraction = useCallback(
    (attraction: Attraction) => {
      pick({
        name: attraction.name,
        lat: attraction.lat,
        lng: attraction.lng,
        coordSys: 'gcj02',
        source: 'amap',
        city: cityName || undefined,
      })
    },
    [pick, cityName],
  )

  /**
   * 已选位置的展示名：优先反地理地址/景点名 → 城市名 → 「所选位置」。
   * 之前一律显示「地图选点」，用户回填到目的地后完全看不出选了哪里。
   */
  const pickedDisplayName = pickedPoint
    ? (editingAddress ? addressDraft : pickedPoint.name || pickedPoint.address || addressDraft).trim() ||
      (cityName ? cityName + ' 附近' : '所选位置')
    : ''

  const confirmPicked = useCallback(() => {
    if (!pickedPoint) return
    const name =
      addressDraft.trim() ||
      pickedPoint.name?.trim() ||
      pickedPoint.address?.trim() ||
      (cityName ? cityName + ' 附近' : '所选位置')
    pick({
      name,
      address: pickedPoint.address,
      lat: pickedPoint.lat,
      lng: pickedPoint.lng,
      coordSys: 'gcj02',
      source: 'manual',
    })
  }, [pickedPoint, addressDraft, cityName, pick])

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
              ref={mapRef}
              center={mapCenter}
              zoom={mapZoom}
              markers={mapMarkers}
              poiLayer
              controls="full"
              onMarkerClick={(id) => {
                // 点景点图标 = 选中这个景点（填入已选位置，点「用这个位置」即回填目的地）
                const marker = attractionMarkers.find((item) => item.id === id)
                if (!marker) return
                markerGuardRef.current = Date.now()
                setPickedVia('marker')
                setEditingAddress(false)
                setAddressDraft(marker.label || marker.place.name)
                setPickedPoint({
                  lat: marker.place.lat,
                  lng: marker.place.lng,
                  address: marker.label || marker.place.name,
                })
              }}
              dark={displayMode.dark}
              liteMode={displayMode.liteMode}
              onMapClick={handleMapClick}
              onDragEnd={handleDragEnd}
              hotspot
              onPoiClick={handlePoiClick}
              ariaLabel="地图选点：拖动或点按地图选择地点"
              className="h-full w-full"
            />
          ) : (
            <TripOfflineMap places={pickedPlace ? [pickedPlace] : focus ? [focus] : []} focus={Boolean(focus || pickedPlace)} />
          )}
          {/* 顶部渐隐：让搜索卡/快捷城市在浅色底图上始终可读，也压掉底图在头部的文字噪声 */}
          <div
            className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[210px] bg-[linear-gradient(to_bottom,var(--m-bg)_0%,var(--m-bg)_45%,transparent_100%)]"
            aria-hidden="true"
          />
          {capabilities.enabled && (!pickedPoint || pickedVia === 'center') && (
            <div
              className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-full"
              data-testid="picker-center-pin"
              aria-hidden="true"
            >
              <svg width="30" height="40" viewBox="0 0 30 40">
                <path
                  d="M15 38.5C15 38.5 26.5 24.8 26.5 15A11.5 11.5 0 1 0 3.5 15C3.5 24.8 15 38.5 15 38.5Z"
                  fill="var(--m-accent-strong)"
                  stroke="var(--m-surface-solid)"
                  strokeWidth="2"
                />
                <circle cx="15" cy="15" r="4.5" fill="var(--m-surface-solid)" />
              </svg>
            </div>
          )}
          <span className="pointer-events-none absolute left-3 top-[calc(env(safe-area-inset-top)+108px)] rounded-full bg-[var(--m-surface-solid)]/92 px-2.5 py-1 text-[11px] font-medium text-[var(--m-muted)] shadow-[var(--m-shadow-sm)]">
            {capabilities.enabled
              ? cityName
                ? cityName + ' · 拖动或点按选点'
                : '拖动或点按地图选点'
              : '离线示意图 · 仅城市定位'}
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
              ref={searchInputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                if (remote.length > 0) {
                  pickRemote(remote[0])
                  return
                }
                if (local.length > 0) pick(local[0])
              }}
              placeholder="搜索城市、景点或地址"
              enterKeyHint="search"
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
      <div className="absolute inset-x-0 bottom-0 z-20 max-h-[62%] overflow-y-auto rounded-t-[20px] bg-[var(--m-surface-solid)]/97 px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3 shadow-[var(--m-shadow-lg)] backdrop-blur">
        <div className="mb-2 flex justify-center">
          <span className="h-1 w-10 rounded-full bg-[var(--m-line)]" aria-hidden="true" />
        </div>

        {query.trim().length === 0 && recents.length > 0 && (
          <section data-testid="recent-places" className="mb-2">
            <p className="mb-1 flex items-center gap-1 text-[13px] font-semibold text-[var(--m-muted)]">
              <Icon icon={Clock} size="sm" />
              最近使用
            </p>
            <div className="flex gap-1.5 overflow-x-auto">
              {recents.map((place) => (
                <button
                  key={place.name + place.lat + place.lng}
                  type="button"
                  onClick={() => pick(place)}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-[var(--m-line)] bg-[var(--m-surface-solid)] px-2.5 text-[13px] text-[var(--m-text)]"
                >
                  <Icon icon={MapPin} size="sm" className="text-[var(--m-faint)]" />
                  <span className="max-w-[120px] truncate">{place.name}</span>
                </button>
              ))}
            </div>
          </section>
        )}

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

        {cityData && cityData.attractions.length > 0 && (
          <section data-testid="picker-city-attractions" className="mt-2">
            <div className="flex items-center gap-2">
              <p className="flex min-w-0 flex-1 items-center gap-1 text-[13px] font-semibold text-[var(--m-muted)]">
                <Icon icon={Mountain} size="sm" />
                选择景区
              </p>
              <div className="flex flex-none gap-1 overflow-x-auto" role="tablist" aria-label="景区类型筛选">
                {([
                  ['all', '全部'],
                  ['five-a', '5A'],
                  ['theme-park', '乐园'],
                  ['scenic', '景点'],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={attractionFilter === key}
                    onClick={() => setAttractionFilter(key)}
                    className={
                      'h-7 flex-none rounded-full px-2.5 text-[11px] font-medium ' +
                      (attractionFilter === key
                        ? 'bg-[var(--m-accent-strong)] text-[var(--m-on-accent)]'
                        : 'bg-[var(--m-surface-2)] text-[var(--m-muted)]')
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <ul className="mt-1 max-h-[168px] divide-y divide-[var(--m-line)] overflow-y-auto">
              {filteredAttractions.map((attraction) => (
                <li key={'attraction-' + attraction.id}>
                  <button
                    type="button"
                    onClick={() => pickAttraction(attraction)}
                    className="flex min-h-11 w-full items-center gap-2 px-1 py-2 text-left"
                  >
                    <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[var(--m-accent-soft)] text-[var(--m-accent-strong)]">
                      <Icon icon={attraction.category === 'five-a' ? Landmark : attraction.category === 'theme-park' ? Sparkles : Mountain} size="sm" />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[14px] text-[var(--m-text)]">{attraction.name}</span>
                    <span className="flex-none text-[11px] text-[var(--m-faint)]">
                      {attraction.category === 'five-a' ? '5A' : attraction.category === 'theme-park' ? '乐园' : '景点'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {pickedPoint && (
          <div className="flex items-center gap-2 rounded-[12px] bg-[var(--m-surface-2)] px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-[var(--m-text)]">已选位置</p>
              {editingAddress ? (
                <input
                  value={addressDraft}
                  onChange={(event) => setAddressDraft(event.target.value)}
                  onBlur={() => setEditingAddress(false)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      setEditingAddress(false)
                    }
                  }}
                  autoFocus
                  aria-label="地点名称"
                  placeholder={cityName ? cityName + ' 附近' : '给这个位置起个名字'}
                  className="mt-0.5 h-8 w-full rounded-[8px] border border-[var(--m-line)] bg-[var(--m-surface-solid)] px-2 text-[13px] text-[var(--m-text)] outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setAddressDraft(pickedDisplayName)
                    setEditingAddress(true)
                  }}
                  className="flex w-full flex-col gap-0.5 text-left"
                  aria-label="编辑地点名称"
                >
                  <span className="flex min-w-0 items-center gap-1">
                    <span className="truncate text-[13px] font-medium text-[var(--m-text)]">{pickedDisplayName}</span>
                    <Icon icon={Pencil} size="sm" className="shrink-0 text-[var(--m-faint)]" />
                  </span>
                  {(regeoLoading || (pickedPoint.name && pickedPoint.address && pickedPoint.address !== pickedPoint.name)) && (
                    <span className="w-full truncate text-[11px] leading-[15px] text-[var(--m-muted)]">
                      {regeoLoading ? '正在获取地址…' : pickedPoint.address}
                    </span>
                  )}
                </button>
              )}
            </div>
            <div className="flex flex-none items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setPickedPoint(null)
                  setPickedVia(null)
                  setEditingAddress(false)
                  setAddressDraft('')
                }}
                className="inline-flex h-9 items-center rounded-full border border-[var(--m-line)] px-3 text-[12px] text-[var(--m-muted)]"
              >
                重选
              </button>
              <button
                type="button"
                onClick={confirmPicked}
                className="inline-flex h-9 items-center rounded-full bg-[var(--m-accent-strong)] px-4 text-[13px] font-semibold text-[var(--m-on-accent)]"
              >
                用这个位置
              </button>
            </div>
          </div>
        )}

        {notice && <p role="status" className="text-[13px] leading-[18px] text-[var(--m-muted)]">{notice}</p>}

        {query.trim().length === 0 && !pickedPoint && (
          <p className="mb-1 text-[12px] leading-[17px] text-[var(--m-faint)]">
            拖动地图或点按地图选点；也可以直接搜城市、景点或地址。
          </p>
        )}

        {pickedPoint && remoteEnabled && query.trim().length === 0 && (
          <div className="mt-1 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void searchThisArea()}
              disabled={areaLoading}
              data-testid="search-area"
              className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--m-line)] bg-[var(--m-surface-solid)] px-3 text-[13px] font-medium text-[var(--m-accent-strong)] disabled:opacity-60"
            >
              <Icon icon={Search} size="sm" />
              {areaLoading ? '正在找…' : '搜索此区域'}
            </button>
            <span className="text-[11px] text-[var(--m-faint)]">按当前落点找附近景点</span>
          </div>
        )}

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
                  <ResultRow item={item} query={query} onPick={pickRemote} />
                </li>
              ))}
            </ul>
            <p className="mt-1 text-[11px] text-[var(--m-faint)]">推荐结果不保存，关闭后不再保留</p>
          </section>
        )}

        {areaItems && areaItems.length > 0 && (
          <section data-testid="area-places">
            <p className="mb-1 flex items-center gap-1 text-[13px] font-semibold text-[var(--m-muted)]">
              <Icon icon={Sparkles} size="sm" />
              这一带 · 景点
            </p>
            <ul className="divide-y divide-[var(--m-line)]">
              {areaItems.map((item) => (
                <li key={'area-' + item.id}>
                  <ResultRow item={item} query="" onPick={pickRemote} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {areaItems && areaItems.length === 0 && !areaLoading && (
          <p className="text-[13px] leading-[18px] text-[var(--m-muted)]">
            这一带没找到景点，可以直接用地图选点或手输名字。
          </p>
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
                  <ResultRow item={item} query={query} onPick={pickRemote} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {query.trim().length >= MIN_QUERY && local.length === 0 && remote.length === 0 && !loading && (
          <div className="mt-1">
            <p className="text-[13px] leading-[18px] text-[var(--m-muted)]">
              没有匹配结果。
              {remoteEnabled ? '可以换个说法，或直接用你输入的名字。' : '在线检索暂不可用，可以直接用你输入的名字。'}
            </p>
            <button
              type="button"
              onClick={pickCustom}
              className="mt-1.5 inline-flex h-9 max-w-full items-center rounded-full bg-[var(--m-accent-soft)] px-3 text-[13px] font-semibold text-[var(--m-accent-strong)]"
            >
              <span className="truncate">用「{query.trim()}」作为地点</span>
            </button>
          </div>
        )}
      </div>
    </div>
  )
}