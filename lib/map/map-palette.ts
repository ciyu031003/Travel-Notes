/**
 * 地图专用色板（AMap overlay 只吃字面色值）
 * ============================================================================
 * · 天数色与 §4.5 的暖色 8 色一致，亮/暗各一套；
 * · 仅用于 SDK 覆盖物（折线、编号点、天数胶囊），DOM 仍走 --m-* token；
 * · 组件里不要直接写 hex（design-token 门禁），统一从这里取。
 */

export interface MapDayColor {
  light: string
  dark: string
}

export const MAP_DAY_COLORS: readonly MapDayColor[] = Object.freeze([
  { light: '#B83F63', dark: '#FFB3C7' }, // D1 主色
  { light: '#C96A35', dark: '#F0A574' }, // D2 赤陶
  { light: '#A9822A', dark: '#D9BE6A' }, // D3 琥珀
  { light: '#5F8A45', dark: '#9DC27F' }, // D4 橄榄
  { light: '#2F8D80', dark: '#6FC4B6' }, // D5 松绿
  { light: '#3D6FA8', dark: '#8AB4E0' }, // D6 湖蓝
  { light: '#6D5FA8', dark: '#B0A2E0' }, // D7 靛紫
  { light: '#96527E', dark: '#CE9CBB' }, // D8 藕荷
])

/** 第 N 天（0 基）的颜色；越界循环，空值回退 D1 */
export function dayColor(dayIndex: number | null | undefined, dark = false): string {
  const index = typeof dayIndex === 'number' && Number.isFinite(dayIndex) ? Math.trunc(dayIndex) : 0
  const safe = ((index % MAP_DAY_COLORS.length) + MAP_DAY_COLORS.length) % MAP_DAY_COLORS.length
  return dark ? MAP_DAY_COLORS[safe].dark : MAP_DAY_COLORS[safe].light
}

/** 距离文案（图面胶囊用）：<10km 一位小数，其余取整 */
export function formatDayKm(km: number | null | undefined): string {
  if (typeof km !== 'number' || !Number.isFinite(km) || km <= 0) return ''
  return (km < 10 ? km.toFixed(1) : String(Math.round(km))) + 'km'
}
