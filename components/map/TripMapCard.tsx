'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { MapPin } from '@/lib/mobile/icon-system'
import { Icon } from '@/components/mobile/Icon'
import { resolvePlaceFromLocationText } from '@/lib/map/city-coords'
import { useMapCapabilities } from '@/lib/map/use-map-capabilities'
import type { MapMarker, PlaceRef } from '@/lib/map/types'
import AmapView from './AmapView'
import TripOfflineMap from './TripOfflineMap'

/** 地图卡高度：固定值避免懒加载时 CLS（与方案 §6 一致：可见才初始化） */
const MAP_HEIGHT_CLASS = 'h-[220px] md:h-[260px]'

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
 * 旅行地图卡（P1 MVP）
 * ============================================================================
 *  · 有 key 且服务端开关打开 → 懒加载高德地图 + 城市/行程地点标记；
 *  · 无 key / 开关关闭 / 加载失败 → **降级卡**（地点文字 + 原因），绝不白屏；
 *  · 地图 canvas 读屏不可用 → 卡片始终带文字等价物（sr-only 列表 + 可见地点名）；
 *  · 不遮挡高德 Logo/审图号（地图容器不叠任何自定义遮罩）。
 */
export default function TripMapCard({
  location,
  title,
  places,
  className = '',
}: {
  /** 旅行地点文本（城市/景点名），用于本地城市表定位 */
  location?: string | null
  /** 卡片标题（默认「旅行地图」） */
  title?: string
  /** 明确的坐标点（P1.5 回填后可从 Travel.locationLat/Lng 传进来）；为空则用城市中心点 */
  places?: PlaceRef[]
  className?: string
}) {
  const { capabilities, loading } = useMapCapabilities()
  const { dark, liteMode } = useMapDisplayMode()
  const online = useOnlineStatus()
  const [visible, setVisible] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  /** 地图 complete 之后才算 ready：在此之前不显示「实时地图」徽标（避免白屏却说实时） */
  const [mapReady, setMapReady] = useState(false)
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
  const reason = failed || (!capabilities.keyConfigured ? capabilities.degradeReason || '尚未配置高德地图 Key' : capabilities.degradeReason)
  const summary = markerPlaces.map((p) => p.name).join('、')

  return (
    <section className={'m2-card overflow-hidden ' + className} aria-label={title || '旅行地图'}>
      <div className="flex items-center gap-2 px-4 pt-3 pb-2">
        <Icon icon={MapPin} size="sm" className="text-[var(--m-accent-strong)]" />
        <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[var(--m-text)]">
          {title || '旅行地图'}
        </h2>
        <span className="shrink-0 rounded-full bg-[var(--m-tone-accent-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--m-accent-strong)]">
          {showMap ? (mapReady ? '实时地图' : '地图加载中') : '地点信息'}
        </span>
      </div>

      <div ref={hostRef} className={'relative w-full ' + MAP_HEIGHT_CLASS}>
        {showMap ? (
          <>
            {!loading && null}
            <AmapView
              center={{ lat: markerPlaces[0].lat, lng: markerPlaces[0].lng }}
              zoom={11}
              markers={markers}
              dark={dark}
              liteMode={liteMode}
              onReady={() => setMapReady(true)}
              onFailed={(message) => setFailed(message)}
              ariaLabel={(title || '旅行地图') + '：' + summary}
              className="h-full w-full"
            />
            {/* 读屏等价物：地图 canvas 无法被读屏理解 */}
            <ul className="sr-only">
              {markerPlaces.map((place) => (
                <li key={place.name + place.lat + place.lng}>
                  {place.name}
                  {place.address ? '（' + place.address + '）' : ''}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <TripOfflineMap places={markerPlaces} />
            {(visible || loading) && (
              <p className="absolute inset-x-0 bottom-2 px-3 text-center text-[11px] leading-[16px] text-[var(--m-muted)]">
                {reason || '地图暂不可用，先看离线示意图'}
              </p>
            )}
          </>
        )}
      </div>

      {/* 可见文字摘要：地图不是唯一信息源（读屏另有完整 sr-only 列表） */}
      {showMap && (
        <p className="truncate px-4 pb-3 pt-2 text-[13px] leading-[18px] text-[var(--m-muted)]">{summary}</p>
      )}
    </section>
  )
}