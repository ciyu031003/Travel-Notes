/**
 * 动效原语共用的纯函数（无 DOM / 无 React / 无副作用）
 * ============================================================================
 * 单独成 .ts 的目的：
 *   · 组件里只保留「事件 → 状态」的胶水代码，几何/缓动全部可被单测覆盖
 *     （tests/unit/motion-bits.test.ts，环境是 node，不拉 jsdom）；
 *   · 倾斜、数字滚动、堆叠层级的"手感参数"集中在这里，调参不用翻 6 个组件。
 *
 * 约定：
 *   · 所有角度单位为「度」，位移单位为 px；
 *   · 入参越界一律 clamp，绝不返回 NaN / Infinity（rAF 里 NaN 会静默锁死 CSS 变量）。
 */

/**
 * 把 value 夹到 [min, max]。
 * NaN 回落到 min（避免 NaN 污染 CSS 变量）；±Infinity 按大小落到 max/min。
 */
export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min
  return value < min ? min : value > max ? max : value
}

/** 抹掉 -0（对 CSS 无影响，但让断言/快照稳定） */
function normalizeZero(value: number): number {
  return value === 0 ? 0 : value
}

/** 线性插值（t 不裁剪，调用方自己保证 0..1） */
export function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t
}

/**
 * easeOutCubic：快起慢收。
 * 和 --motion-ease-out（cubic-bezier(.22,1,.36,1)）观感同族，
 * 供 rAF 里的数字插值使用（CSS 缓动拿不到中间值）。
 */
export function easeOutCubic(t: number): number {
  const p = clamp(t, 0, 1)
  return 1 - Math.pow(1 - p, 3)
}

export type TiltAngles = {
  /** rotateX：上下倾斜（指针在上方时为负，卡片朝上"点头"） */
  rx: number
  /** rotateY：左右倾斜（指针在右侧时为正） */
  ry: number
}

/**
 * 指针位置 → 倾斜角。
 * 以元素左上角为原点：x/y 为指针在元素内的像素坐标，width/height 为元素尺寸。
 * 中心 (50%, 50%) → 0°；四角 → ±maxTilt（严格 clamp，不会溢出）。
 */
export function tiltFromPointer(input: {
  x: number
  y: number
  width: number
  height: number
  /** 主倾角上限（度），默认 6；同时作为 rotateX 上限 */
  maxTilt?: number
  /** rotateY 单独上限（度），缺省与 maxTilt 相同 */
  maxTiltY?: number
}): TiltAngles {
  const maxTilt = Math.max(0, input.maxTilt ?? 6)
  const maxTiltY = Math.max(0, input.maxTiltY ?? maxTilt)
  if (!(input.width > 0) || !(input.height > 0)) return { rx: 0, ry: 0 }
  const nx = clamp((input.x / input.width) * 2 - 1, -1, 1)
  const ny = clamp((input.y / input.height) * 2 - 1, -1, 1)
  // 归一化后 0 会带出 -0（Object.is(-0, 0) === false），写进 CSS 变量虽然无害，
  // 但会让「中心 = 0°」的断言和快照出现 -0/-0deg，因此统一抹成 0
  return { rx: normalizeZero(-ny * maxTilt), ry: normalizeZero(nx * maxTiltY) }
}

/**
 * 数字滚动在 progress（0..1）处的显示值：内部带 easeOutCubic。
 * countValueAt(0, 100, 0) === 0、countValueAt(0, 100, 1) === 100，
 * 且 progress=0.5 时已经走过一大半（ease-out 的视觉特征）。
 */
export function countValueAt(from: number, to: number, progress: number): number {
  return lerp(from, to, easeOutCubic(progress))
}

export type StackLayerLayout = {
  /** 相对最上层的纵向偏移（px），越深越靠下 */
  offsetY: number
  /** 旋转角（度），左右交替 */
  rotate: number
  /** 缩放，越深越小 */
  scale: number
  /** z-index，最上层最大 */
  zIndex: number
}

/** 堆叠卡层级参数：3 层内 ±3°、每层 8px、缩放递减 4.5% */
export function stackLayerLayout(depth: number, maxVisible = 3): StackLayerLayout {
  const d = Math.max(0, Math.round(Number.isFinite(depth) ? depth : 0))
  const total = Math.max(1, maxVisible)
  if (d === 0) return { offsetY: 0, rotate: 0, scale: 1, zIndex: total }
  return {
    offsetY: d * 8,
    rotate: d % 2 === 1 ? -3 : 3,
    scale: clamp(1 - d * 0.045, 0.8, 1),
    zIndex: Math.max(1, total - d),
  }
}
