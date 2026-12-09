/**
 * 底图样式与图层门控（地图域唯一事实源）
 * ============================================================================
 * · 亮色默认用圆周旅迹公开页面使用的自定义样式（styleId 见下）。该样式归属对方
 *   高德账号，长期有失效风险；上线前建议在自己账号下重建后，用
 *   NEXT_PUBLIC_AMAP_STYLE_LIGHT 覆盖（评估见
 *   docs/design/移动端地图与选点-优化方案.md §4.5）。
 * · 暗色用官方 dark；可用 NEXT_PUBLIC_AMAP_STYLE_DARK 覆盖。
 * · POI / 底图文字按 zoom 门控：低 zoom 只留底图，避免国家尺度满屏省名与邻国名。
 */

/** 参考样式（圆周旅迹 /plan/explore 实测 styleId） */
export const REFERENCE_LIGHT_STYLE_ID = '4221454f09fe1b915121b1256ca0f681'

/** 样式不可用时的官方兜底（亮色） */
export const FALLBACK_LIGHT_STYLE = 'whitesmoke'

/** 暗色底图 */
export const DARK_STYLE = 'dark'

/**
 * 原生标注（城市/县名 + POI 点）从这一级开始显示。
 * 实测：高德把「底图文字」和「POI 点」一起放在 point 要素里，
 * zoom 4 打开会满屏省名/邻国名（国家尺度最刺眼的一层噪声），
 * zoom 6 打开则是城市/县城名 + 小圆点，正好帮助定位。
 * 我们的停靠点地名不受这个阈值影响（由像素避让单独控制）。
 */
export const MAP_POINT_MIN_ZOOM = 6

/**
 * 读取样式 ID：显式参数 > 构建期 env > 默认值。
 * 拆成纯函数便于单测，也避免组件里散落 process.env。
 */
export function readMapStyleIds(env?: { light?: string; dark?: string }): { light: string; dark: string } {
  const light = (env?.light ?? process.env.NEXT_PUBLIC_AMAP_STYLE_LIGHT ?? '').trim()
  const dark = (env?.dark ?? process.env.NEXT_PUBLIC_AMAP_STYLE_DARK ?? '').trim()
  return {
    light: light || REFERENCE_LIGHT_STYLE_ID,
    dark: dark || DARK_STYLE,
  }
}

/** styleId / 官方样式名 → AMap 可用的 mapStyle 字符串 */
export function mapStyleUrl(style: string): string {
  const id = (style || '').trim()
  if (!id) return 'amap://styles/' + FALLBACK_LIGHT_STYLE
  if (id.startsWith('amap://styles/')) return id
  return 'amap://styles/' + id
}
