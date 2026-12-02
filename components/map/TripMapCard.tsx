'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { MapPin } from '@/lib/mobile/icon-system'
import { Icon } from '@/components/mobile/Icon'
import { resolvePlaceFromLocationText } from '@/lib/map/city-coords'
import { useMapCapabilities } from '@/lib/map/use-map-capabilities'
import type { MapMarker, PlaceRef } from '@/lib/map/types'
import AmapView from './AmapView'
import TripOfflineMap from './TripOfflineMap'

/**
 * 地图媒体区高度：两态一致（实时 / 离线），避免加载完成时卡片高度跳变造成「断层」。
 * 移动端 180px（总览一屏能看到地图 + 下一块），桌面 220px。
 */
const MAP_HEIGHT_CLASS = 'h-[180px] md:h-[220px]'

/** 在线状态（离线时直接用自有示意图，不再等 SDK 加载失败） */
function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(true)
  useEffect(() => {
    if (typeof navigator === 'undefined') return
    const sync = () => setOnline(navigator.onLine !== false)
    sync()
    window.addEventListener('online', sync)
    window.addEventListener('offline', sync)
    return () => {
      window.removeEventListener('online', sync)
      window.removeEventListener('offline', sync)
    }
  }, [])
  return online
}

/** 读当前主题与低端机标记（html.dark / html.low-end），跟随 class 变化 */
function useMapDisplayMode(): { dark: boolean; liteMode: boolean } {
  const [mode, setMode] = useState({ dark: false, liteMode: false })

  useEffect(() => {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    const read = () =>
      setMode({
        dark: root.classList.contains('dark'),
        liteMode: root.classList.contains('low-end'),
      })
    read()
    const observer = new MutationObserver(read)
    observer.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])

  return mode
}

/**
 * 旅行地图卡（P1，2026-12-03 UI 巡检改版）
 * ============================================================================
 * 结构（两态同构，卡片高度稳定）：
 *   header  —— 图标 + 「足迹地图」+ 状态徽标（地图加载中 / 实时地图 / 地点信息）
 *   media   —— 圆角内嵌媒体区（180/220px）：实时地图 或 离线示意图
 *   footer  —— 地点摘要（可见）+ 状态说明（降级时），读屏另有完整列表
 *
 * 设计约束：
 *  · 不自造遮罩盖住高德 Logo/审图号；
 *  · 未 ready 不显示「实时地图」；
 *  · 无 key / 关闭 / 失败 / 离线 → 离线示意图 + 一行状态说明，绝不白屏；
 *  · 标题默认「足迹地图」，不重复页面标题（原先传「<旅行名> · 地图」与相邻卡片标题字体量级不一致）。
 */
export default function TripMapCard({
  location,
  title = '足迹地图',
  places,
  className = '',
}: {
  /** 旅行地点文本（城市/景点名），用于本地城市表定位 */
  location?: string | null
  /** 卡片标题（默认「足迹地图」） */
  title?: string
  /** 明确的坐标点（回填后的 Travel.locationLat/Lng）；为空则用城市中心点 */
  places?: PlaceRef[]
  className?: string
}) {
  const { capabilities, loading } = useMapCapabilities()
  const { dark, liteMode } = useMapDisplayMode()
  const online = useOnlineStatus()
  const [visible, setVisible] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const [mapReady, setMapReady] = useState(false)
  /** 能力开关是客户端拉取后才确定的：状态文案必须等挂载后再渲染，否则 SSR/CSR 文案不一致（hydration 报错） */
  const [hydrated, setHydrated] = useState(false)
  const hostRef = useRef<HTMLDivElement | null>(null)

  /** 地点集合：优先显式坐标，否则用本地城市表（0 配额，离线可用） */
  const markerPlaces = useMemo<PlaceRef[]>(() => {
    if (places && places.length > 0) return places
    if (!location) return []
    const place = resolvePlaceFromLocationText(location)
    return place ? [place] : []
  }, [places, location])

  const markers = useMemo<MapMarker[]>(
    () => markerPlaces.map((place, i) => ({ id: 'place-' + i, place, label: place.name })),
    [markerPlaces],
  )

  useEffect(() => {
    setHydrated(true)
  }, [])

  /** 首屏不加载 SDK：滚到附近才挂载（IntersectionObserver，一次即断开） */
  useEffect(() => {
    const host = hostRef.current
    if (!host || visible) return
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: '200px 0px' },
    )
    observer.observe(host)
    return () => observer.disconnect()
  }, [visible])

  // 没有可定位的地点：不占位（避免空卡片）
  if (markerPlaces.length === 0) return null

  // 离线（P3）：直接用自有示意图，不发 SDK 请求也不烧配额；联网后自动回到实时地图
  const showMap = capabilities.enabled && visible && !failed && online
  /** 原始原因只进 title / 日志，界面一律用用户语言（不把「Key」「kill switch」这类术语暴露给用户） */
  const rawReason = failed || (!capabilities.keyConfigured ? capabilities.degradeReason || '尚未配置高德地图 Key' : capabilities.degradeReason)
  const offlineHint = !online
    ? '离线模式 · 显示离线示意图'
    : failed
      ? '地图加载失败 · 显示离线示意图'
      : !capabilities.keyConfigured
        ? '地图未开启 · 显示离线示意图'
        : '地图暂不可用 · 显示离线示意图'
  const summary = markerPlaces.map((p) => p.name).join('、')
  const badge = showMap ? (mapReady ? '实时地图' : '地图加载中') : online ? '地点信息' : '离线示意图'

  return (
    <section className={'m2-card overflow-hidden ' + className} aria-label={title}>
      <div className="flex items-center gap-2 px-4 pt-3 pb-2.5">
        <Icon icon={MapPin} size="sm" className="text-[var(--m-accent-strong)]" />
        <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[var(--m-text)]">{title}</h2>
        <span
          className={
            'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ' +
            (showMap && mapReady
              ? 'bg-[var(--m-tone-accent-bg)] text-[var(--m-accent-strong)]'
              : 'bg-[var(--m-surface-2)] text-[var(--m-muted)]')
          }
        >
          {badge}
        </span>
      </div>

      <div ref={hostRef} className={'relative mx-3 overflow-hidden rounded-[14px] border border-[var(--m-line)] ' + MAP_HEIGHT_CLASS}>
        {showMap ? (
          <AmapView
            center={{ lat: markerPlaces[0].lat, lng: markerPlaces[0].lng }}
            zoom={11}
            markers={markers}
            dark={dark}
            liteMode={liteMode}
            onReady={() => setMapReady(true)}
            onFailed={(message) => setFailed(message)}
            ariaLabel={title + '：' + summary}
            className="h-full w-full"
          />
        ) : (
          <TripOfflineMap places={markerPlaces} />
        )}
      </div>

      <div className="flex items-center gap-2 px-4 py-2.5">
        <p className="min-w-0 flex-1 truncate text-[13px] leading-[18px] text-[var(--m-text)]">{summary}</p>
        {!showMap && hydrated && (visible || loading) && (
          <p className="shrink-0 text-[11px] leading-[16px] text-[var(--m-faint)]" title={rawReason || undefined}>
            {offlineHint}
          </p>
        )}
      </div>
    </section>
  )
}