'use client'

import { useEffect, useRef, useState } from 'react'
import { loadAmap, type AmapMapLike, type AmapMarkerLike, type AmapNamespace } from '@/lib/map/amap-loader'
import { recordMonthlyUsage } from '@/lib/map/quota-guard'
import { attractionMarkerContent, routeMarkerContent, routeStrokeColor } from '@/lib/map/route-style'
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
  onMarkerClick,
  numbered = false,
  polyline = [],
  poiLayer = false,
  ariaLabel = '旅行地图',
  autoFit = true,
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
  /** 点击标记（景点图标）：回传 marker id，用于弹出景点信息卡 */
  onMarkerClick?: (id: string) => void
  /** 编号点位（1..N，计划路线/多地点时用） */
  numbered?: boolean
  /** 路线折线：点位按顺序连线（≥2 个才画） */
  polyline?: Array<{ lat: number; lng: number }>
  /**
   * 打开高德原生 POI 图层：地铁站/景点/商街/创意园等由高德官方绘制图标与文字，
   * 直接复用官方设计（城市级地图推荐开启；路线图可关掉避免图面太花）。
   */
  poiLayer?: boolean
  ariaLabel?: string
  /**
   * 折线变化时是否自动 setFitView。
   * 路线地图改用「稳健视野（center+zoom）」后传 false —— 否则只要坐标里混进离群点，
   * 视野就被拉到全国（真实反馈：大理 10 个景点却显示全国地图）。
   */
  autoFit?: boolean
}) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<AmapMapLike | null>(null)
  const amapRef = useRef<AmapNamespace | null>(null)
  const markerRefs = useRef<AmapMarkerLike[]>([])
  const lineRef = useRef<{ setMap(map: unknown): void } | null>(null)
  /** 上次触发自动适配的路线签名：只有路线真的变了才 fitView（否则每次重渲染都会把用户平移拉回去） */
  const fitSignatureRef = useRef('')
  const [ready, setReady] = useState(false)
  const onReadyRef = useRef(onReady)
  const onFailedRef = useRef(onFailed)
  const onMapClickRef = useRef(onMapClick)
  const onMarkerClickRef = useRef(onMarkerClick)
  onReadyRef.current = onReady
  onFailedRef.current = onFailed
  onMapClickRef.current = onMapClick
  onMarkerClickRef.current = onMarkerClick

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
        lineRef.current?.setMap(null)
        lineRef.current = null
      } catch {
        // 忽略
      }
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

  // 原生 POI 图层：官方地铁/景点/商街/创意园图标（setFeatures 是 2.0 正式 API）
  useEffect(() => {
    if (!ready) return
    try {
      // 注意：setFeatures 在部分 SDK 版本/类型定义里可能缺失，用局部结构类型 + 可选调用兜底
      const map = mapRef.current as (AmapMapLike & { setFeatures?: (features: string[]) => void }) | null
      map?.setFeatures?.(poiLayer ? ['bg', 'point', 'road', 'building'] : ['bg', 'road', 'building'])
    } catch {
      // 老版本 SDK 无 setFeatures 时忽略（保持默认图层）
    }
  }, [ready, poiLayer])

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
    markers.forEach((item, index) => {
      try {
        const marker = new amap.Marker({
          position: [item.place.lng, item.place.lat],
          title: item.label || item.place.name,
          anchor: 'bottom-center',
          // 景点高亮层用高德官方图标（5A 红 pin / 游乐园蓝 pin）；scenic 交给原生 POI 图层
          ...(item.kind
            ? attractionMarkerContent(item.kind, item.count ?? 1)
              ? { content: attractionMarkerContent(item.kind, item.count ?? 1), offset: [0, -15] }
              : { content: '', offset: [0, 0] }
            : numbered
              ? { content: routeMarkerContent(index), offset: [0, 0] }
              : {}),
        })
        marker.setMap(map)
        // 标记点击：景点图标 → 打开信息卡（5A 合并徽章时能看到具体是哪几处）
        if (typeof marker.on === 'function') {
          marker.on('click', () => onMarkerClickRef.current?.(item.id))
        }
        markerRefs.current.push(marker)
      } catch {
        // 单个 marker 失败不影响其它
      }
    })

    // 路线折线：只在 ≥2 点时画；颜色跟随主题 accent（在浏览器里解析 CSS 变量）
    try {
      lineRef.current?.setMap(null)
      lineRef.current = null
      if (polyline.length >= 2 && typeof amap.Polyline === 'function') {
        const accent =
          typeof window !== 'undefined'
            ? getComputedStyle(document.documentElement).getPropertyValue('--m-accent-strong')
            : null
        const strokeColor = routeStrokeColor(accent)
        const line = new amap.Polyline({
          path: polyline.map((point) => [point.lng, point.lat]),
          strokeColor,
          strokeWeight: 4,
          strokeOpacity: 0.85,
          lineJoin: 'round',
          lineCap: 'round',
          showDir: true,
        })
        line.setMap(map)
        lineRef.current = line
        // 多点路线：请求地图把全部点位收进视野（AMap 的 setFitView 会考虑所有 overlay）。
        // 只在「点位集合」变化时调用一次：markers/polyline 数组每次渲染都是新引用，
        // 不加这层签名判断的话，父组件任何一次重渲染都会把用户手动平移的地图拉回初始视野。
        const signature = polyline.map((point) => point.lat.toFixed(5) + ',' + point.lng.toFixed(5)).join('|')
        if (autoFit && signature !== fitSignatureRef.current) {
          fitSignatureRef.current = signature
          try {
            map.setFitView?.()
          } catch {
            // 忽略
          }
        }
      }
    } catch {
      // 折线失败不影响点位
    }
  }, [ready, markers, numbered, polyline, autoFit])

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