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

/** 折线颜色：优先读主题 accent（调用方传入），读不到时回退 */
export function routeStrokeColor(accent?: string | null): string {
  return (accent && accent.trim()) || ROUTE_FALLBACK_COLOR
}
