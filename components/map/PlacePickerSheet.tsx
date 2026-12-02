'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MapPin, Search, Sparkles } from '@/lib/mobile/icon-system'
import { Icon } from '@/components/mobile/Icon'
import { BottomSheet } from '@/components/mobile/BottomSheet'
import { getAllCities } from '@/data/cities'
import { apiUrl } from '@/lib/api-base'
import { consumeSession, createSessionBudget, shouldDegrade, readMonthlyUsage, recordMonthlyUsage, DEFAULT_MONTHLY_LIMITS } from '@/lib/map/quota-guard'
import { useMapCapabilities } from '@/lib/map/use-map-capabilities'
import type { PlaceRef } from '@/lib/map/types'

/** 远端检索最少字数（高德关键字搜索 <2 字意义不大，也浪费配额） */
const MIN_QUERY = 2
/** 输入防抖：400ms（方案 v2 §4.2） */
const DEBOUNCE_MS = 400
/** 本地城市表最多展示条数 */
const LOCAL_LIMIT = 8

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
  const { capabilities } = useMapCapabilities()
  const [query, setQuery] = useState(initialQuery)
  const [remote, setRemote] = useState<RemotePlace[]>([])
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState('')
  const budgetRef = useRef(createSessionBudget())
  const requestSeqRef = useRef(0)
  const [monthlySearch, setMonthlySearch] = useState(0)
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
    budgetRef.current = createSessionBudget()
  }, [open, initialQuery])

  const local = useMemo(() => localPlaces(query), [query])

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

  return (
    <BottomSheet open={open} onClose={onClose} title={title} scrim="strong">
      <div className="space-y-3 pb-[calc(env(safe-area-inset-bottom)+12px)]">
        <label className="relative block">
          <span className="sr-only">搜索地点</span>
          <Icon icon={Search} size="sm" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--m-muted)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="输入城市或景点名（至少 2 个字）"
            autoFocus
            className="h-11 w-full rounded-[12px] border border-[var(--m-line)] bg-[var(--m-surface-solid)] pl-10 pr-3 text-[16px] text-[var(--m-text)] outline-none placeholder:text-[var(--m-muted)] focus-visible:border-[var(--m-accent)]"
          />
        </label>

        {notice && <p role="status" className="text-[13px] leading-[18px] text-[var(--m-muted)]">{notice}</p>}

        {query.trim().length === 0 && quickCities.length > 0 && (
          <section data-testid="quick-cities">
            <p className="mb-1.5 text-[13px] font-semibold text-[var(--m-muted)]">常用目的地</p>
            {/* 单行横向滚动：竖排换行会在矮屏/键盘弹出时被裁掉半行（UI 巡检发现） */}
            <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1">
              {quickCities.map((city) => (
                <button
                  key={'quick-' + city.id}
                  type="button"
                  onClick={() => setQuery(city.name)}
                  className="inline-flex h-8 shrink-0 items-center rounded-full border border-[var(--m-line)] px-3 text-[13px] font-medium text-[var(--m-text)]"
                >
                  {city.name}
                </button>
              ))}
            </div>
          </section>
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
    </BottomSheet>
  )
}