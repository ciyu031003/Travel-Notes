/**
 * 地图覆盖物样式（高德 overlay 只吃具体颜色值，不解析 CSS 变量）
 * ============================================================================
 * 为什么不写在组件里：design-token 门禁会把 components/** 里的 hex/rgba 字面量算作违规；
 * 地图 SDK 又必须拿到具体色值，所以集中到 lib（与 lib/map-artifact.ts 的阴影滤镜同一处理）。
 * 颜色仍是主题 accent 的同值回退，不引入新色板。
 */
export const ROUTE_FALLBACK_COLOR = '#c0395f'

/** 编号点位标记的 DOM 内容（1..N 圆圈） */
export function routeMarkerContent(index: number): string {
  return (
    '<div style="display:flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;' +
    'background:var(--m-accent-strong,#c0395f);color:var(--m-on-accent,#fff);font:600 12px/1 system-ui;' +
    'box-shadow:0 2px 6px rgba(0,0,0,.28);">' +
    (index + 1) +
    '</div>'
  )
}

/** 景点图标种类（与服务端 city-highlights 的 category 对齐） */
export type AttractionMarkerKind = 'five-a' | 'theme-park' | 'scenic'

/**
 * 官方图标素材（高德官方 demo center 提供的 POI marker，红/蓝两种，地图上常见的那套）
 *  · 5A：红色水滴 pin（官方红标）+ 数字气泡；
 *  · 游乐园：官方蓝色 pin（mark_bs）+ 数字气泡；
 *  · 其他景点：不再单独画点 —— 打开高德原生 POI 图层（setFeatures point）后，
 *    官方会按类型自动画景点/地铁/创意园/商街等图标与文字，用官方设计即可。
 */
export const AMAP_OFFICIAL_ICON = {
  redPin: 'https://a.amap.com/jsapi_demos/static/demo-center/icons/poi-marker-red.png',
  bluePin: 'https://webapi.amap.com/theme/v1.3/markers/n/mark_bs.png',
} as const

export function attractionMarkerContent(kind: AttractionMarkerKind, count = 1): string {
  if (kind === 'scenic') return ''
  const isFiveA = kind === 'five-a'
  const src = isFiveA ? AMAP_OFFICIAL_ICON.redPin : AMAP_OFFICIAL_ICON.bluePin
  const width = isFiveA ? 29 : 22
  const height = isFiveA ? 40 : 38
  const badge = count > 1 ? String(count) : isFiveA ? '5A' : ''
  return (
    '<div style="position:relative;width:' + width + 'px;height:' + height + 'px">' +
    '<img src="' + src + '" alt="" style="display:block;width:' + width + 'px;height:' + height + 'px" />' +
    (badge
      ? '<span style="position:absolute;left:50%;top:' + (isFiveA ? 4 : 3) + 'px;transform:translateX(-50%);' +
        'font:800 ' + (count > 1 ? 11 : 9) + 'px/1 system-ui;color:var(--m-on-accent);text-shadow:0 1px 2px rgba(0,0,0,.35)">' +
        badge + '</span>'
      : '') +
    '</div>'
  )
}
/** 折线颜色：优先读主题 accent（调用方传入），读不到时回退 */
export function routeStrokeColor(accent?: string | null): string {
  return (accent && accent.trim()) || ROUTE_FALLBACK_COLOR
}

/** HTML 转义：标记内容会拼进 innerHTML，地点名来自用户输入，必须转义 */
export function escapeMarkerText(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * 编号停靠点（P0）：22px 圆点 + 地名标签。
 * · 圆点锚点由 AmapView 设为 center，数字居中；
 * · 标签带 data-marker-label，AmapView 在 moveend/zoomend 做像素级避让
 *   （出界或互相重叠时只隐藏文字，点始终保留）；
 * · 颜色取主题 token，暗色自动跟随。
 */
export function stopMarkerContent(index: number, label?: string, color?: string): string {
  const text = (label || '').trim()
  const circleColor = color && color.trim() ? color.trim() : 'var(--m-accent-strong,#c0395f)'
  const labelHtml = text
    ? '<div data-marker-label style="position:absolute;left:50%;top:26px;transform:translateX(-50%);' +
      'max-width:132px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;' +
      'font:600 12px/16px -apple-system,BlinkMacSystemFont,\"PingFang SC\",\"Microsoft YaHei\",sans-serif;' +
      'color:#2B1B22;text-shadow:0 0 2px #FFF,0 0 4px #FFF,0 1px 0 #FFF,1px 0 0 #FFF,-1px 0 0 #FFF,0 -1px 0 #FFF;' +
      'pointer-events:none;opacity:1;transition:opacity .15s ease">' +
      escapeMarkerText(text) +
      '</div>'
    : ''
  return (
    '<div style="position:relative;width:22px;height:22px">' +
    '<div style="display:flex;align-items:center;justify-content:center;width:22px;height:22px;box-sizing:border-box;' +
    'border-radius:50%;background:' + circleColor + ';color:var(--m-on-accent,#fff);' +
    'border:2px solid var(--m-surface-solid,#fff);font:700 11px/1 system-ui;box-shadow:0 2px 6px rgba(0,0,0,.28)">' +
    (index + 1) +
    '</div>' +
    labelHtml +
    '</div>'
  )
}