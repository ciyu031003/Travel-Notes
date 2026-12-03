'use client'

import { useEffect, useRef, useState } from 'react'
import { loadAmap, type AmapMapLike, type AmapMarkerLike, type AmapNamespace } from '@/lib/map/amap-loader'
import { recordMonthlyUsage } from '@/lib/map/quota-guard'
import type { MapMarker } from '@/lib/map/types'

/** 地图渲染超时（毫秒）：Key/白名单/网络/瓦片任一环失败时 new Map 通常不抛错只白屏，必须自己兜底 */
const READY_TIMEOUT_MS = 8000

/**
 * 高德地图视图（JS API 2.0）
 * ============================================================================
 * 约束（方案 v2 §3 D7 / §6）：
 *  · **一个挂载点只初始化一次地图**（图面初始化按次计费），marker 增量更新；
 *  · 卸载时 destroy()（释放 WebGL 上下文与监听），容器尺寸变化走 ResizeObserver；
 *  · **渲染完成才算 ready**：监听 complete 事件 + 8s 超时，超时按失败处理（交给上层降级），
 *    避免「Key 不对/白名单不对」时留一块空白 canvas 还显示『实时地图』；
 *  · 暗色与低端机：构造时给初值，之后跟随 prop 变化调用 setMapStyle/setStatus；
 *  · 加载失败/无 key 时不抛错，交由上层降级（TripMapCard 显示离线示意图）。
 */
export default function AmapView({
  center,
  zoom = 12,
  markers = [],
  dark = false,
  liteMode = false,
  className,
  onReady,
  onFailed,
  onMapClick,
  ariaLabel = '旅行地图',
}: {
  center: { lat: number; lng: number }
  zoom?: number
  markers?: MapMarker[]
  dark?: boolean
  liteMode?: boolean
  className?: string
  onReady?: () => void
  onFailed?: (reason: string) => void
  /** 点击地图选点（P2：地点选择抽屉「在地图上点选」） */
  onMapClick?: (point: { lat: number; lng: number }) => void
  ariaLabel?: string
}) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<AmapMapLike | null>(null)
  const amapRef = useRef<AmapNamespace | null>(null)
  const markerRefs = useRef<AmapMarkerLike[]>([])
  const [ready, setReady] = useState(false)
  const onReadyRef = useRef(onReady)
  const onFailedRef = useRef(onFailed)
  const onMapClickRef = useRef(onMapClick)
  onReadyRef.current = onReady
  onFailedRef.current = onFailed
  onMapClickRef.current = onMapClick

  useEffect(() => {
    let cancelled = false
    let observer: ResizeObserver | null = null
    let readyTimer: number | null = null
    const clearReadyTimer = () => {
      if (readyTimer !== null) {
        window.clearTimeout(readyTimer)
        readyTimer = null
      }
    }

    const init = async () => {
      const container = containerRef.current
      if (!container) return
      const loaded = await loadAmap()
      if (cancelled) return
      if (!loaded.amap) {
        onFailedRef.current?.(loaded.reason || '地图加载失败')
        return
      }
      const amap = loaded.amap
      amapRef.current = amap
      try {
        const map = new amap.Map(container, {
          zoom,
          center: [center.lng, center.lat],
          viewMode: '2D',
          ...(dark ? { mapStyle: 'amap://styles/dark' } : {}),
          ...(liteMode ? { rotateEnable: false, pitchEnable: false, animateEnable: false } : {}),
        })
        mapRef.current = map
        recordMonthlyUsage('init', 1)

        let settled = false
        const markReady = () => {
          if (settled || cancelled) return
          settled = true
          clearReadyTimer()
          setReady(true)
          onReadyRef.current?.()
        }
        map.on('complete', markReady)
        // 点击选点：高德的 click 事件带 lnglat（GCJ-02，与存储口径一致，无需转换）
        map.on('click', (event: unknown) => {
          const point = (event as { lnglat?: { lat?: number; lng?: number } })?.lnglat
          if (!point || typeof point.lat !== 'number' || typeof point.lng !== 'number') return
          onMapClickRef.current?.({ lat: point.lat, lng: point.lng })
        })
        // 兜底：complete 不触发（Key/白名单/瓦片被拦）时按失败降级，不留空白画布
        readyTimer = window.setTimeout(() => {
          if (settled || cancelled) return
          settled = true
          onFailedRef.current?.('地图渲染超时')
        }, READY_TIMEOUT_MS)

        if (typeof ResizeObserver !== 'undefined') {
          observer = new ResizeObserver(() => {
            try {
              mapRef.current?.resize()
            } catch {
              // 忽略
            }
          })
          observer.observe(container)
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : '地图初始化失败'
        onFailedRef.current?.(message)
      }
    }

    void init()

    return () => {
      cancelled = true
      clearReadyTimer()
      observer?.disconnect()
      markerRefs.current = []
      try {
        mapRef.current?.destroy()
      } catch {
        // 忽略
      }
      mapRef.current = null
      amapRef.current = null
      setReady(false)
    }
    // 地图只初始化一次：center/zoom/dark/liteMode 的后续变化走下面几个 effect
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 中心点变化：平移而不是重建
  useEffect(() => {
    if (!ready) return
    try {
      mapRef.current?.setZoomAndCenter(zoom, [center.lng, center.lat])
    } catch {
      // 忽略
    }
  }, [ready, center.lat, center.lng, zoom])

  // 主题跟随：项目是 class 主题（html.dark），地图样式必须跟着切，否则暗色下地图仍是亮白
  useEffect(() => {
    if (!ready) return
    try {
      mapRef.current?.setMapStyle?.(dark ? 'amap://styles/dark' : 'amap://styles/normal')
    } catch {
      // 老版本 SDK 没有 setMapStyle 时忽略（保持初始样式）
    }
  }, [ready, dark])

  // 低端机跟随：锁 2D / 禁动画（html.low-end 可能中途变化）
  useEffect(() => {
    if (!ready) return
    try {
      mapRef.current?.setStatus?.({ rotateEnable: !liteMode, pitchEnable: !liteMode, animateEnable: !liteMode })
    } catch {
      // 忽略
    }
  }, [ready, liteMode])

  // markers 变化：同步创建（amap 已就绪，不再 await loader，避免旧闭包重复 push）
  useEffect(() => {
    const map = mapRef.current
    const amap = amapRef.current
    if (!ready || !map || !amap) return
    try {
      markerRefs.current.forEach((marker) => marker.setMap(null))
    } catch {
      // 忽略
    }
    markerRefs.current = []
    for (const item of markers) {
      try {
        const marker = new amap.Marker({
          position: [item.place.lng, item.place.lat],
          title: item.label || item.place.name,
          anchor: 'bottom-center',
        })
        marker.setMap(map)
        markerRefs.current.push(marker)
      } catch {
        // 单个 marker 失败不影响其它
      }
    }
  }, [ready, markers])

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={ariaLabel}
      className={className || 'h-full w-full'}
      style={{ touchAction: 'none' }}
      data-amap-ready={ready ? '1' : '0'}
    />
  )
}