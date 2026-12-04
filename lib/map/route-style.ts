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
 * 景点标记的 3D 悬浮图标（内联 SVG + SMIL，无需外部 CSS）。
 *  · 5A：金色 3D 徽章 + 「5A」字样 + 底部投影，轻微上下浮动；
 *  · 游乐园：玫瑰色圆徽章 + 过山车轨道/小车图形；
 *  · 其他景点：小圆点 + 白描边（避免图标淹没地图）。
 * 颜色全部走主题变量，深浅色自动跟随。
 */
export function attractionMarkerContent(kind: AttractionMarkerKind, count = 1): string {
  const float = '<animateTransform attributeName="transform" type="translate" values="0 0;0 -3.2;0 0" dur="2.8s" repeatCount="indefinite" />'
  const shadow = '<ellipse cx="16" cy="34" rx="9" ry="2.6" fill="var(--m-accent-strong)" opacity="0.22" />'
  if (kind === 'five-a') {
    return (
      '<div style="width:32px;height:38px;position:relative">' +
      '<svg width="32" height="38" viewBox="0 0 32 38" aria-hidden="true">' +
      shadow +
      '<g>' +
      float +
      '<path d="M16 2 L29 8 V22 L16 34 L3 22 V8 Z" fill="var(--m-accent-strong)" />' +
      '<path d="M16 5.5 L26 10 V20.5 L16 30 L6 20.5 V10 Z" fill="var(--m-on-accent)" opacity="0.92" />' +
      (count > 1
        ? '<text x="16" y="21" text-anchor="middle" font-size="11" font-weight="800" fill="var(--m-accent-strong)" font-family="system-ui, sans-serif">' + count + '</text>' +
          '<text x="16" y="27" text-anchor="middle" font-size="6.4" font-weight="700" fill="var(--m-accent-strong)" opacity="0.85" font-family="system-ui, sans-serif">5A</text>'
        : '<text x="16" y="20.5" text-anchor="middle" font-size="9.5" font-weight="800" fill="var(--m-accent-strong)" font-family="system-ui, sans-serif">5A</text>') +
      '</g></svg></div>'
    )
  }
  if (kind === 'theme-park') {
    return (
      '<div style="width:32px;height:38px;position:relative">' +
      '<svg width="32" height="38" viewBox="0 0 32 38" aria-hidden="true">' +
      shadow +
      '<g>' +
      float +
      '<circle cx="16" cy="18" r="13" fill="var(--m-accent-strong)" />' +
      '<circle cx="16" cy="18" r="10.4" fill="var(--m-on-accent)" opacity="0.94" />' +
      // 过山车轨道 + 小车
      '<path d="M8 23 C11 15 14 20 17 14 C19.5 9.5 22.5 12 24 16" stroke="var(--m-accent-strong)" stroke-width="2" fill="none" stroke-linecap="round" />' +
      '<rect x="14.6" y="8.6" width="6.2" height="4.2" rx="1.4" fill="var(--m-accent-strong)" />' +
      (count > 1
        ? '<circle cx="25.5" cy="9" r="5.2" fill="var(--m-accent-strong)" stroke="var(--m-on-accent)" stroke-width="1.2" />' +
          '<text x="25.5" y="11.4" text-anchor="middle" font-size="6.6" font-weight="800" fill="var(--m-on-accent)">' + count + '</text>'
        : '') +
      '</g></svg></div>'
    )
  }
  return (
    '<div style="width:16px;height:16px;border-radius:50%;background:var(--m-accent-strong);' +
    'border:2px solid var(--m-on-accent);box-shadow:0 2px 6px rgba(0,0,0,.28)"></div>'
  )
}

/** 折线颜色：优先读主题 accent（调用方传入），读不到时回退 */
export function routeStrokeColor(accent?: string | null): string {
  return (accent && accent.trim()) || ROUTE_FALLBACK_COLOR
}
