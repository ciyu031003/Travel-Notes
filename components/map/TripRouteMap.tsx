'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMapCapabilities } from '@/lib/map/use-map-capabilities'
import { useMapDisplayMode } from '@/lib/map/use-map-display-mode'
import { useOnlineStatus } from '@/lib/map/use-online-status'
import type { MapMarker, PlaceRef } from '@/lib/map/types'
import { fitViewportForPoints, zoomForFit } from '@/lib/map/fit-places'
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
  const wrapRef = useRef<HTMLDivElement | null>(null)
  /** 容器像素尺寸：zoom 要按「真实可用像素」算，固定档位会让小卡片里只看到半个城 */
  const [box, setBox] = useState<{ w: number; h: number }>({ w: 330, h: 150 })
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const measure = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (w > 0 && h > 0) setBox((prev) => (prev.w === w && prev.h === h ? prev : { w, h }))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const { capabilities } = useMapCapabilities()
  const { dark, liteMode } = useMapDisplayMode()
  const online = useOnlineStatus()



  /**
   * 稳健视野：先剔除离群点（坐标异常/导入脏数据），再按「正常点」算 center + zoom。
   * 这样「同城 10 个景点」会真的站在城市尺度，而不是被一个异常点拉到全国。
   */
  const view = useMemo(() => fitViewportForPoints(places), [places])
  /** 参与连线/离线示意图的点：有离群点时只显示正常点，避免一条线横跨全国 */
  const displayPlaces = useMemo(() => {
    if (!view || view.outliers.length === 0) return places
    return places.filter(
      (place) => !view.outliers.some((outlier) => outlier.lat === place.lat && outlier.lng === place.lng),
    )
  }, [places, view])

  const polyline = useMemo(() => {
    // 有离群点时忽略「真实驾车路线」（它的点是按整条链算的，含异常点会画歪）
    const real = view && view.outliers.length === 0
      ? (routePath ?? []).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
      : []
    if (real.length >= 2) return real
    return displayPlaces.map((place) => ({ lat: place.lat, lng: place.lng })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
  }, [displayPlaces, routePath, view])

  /** 只给「正常点」建 marker：离群点不进地图（列表里仍保留，用户可自行删除） */
  const markers = useMemo<MapMarker[]>(
    () => displayPlaces.map((place, index) => ({ id: 'route-' + index, place, label: place.name })),
    [displayPlaces],
  )

  const center = view ? view.center : places[0] ?? null
  /** 按「正常点 bbox + 容器像素」算城市级 zoom（不再依赖 AMap setFitView 的内边距策略） */
  const mapZoom = useMemo(() => {
    if (!view) return zoom
    const latSpan = view.inliers.length > 1 ? Math.max(...view.inliers.map((p) => p.lat)) - Math.min(...view.inliers.map((p) => p.lat)) : 0
    const lngSpan = view.inliers.length > 1 ? Math.max(...view.inliers.map((p) => p.lng)) - Math.min(...view.inliers.map((p) => p.lng)) : 0
    if (latSpan <= 0 && lngSpan <= 0) return 13
    return zoomForFit(latSpan, lngSpan, box.w, box.h, view.center.lat)
  }, [view, box.w, box.h, zoom])
  const showLive = capabilities.enabled && online && Boolean(center)

  return (
    <div
      ref={wrapRef}
      className={'relative overflow-hidden rounded-[14px] border border-[var(--m-line)] ' + heightClass + ' ' + className}
      data-testid="trip-route-map"
    >
      {showLive && center ? (
        <AmapView
          center={{ lat: center.lat, lng: center.lng }}
          zoom={mapZoom}
          markers={markers}
          numbered
          polyline={polyline}
          autoFit={false}
          dark={dark}
          liteMode={liteMode}
          onMapClick={onMapClick}
          ariaLabel={ariaLabel}
          className="h-full w-full"
        />
      ) : (
        <TripOfflineMap places={displayPlaces} numbered showRoute focus visited={visited} celebrate={celebrate} counts={counts} />
      )}

      {places.length > 0 && (
        <span className="pointer-events-none absolute bottom-2 right-2 rounded-full bg-[var(--m-surface-solid)]/90 px-2 py-0.5 text-[11px] font-medium text-[var(--m-muted)]">
          {showLive ? '地图路线' : '离线路线示意图'}
          {view && view.outliers.length > 0 ? ' · ' + view.outliers.length + ' 个点位置异常未显示' : ''}
        </span>
      )}
    </div>
  )
}