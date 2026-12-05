'use client'

import { useMemo } from 'react'
import { useMapCapabilities } from '@/lib/map/use-map-capabilities'
import { useMapDisplayMode } from '@/lib/map/use-map-display-mode'
import { useOnlineStatus } from '@/lib/map/use-online-status'
import type { MapMarker, PlaceRef } from '@/lib/map/types'
import AmapView from './AmapView'
import TripOfflineMap from './TripOfflineMap'

/**
 * 路线地图（计划/旅行使用）
 * ============================================================================
 * 参考「行程地图」的呈现：编号点位 + 顺序连线，一眼看出这一天的动线。
 *
 * 降级链（与地图卡一致，不新增配额风险）：
 *  · 有 Key 且在线 → 高德实时图（编号 marker + 折线）；
 *  · 无 Key / 离线 / kill switch → 项目自有的离线示意图（同样编号 + 连线，城市级）。
 *
 * 只接受已确认的 PlaceRef[]：坐标口径统一 GCJ-02；调用方负责把没有坐标的地点过滤掉。
 */
export default function TripRouteMap({
  places,
  routePath,
  heightClass = 'h-[180px]',
  className = '',
  zoom = 11,
  ariaLabel = '行程路线地图',
  onMapClick,
  visited = [],
  celebrate = false,
  counts = [],
}: {
  places: PlaceRef[]
  /** 真实驾车路线点（来自 /api/map/route）；为空则用点位直线连接 */
  routePath?: Array<{ lat: number; lng: number }>
  heightClass?: string
  className?: string
  zoom?: number
  ariaLabel?: string
  onMapClick?: (point: { lat: number; lng: number }) => void
  /** 已打卡点位下标（插旗 + 庆祝粒子） */
  visited?: number[]
  /** 是否放庆祝粒子（一次性） */
  celebrate?: boolean
  /** 每个点位的打卡次数（同地点多次去 → 旗旁 ×N） */
  counts?: number[]
}) {
  const { capabilities } = useMapCapabilities()
  const { dark, liteMode } = useMapDisplayMode()
  const online = useOnlineStatus()

  const markers = useMemo<MapMarker[]>(
    () => places.map((place, index) => ({ id: 'route-' + index, place, label: place.name })),
    [places],
  )

  const polyline = useMemo(() => {
    const real = (routePath ?? []).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
    if (real.length >= 2) return real
    return places.map((place) => ({ lat: place.lat, lng: place.lng })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
  }, [places, routePath])

  const center = places[0] ?? null
  const showLive = capabilities.enabled && online && Boolean(center)

  return (
    <div
      className={'relative overflow-hidden rounded-[14px] border border-[var(--m-line)] ' + heightClass + ' ' + className}
      data-testid="trip-route-map"
    >
      {showLive && center ? (
        <AmapView
          center={{ lat: center.lat, lng: center.lng }}
          zoom={zoom}
          markers={markers}
          numbered
          polyline={polyline}
          dark={dark}
          liteMode={liteMode}
          onMapClick={onMapClick}
          ariaLabel={ariaLabel}
          className="h-full w-full"
        />
      ) : (
        <TripOfflineMap places={places} numbered showRoute focus visited={visited} celebrate={celebrate} counts={counts} />
      )}

      {places.length > 0 && (
        <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-[var(--m-surface-solid)]/90 px-2 py-0.5 text-[11px] font-medium text-[var(--m-muted)]">
          {showLive ? '地图路线' : '离线路线示意图'}
        </span>
      )}
    </div>
  )
}
