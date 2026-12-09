'use client'

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { loadAmap, type AmapMapLike, type AmapMarkerLike, type AmapNamespace } from '@/lib/map/amap-loader'
import { recordMonthlyUsage } from '@/lib/map/quota-guard'
import { attractionMarkerContent, routeStrokeColor, stopMarkerContent } from '@/lib/map/route-style'
import { MAP_POINT_MIN_ZOOM, mapStyleUrl, readMapStyleIds } from '@/lib/map/map-style'
import { isMapRuntimeArmed } from '@/lib/map/use-map-runtime'
import MapControls from './MapControls'
import type { MapMarker } from '@/lib/map/types'

/** 地图渲染超时（毫秒）：Key/白名单/网络/瓦片任一环失败时 new Map 通常不抛错只白屏，必须自己兜底 */
const READY_TIMEOUT_MS = 8000

interface LatLng {
  lat: number
  lng: number
}

/** 标记上的地名（用于像素级避让；没有标签的标记为 null） */
interface MarkerLabelMeta {
  lat: number
  lng: number
  labelEl: HTMLElement | null
}

export interface AmapViewHandle {
  /** 平移到某点（可同时改 zoom）：点按选点、城市切换用 */
  panTo(center: LatLng, zoom?: number): void
  /** 当前视野（GCJ-02） */
  getView(): { center: LatLng; zoom: number } | null
  /** 把全部 overlay 收进视野 */
  fit(): void
  zoomBy(delta: number): void
}

export interface AmapViewProps {
  center: LatLng
  zoom?: number
  markers?: MapMarker[]
  dark?: boolean
  liteMode?: boolean
  className?: string
  onReady?: () => void
  onFailed?: (reason: string) => void
  /** 点击地图选点（P2：地点选择抽屉「在地图上点选」） */
  onMapClick?: (point: LatLng) => void
  /** 点击标记（景点图标）：回传 marker id，用于弹出景点信息卡 */
  onMarkerClick?: (id: string) => void
  /** 编号点位（1..N，计划路线/多地点时用） */
  numbered?: boolean
  /** 路线折线：点位按顺序连线（≥2 个才画） */
  polyline?: Array<LatLng>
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
  /** 地图控件（P0）：none 不显示；compact = 缩放/适配；full 额外带「回到区域」 */
  controls?: 'none' | 'compact' | 'full'
  /** 是否允许拖动地图（小卡片关掉，避免抢页面滚动） */
  drag?: boolean
  /** 用户拖动结束（P0 双模式选点：拖动后取中心坐标做逆地理） */
  onDragEnd?: (center: LatLng) => void
  /** 是否显示停靠点地名（像素避让：出界/重叠只隐文字，点始终保留） */
  showLabels?: boolean
  /** 控件「回到区域」的落点；不传则回到 center/zoom */
  onLocate?: () => void
  /** 编号点颜色（天数色）；不传用主题 accent */
  markerColor?: string
  /** 折线颜色（天数色）；不传用主题 accent */
  routeColor?: string
  /** 折线是否为估算路线（虚线） */
  routeDashed?: boolean
  /**
   * 开启高德原生热点：底图 POI 图标可点击，并触发 onPoiClick（带名称/坐标）。
   * 只在选点器里开；普通地图卡不开，避免改变浏览态交互。
   */
  hotspot?: boolean
  /** 点击底图 POI 图标（热点）时回调；优先于 onMapClick */
  onPoiClick?: (poi: { id: string; name: string; lat: number; lng: number }) => void
}

/** 读取高德 LngLat：2.0 同时支持属性与 getter，两种都兜住 */
function readCenter(raw: unknown): LatLng | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as { lat?: unknown; lng?: unknown; getLat?: () => number; getLng?: () => number }
  const lat = typeof value.getLat === 'function' ? value.getLat() : Number(value.lat)
  const lng = typeof value.getLng === 'function' ? value.getLng() : Number(value.lng)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return { lat, lng }
}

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
 *
 * P0 增强：
 *  · 底图默认使用自定义样式（lib/map/map-style），并可按 zoom 关掉底图文字/POI；
 *  · 内置 MapControls（缩放/适配/回到区域），React 浮层走主题 token；
 *  · 停靠点地名标签做像素级避让（出界/重叠只隐文字，点仍在）；
 *  · 把用户拖动结束（dragend）与视野读取暴露给选点器，支撑「拖动选点」。
 */
const AmapView = forwardRef<AmapViewHandle, AmapViewProps>(function AmapView(
  {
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
    controls = 'none',
    drag = true,
    onDragEnd,
    showLabels = true,
    onLocate,
    markerColor,
    routeColor,
    routeDashed = false,
    hotspot = false,
    onPoiClick,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<AmapMapLike | null>(null)
  const amapRef = useRef<AmapNamespace | null>(null)
  const markerRefs = useRef<AmapMarkerLike[]>([])
  const markerMetaRef = useRef<MarkerLabelMeta[]>([])
  const lineRef = useRef<{ setMap(map: unknown): void } | null>(null)
  /** 上次触发自动适配的路线签名：只有路线真的变了才 fitView（否则每次重渲染都会把用户平移拉回去） */
  const fitSignatureRef = useRef('')
  const [ready, setReady] = useState(false)

  const onReadyRef = useRef(onReady)
  const onFailedRef = useRef(onFailed)
  const onMapClickRef = useRef(onMapClick)
  const onMarkerClickRef = useRef(onMarkerClick)
  const onDragEndRef = useRef(onDragEnd)
  const onLocateRef = useRef(onLocate)
  const onPoiClickRef = useRef(onPoiClick)
  onReadyRef.current = onReady
  onFailedRef.current = onFailed
  onMapClickRef.current = onMapClick
  onMarkerClickRef.current = onMarkerClick
  onDragEndRef.current = onDragEnd
  onLocateRef.current = onLocate
  onPoiClickRef.current = onPoiClick

  /** 事件回调里读最新 props（事件只在初始化时注册一次） */
  const dragRef = useRef(drag)
  const showLabelsRef = useRef(showLabels)
  const poiLayerRef = useRef(poiLayer)
  dragRef.current = drag
  showLabelsRef.current = showLabels
  poiLayerRef.current = poiLayer
  /** 上一次同步图层时的 zoom：moveend 时只在 zoom 变化时才重设 features（避免拖动频繁重载瓦片） */
  const lastSyncedZoomRef = useRef<number | null>(null)

  /** 原生标注/POI 按 zoom 门控（在 complete/zoomend/moveend 调用） */
  const syncLayersRef = useRef<() => void>(() => {})
  syncLayersRef.current = () => {
    const map = mapRef.current
    if (!map) return
    let currentZoom = 12
    try {
      currentZoom = map.getZoom()
    } catch {
      // 忽略
    }
    const showPoint = poiLayerRef.current && currentZoom >= MAP_POINT_MIN_ZOOM
    try {
      map.setFeatures(showPoint ? ['bg', 'point', 'road', 'building'] : ['bg', 'road', 'building'])
    } catch {
      // 老版本 SDK 无 setFeatures 时忽略（保持默认图层）
    }
    lastSyncedZoomRef.current = currentZoom
    if (containerRef.current) containerRef.current.dataset.amapZoom = String(currentZoom)
  }

  /**
   * 地名标签避让：按投影后的像素矩形做贪心筛选。
   * 出界或与已展示标签重叠 → 只把文字 opacity 归零，点始终保留（与参考站点一致）。
   */
  const labelSyncRef = useRef<() => void>(() => {})
  labelSyncRef.current = () => {
    const map = mapRef.current
    const host = containerRef.current
    if (!map || !host) return
    // 地名标签不做 zoom 门控：像素避让已经能保证「放不下就只留点」
    const visible = showLabelsRef.current
    const width = host.clientWidth
    const height = host.clientHeight
    const taken: Array<[number, number, number, number]> = []
    for (const meta of markerMetaRef.current) {
      const el = meta.labelEl
      if (!el) continue
      if (!visible) {
        el.style.opacity = '0'
        continue
      }
      let point: { getX: () => number; getY: () => number } | null = null
      try {
        point = map.lngLatToContainer([meta.lng, meta.lat])
      } catch {
        point = null
      }
      if (!point) {
        el.style.opacity = '0'
        continue
      }
      const x = point.getX()
      const y = point.getY()
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        el.style.opacity = '0'
        continue
      }
      const text = el.textContent || ''
      const labelWidth = Math.min(132, Math.max(28, text.length * 12 + 6))
      // 贴边翻转：靠近底边时把地名放到点上方，避免最后一两个点永远没有名字
      const preferAbove = y + 31 > height - 6
      const rect: [number, number, number, number] = preferAbove
        ? [x - labelWidth / 2, y - 31, x + labelWidth / 2, y - 13]
        : [x - labelWidth / 2, y + 13, x + labelWidth / 2, y + 31]
      el.style.top = preferAbove ? '-18px' : '26px'
      const outside = rect[0] < 6 || rect[2] > width - 6 || rect[1] < 6 || rect[3] > height - 6
      const collides = taken.some(
        (other) => !(rect[2] < other[0] || rect[0] > other[2] || rect[3] < other[1] || rect[1] > other[3]),
      )
      const show = !outside && !collides
      el.style.opacity = show ? '1' : '0'
      if (show) taken.push(rect)
    }
  }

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
      // 按需加载：未由选点器/用户操作启用时，绝不注入高德 SDK
      if (!isMapRuntimeArmed()) {
        onFailedRef.current?.('地图按需加载')
        return
      }
      const loaded = await loadAmap()
      if (cancelled) return
      if (!loaded.amap) {
        onFailedRef.current?.(loaded.reason || '地图加载失败')
        return
      }
      const amap = loaded.amap
      amapRef.current = amap
      try {
        const styles = readMapStyleIds()
        const map = new amap.Map(container, {
          zoom,
          center: [center.lng, center.lat],
          viewMode: '2D',
          // 底图样式：自定义亮色 / 官方暗色
          mapStyle: mapStyleUrl(dark ? styles.dark : styles.light),
          zooms: [3, 18],
          // 底图文字跟随样式自身的分级；运行时无法可靠开关（setStatus 不处理 showLabel），
          // 低 zoom 的噪声交给自定义样式控制，POI 点则按 zoom 门控。
          showLabel: true,
          features: ['bg', 'road', 'building'],
          isHotspot: hotspot,
          showIndoorMap: false,
          doubleClickZoom: false,
          rotateEnable: false,
          pitchEnable: false,
          ...(drag ? {} : { dragEnable: false }),
          ...(liteMode ? { animateEnable: false } : {}),
        })
        mapRef.current = map
        recordMonthlyUsage('init', 1)

        let settled = false
        const markReady = () => {
          if (settled || cancelled) return
          settled = true
          clearReadyTimer()
          setReady(true)
          syncLayersRef.current()
          window.requestAnimationFrame(() => labelSyncRef.current())
          onReadyRef.current?.()
        }
        map.on('complete', markReady)
        // 底图 POI 热点点击：高德 2.0 在 isHotspot=true 时会派发 hotspotclick，
        // 事件里带 id/name/lnglat —— 这样点景点图标是「选中景点」，不是「落一个坐标」。
        map.on('hotspotclick', (event: unknown) => {
          const payload = event as { id?: unknown; name?: unknown; lnglat?: unknown } | null
          const point = readCenter(payload?.lnglat)
          if (!point) return
          onPoiClickRef.current?.({
            id: payload?.id == null ? '' : String(payload.id),
            name: typeof payload?.name === 'string' ? payload.name : '',
            lat: point.lat,
            lng: point.lng,
          })
        })
        // 点击选点：高德的 click 事件带 lnglat（GCJ-02，与存储口径一致，无需转换）
        map.on('click', (event: unknown) => {
          const point = (event as { lnglat?: { lat?: number; lng?: number } })?.lnglat
          if (!point || typeof point.lat !== 'number' || typeof point.lng !== 'number') return
          onMapClickRef.current?.({ lat: point.lat, lng: point.lng })
        })
        // 缩放/移动后重算图层与标签（拖动过程中不 setState，避免卡顿）
        map.on('zoomend', () => {
          syncLayersRef.current()
          labelSyncRef.current()
        })
        map.on('moveend', () => {
          labelSyncRef.current()
          // 平移跨过 POI 阈值时也要重设 features（zoomend 不一定触发）
          try {
            if (map.getZoom() !== lastSyncedZoomRef.current) syncLayersRef.current()
          } catch {
            // 忽略
          }
        })
        // 用户拖动结束：把地图中心交给选点器（双模式选点）
        map.on('dragend', () => {
          labelSyncRef.current()
          const point = readCenter(map.getCenter())
          if (point) onDragEndRef.current?.(point)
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
            labelSyncRef.current()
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
      markerMetaRef.current = []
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
      lastSyncedZoomRef.current = null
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

  // 热点开关（选点器开启底图 POI 可点；普通地图卡关闭）
  useEffect(() => {
    if (!ready) return
    try {
      mapRef.current?.setStatus?.({ isHotspot: hotspot })
    } catch {
      // 老版本 SDK 忽略
    }
  }, [ready, hotspot])

  // 拖动开关：卡片地图必须关掉，避免 150px 小图抢页面纵向滚动
  useEffect(() => {
    if (!ready) return
    try {
      mapRef.current?.setStatus?.({ dragEnable: drag })
    } catch {
      // 忽略
    }
  }, [ready, drag])

  // 原生 POI / 底图文字门控（poiLayer 或 showLabels 变化时重算）
  useEffect(() => {
    if (!ready) return
    syncLayersRef.current()
    labelSyncRef.current()
  }, [ready, poiLayer, showLabels])

  // 主题跟随：项目是 class 主题（html.dark），地图样式必须跟着切，否则暗色下地图仍是亮白
  useEffect(() => {
    if (!ready) return
    const styles = readMapStyleIds()
    try {
      mapRef.current?.setMapStyle?.(mapStyleUrl(dark ? styles.dark : styles.light))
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
    markerMetaRef.current = []
    markers.forEach((item, index) => {
      try {
        const label = item.label || item.place.name
        const options: Record<string, unknown> = {
          position: [item.place.lng, item.place.lat],
          title: label,
        }
        let labelElement: HTMLDivElement | null = null
        if (item.kind) {
          // 景点高亮层用高德官方图标（5A 红 pin / 游乐园蓝 pin）；scenic 交给原生 POI 图层
          const content = attractionMarkerContent(item.kind, item.count ?? 1)
          options.anchor = 'bottom-center'
          options.content = content
          options.offset = [0, -15]
        } else if (numbered) {
          // 编号停靠点：22px 圆点 + 地名（地名由 labelSync 做避让）
          labelElement = document.createElement('div')
          labelElement.innerHTML = stopMarkerContent(index, label, markerColor)
          options.anchor = 'center'
          options.content = labelElement
          options.offset = [0, 0]
          options.zIndex = 200
        } else {
          options.anchor = 'bottom-center'
        }
        const marker = new amap.Marker(options)
        marker.setMap(map)
        // 标记点击：景点图标 → 打开信息卡（5A 合并徽章时能看到具体是哪几处）
        if (typeof marker.on === 'function') {
          marker.on('click', () => onMarkerClickRef.current?.(item.id))
        }
        markerRefs.current.push(marker)
        if (labelElement) {
          const labelEl = labelElement.querySelector('[data-marker-label]') as HTMLElement | null
          markerMetaRef.current.push({ lat: item.place.lat, lng: item.place.lng, labelEl })
        }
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
        const strokeColor = routeColor || routeStrokeColor(accent)
        const line = new amap.Polyline({
          path: polyline.map((point) => [point.lng, point.lat]),
          strokeColor,
          strokeWeight: 4,
          strokeOpacity: 0.85,
          lineJoin: 'round',
          lineCap: 'round',
          showDir: true,
          ...(routeDashed ? { strokeStyle: 'dashed', strokeDasharray: [10, 6] } : {}),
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
    window.requestAnimationFrame(() => labelSyncRef.current())
  }, [ready, markers, numbered, polyline, autoFit, markerColor, routeColor, routeDashed])

  /** 控件动作（P0） */
  const zoomBy = (delta: number) => {
    const map = mapRef.current
    if (!map) return
    try {
      map.setZoom(map.getZoom() + delta)
    } catch {
      // 忽略
    }
  }

  const fit = () => {
    const map = mapRef.current
    if (!map) return
    try {
      if (markers.length > 0 || polyline.length >= 2) {
        map.setFitView?.(undefined, true, [56, 56, 56, 56], 16)
      } else {
        map.setZoomAndCenter(zoom, [center.lng, center.lat])
      }
    } catch {
      // 忽略
    }
  }

  const locate = () => {
    if (onLocateRef.current) {
      onLocateRef.current()
      return
    }
    try {
      mapRef.current?.setZoomAndCenter(zoom, [center.lng, center.lat])
    } catch {
      // 忽略
    }
  }

  useImperativeHandle(ref, () => ({
    panTo(next: LatLng, nextZoom?: number) {
      const map = mapRef.current
      if (!map) return
      try {
        map.setZoomAndCenter(typeof nextZoom === 'number' ? nextZoom : map.getZoom(), [next.lng, next.lat])
      } catch {
        // 忽略
      }
    },
    getView() {
      const map = mapRef.current
      if (!map) return null
      const next = readCenter(map.getCenter())
      if (!next) return null
      try {
        return { center: next, zoom: map.getZoom() }
      } catch {
        return null
      }
    },
    fit,
    zoomBy,
  }))

  return (
    // isolate：把高德内部高 z-index 元素（Logo/版权 z-index 160）关在自己的层叠上下文里，
    // 否则它们会盖到 z-140 的全屏弹层上面（真机上的「地图 Logo 浮在选点器之上」）。
    <div className={(className || 'h-full w-full') + ' relative isolate overflow-hidden'}>
      <div
        ref={containerRef}
        role="img"
        aria-label={ariaLabel}
        className="h-full w-full"
        style={{ touchAction: drag ? 'none' : 'pan-y' }}
        data-amap-ready={ready ? '1' : '0'}
      />
      {controls !== 'none' && (
        <MapControls
          className="top-1/2 -translate-y-1/2"
          onZoomIn={() => zoomBy(1)}
          onZoomOut={() => zoomBy(-1)}
          onFit={fit}
          onLocate={locate}
          showFit
          showLocate={controls === 'full'}
          disabled={!ready}
        />
      )}
    </div>
  )
})

export default AmapView
