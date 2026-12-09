'use client'

import { useMemo, useState } from 'react'
import AmapView from './AmapView'
import TripOfflineMap from './TripOfflineMap'
import { useMapCapabilities } from '@/lib/map/use-map-capabilities'
import { useMapDisplayMode } from '@/lib/map/use-map-display-mode'
import { useOnlineStatus } from '@/lib/map/use-online-status'
import { armMapRuntime, useMapRuntimeArmed } from '@/lib/map/use-map-runtime'
import { useCityHighlights } from '@/lib/map/use-city-highlights'
import { useCityDistrictBounds } from '@/lib/map/use-city-district-bounds'
import { boundsCenter } from '@/lib/map/city-district'
import { resolvePlaceFromLocationText } from '@/lib/map/city-coords'
import { clusterAttractions, zoomForBounds, type Attraction } from '@/lib/map/city-highlights'
import { AMAP_OFFICIAL_ICON } from '@/lib/map/route-style'
import type { MapMarker, PlaceRef } from '@/lib/map/types'

/**
 * 城市景点地图（选城后自动切到该城市 + 著名景点 3D 图标）
 * ============================================================================
 *  · 城市：优先用接口返回的中心点（Web 服务 district），拿不到用本地城市表；
 *  · 图标：5A 金色 3D 徽章、游乐园过山车圆徽章、其他景点小圆点（`city-highlights` 分类）；
 *  · 降级：无 JS Key / 离线 → 离线示意图只落城市点，景点以「图例 + 名称」表达（仍可读）；
 *  · 图例：5A ×N / 游乐园 ×N / 景点 ×N，避免地图只看到图标不知道数量。
 */
export default function CityHighlightsMap({
  city,
  fallbackPlace,
  heightClass = 'h-[170px]',
  className = '',
  onMapClick,
  onSelectPlace,
  ariaLabel = '城市景点地图',
  showLegend = true,
}: {
  city: string | null | undefined
  /** 接口不可用时的兜底城市点（本地城市表解析结果） */
  fallbackPlace?: PlaceRef | null
  heightClass?: string
  className?: string
  onMapClick?: (point: { lat: number; lng: number }) => void
  /** 信息卡上的「设为目的地」：把选中景点回填给调用方（旅行/计划的目的地） */
  onSelectPlace?: (place: PlaceRef) => void
  ariaLabel?: string
  showLegend?: boolean
}) {
  const { capabilities } = useMapCapabilities()
  const { dark, liteMode } = useMapDisplayMode()
  const online = useOnlineStatus()
  /** 按需加载：未启用前显示离线示意图，用户点「加载实时地图」才注入 SDK */
  const armed = useMapRuntimeArmed()
  const { data, loading, degraded } = useCityHighlights(city)

  const center = useMemo<PlaceRef | null>(() => {
    const name = (city || '').trim()
    if (!name && !fallbackPlace) return null
    if (data?.center) {
      return { name: data.city || name, lat: data.center.lat, lng: data.center.lng, coordSys: 'gcj02', source: 'city' }
    }
    if (fallbackPlace) return fallbackPlace
    return name ? resolvePlaceFromLocationText(name) : null
  }, [city, data, fallbackPlace])

  const markers = useMemo<MapMarker[]>(() => {
    const list: MapMarker[] = []
    // 同一分类的近邻景点合成一个「带数字的 3D 徽章」（北京 3 个 5A → 一枚 5A·3）
    const clusters = clusterAttractions(data?.attractions || [], 0.04, ['five-a'])
    for (const cluster of clusters) {
      // scenic 不画：打开原生 POI 图层后，高德官方会按类型画景点/地铁/商街图标（官方设计）
      if (cluster.category === 'scenic') continue
      const label = cluster.count > 1 ? cluster.names[0] + ' 等 ' + cluster.count + ' 处' : cluster.names[0]
      list.push({
        id: 'attr-' + cluster.category + '-' + cluster.lat.toFixed(4) + ',' + cluster.lng.toFixed(4),
        place: {
          name: label,
          lat: cluster.lat,
          lng: cluster.lng,
          coordSys: 'gcj02',
          source: 'amap',
        },
        kind: cluster.category,
        count: cluster.count,
        label,
      })
    }
    return list
  }, [data])

  const counts = data?.counts ?? { fiveA: 0, themePark: 0, scenic: 0 }
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = useMemo(() => markers.find((marker) => marker.id === selectedId) ?? null, [markers, selectedId])

  const highlighted = useMemo<Attraction[]>(() => {
    const list = data?.attractions || []
    return [...list.filter((item) => item.category === 'five-a'), ...list.filter((item) => item.category === 'theme-park')].slice(0, 6)
  }, [data])

  const live = capabilities.enabled && armed && online && Boolean(center)
  /** 真实行政区边界（DistrictSearch）：拿到就用它适配范围，拿不到退回景点包围盒/固定档位 */
  const districtBounds = useCityDistrictBounds(city, live)
  const mapBounds = districtBounds ?? data?.bounds ?? null
  const mapCenter = districtBounds ? boundsCenter(districtBounds) : center ? { lat: center.lat, lng: center.lng } : null
  const mapZoom = mapBounds ? zoomForBounds(mapBounds) : 11

  return (
    <div className={className}>
      <div className={'relative overflow-hidden rounded-[14px] border border-[var(--m-line)] ' + heightClass} data-testid="city-highlights-map">
        {live && center ? (
          <AmapView
            center={mapCenter ?? { lat: center.lat, lng: center.lng }}
            zoom={mapZoom}
            markers={markers}
            dark={dark}
            liteMode={liteMode}
            onMapClick={(point) => {
              setSelectedId(null)
              onMapClick?.(point)
            }}
            onMarkerClick={setSelectedId}
            poiLayer
            ariaLabel={ariaLabel + (city ? '：' + city : '')}
            className="h-full w-full"
          />
        ) : (
          <>
            <TripOfflineMap places={center ? [center] : []} focus />
            {markers.length > 0 && <OfflineAttractionRing markers={markers} />}
            {capabilities.enabled && online && !armed && center && (
              <button
                type="button"
                onClick={() => armMapRuntime()}
                className="absolute inset-x-0 bottom-2 mx-auto w-fit rounded-full bg-[var(--m-surface-solid)]/95 px-3 py-1.5 text-[12px] font-semibold text-[var(--m-accent-strong)] shadow-[var(--m-shadow-sm)]"
              >
                加载实时地图
              </button>
            )}
          </>
        )}

        <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-[var(--m-surface-solid)]/90 px-2 py-0.5 text-[11px] font-medium text-[var(--m-muted)]">
          {live ? (data?.city || city || '城市') + ' · 景点' : (data?.city || city || '城市') + ' · 离线示意图'}
        </span>

        {/* 点击景点图标 → 信息卡（合并徽章时列出具体是哪几处） */}
        {selected && (
          <div
            className="absolute inset-x-2 bottom-2 flex items-start gap-2 rounded-[12px] bg-[var(--m-surface-solid)]/96 px-2.5 py-2 shadow-[0_6px_18px_rgba(0,0,0,0.16)]"
            data-testid="city-highlight-info"
          >
            {selected.kind === 'five-a' ? <FiveABadge /> : <CoasterBadge />}
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-[var(--m-text)]">{selected.label || selected.place.name}</p>
              <p className="truncate text-[11px] text-[var(--m-muted)]">
                {selected.kind === 'five-a' ? '5A 级景点' : selected.kind === 'theme-park' ? '游乐园' : '景点'}
                {(selected.count ?? 1) > 1 ? ' · 共 ' + selected.count + ' 处' : ''}
              </p>
            </div>
            {onSelectPlace && (
              <button
                type="button"
                onClick={() => {
                  onSelectPlace(selected.place)
                  setSelectedId(null)
                }}
                className="inline-flex h-7 flex-none items-center rounded-full bg-[var(--m-accent-strong)] px-2.5 text-[11px] font-semibold text-[var(--m-on-accent)]"
              >
                设为目的地
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              aria-label="关闭景点信息"
              className="flex h-7 w-7 flex-none items-center justify-center rounded-full text-[var(--m-muted)]"
            >
              ×
            </button>
          </div>
        )}
      </div>

      {showLegend && (counts.fiveA > 0 || counts.themePark > 0 || counts.scenic > 0 || loading) && (
        <div className="mt-2 flex gap-1.5 overflow-x-auto" data-testid="city-highlights-legend">
          {loading && <span className="text-[11px] text-[var(--m-faint)]">正在找这座城市的景点…</span>}
          {counts.fiveA > 0 && (
            <span className="inline-flex flex-none items-center gap-1 rounded-full bg-[var(--m-surface-2)] px-2.5 py-1 text-[11px] text-[var(--m-muted)]">
              <FiveABadge />
              5A ×{counts.fiveA}
            </span>
          )}
          {counts.themePark > 0 && (
            <span className="inline-flex flex-none items-center gap-1 rounded-full bg-[var(--m-surface-2)] px-2.5 py-1 text-[11px] text-[var(--m-muted)]">
              <CoasterBadge />
              游乐园 ×{counts.themePark}
            </span>
          )}
          {counts.scenic > 0 && (
            <span className="inline-flex flex-none items-center gap-1 rounded-full bg-[var(--m-surface-2)] px-2.5 py-1 text-[11px] text-[var(--m-muted)]">
              <span className="inline-block h-2 w-2 rounded-full bg-[var(--m-accent-strong)]" aria-hidden="true" />
              景点 ×{counts.scenic}
            </span>
          )}
        </div>
      )}

      {highlighted.length > 0 && (
        <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label="热门景点">
          {highlighted.map((attraction) => (
            <li
              key={attraction.id}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--m-line)] bg-[var(--m-surface-solid)] px-2 py-0.5 text-[11px] text-[var(--m-text)]"
            >
              {attraction.category === 'five-a' ? <FiveABadge /> : <CoasterBadge />}
              <span className="max-w-[120px] truncate">{attraction.name}</span>
            </li>
          ))}
        </ul>
      )}

      {degraded && (
        <p className="mt-1.5 text-[11px] leading-[16px] text-[var(--m-faint)]">
          暂时拿不到这座城市的景点数据，先按城市范围显示。
        </p>
      )}
    </div>
  )
}

/**
 * 离线示意图上的景点「环形悬浮」层
 * ---------------------------------------------------------------------------
 * 离线图是城市级示意（没有真实街道底图），景点图标按环形等距摆在城市点周围，
 * 保持「地图上有 3D 图标」的观感；数量与分类仍以图例为准，不假装是真实位置。
 */
function OfflineAttractionRing({ markers }: { markers: MapMarker[] }) {
  const shown = markers.slice(0, 8)
  return (
    <div className="pointer-events-none absolute inset-0" data-testid="offline-attraction-ring">
      {shown.map((marker, index) => {
        const angle = (-Math.PI / 2) + (index / Math.max(1, shown.length)) * Math.PI * 2
        const radius = 26
        const left = 50 + Math.cos(angle) * radius
        const top = 50 + Math.sin(angle) * radius * 0.62
        const count = marker.count ?? 1
        return (
          <span
            key={marker.id}
            className="absolute -translate-x-1/2 -translate-y-1/2"
            style={{ left: left + '%', top: top + '%' }}
          >
            {marker.kind === 'five-a' ? <FiveABadge count={count} /> : marker.kind === 'theme-park' ? <CoasterBadge count={count} /> : null}
          </span>
        )
      })}
    </div>
  )
}

/** 5A 金色 3D 徽章（图例/景点 chip 用的小尺寸版本） */
function FiveABadge({ count = 0 }: { count?: number }) {
  // 官方红色 POI pin（高德 demo center 素材），数字/5A 用白字压在 pin 头
  return (
    <span className="relative inline-block flex-none" style={{ width: 18, height: 24 }} data-testid="five-a-badge">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={AMAP_OFFICIAL_ICON.redPin} alt="" width={18} height={24} className="block" loading="lazy" />
      <span className="absolute inset-x-0 top-1 text-center font-extrabold leading-none text-[var(--m-on-accent)]"
        style={{ fontSize: 8 }}>
        {count > 1 ? count : '5A'}
      </span>
    </span>
  )
}

/** 游乐园过山车 3D 圆徽章（小尺寸） */
function CoasterBadge({ count = 0 }: { count?: number }) {
  // 官方蓝色 POI pin（游乐园/休闲娱乐类），合并时角标显示数量
  return (
    <span className="relative inline-block flex-none" style={{ width: 14, height: 22 }} data-testid="theme-park-badge">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={AMAP_OFFICIAL_ICON.bluePin} alt="" width={14} height={22} className="block" loading="lazy" />
      {count > 1 && (
        <span className="absolute -right-1.5 -top-1 inline-flex h-3 min-w-3 items-center justify-center rounded-full bg-[var(--m-accent-strong)] px-0.5 font-extrabold text-[var(--m-on-accent)]"
          style={{ fontSize: 8 }}>
          {count}
        </span>
      )}
    </span>
  )
}