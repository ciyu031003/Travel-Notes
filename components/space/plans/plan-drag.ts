/**
 * 时间轴拖拽排序的纯计算（不碰 DOM，便于单测）。
 *
 * 为什么单独一层：拖拽的「手感」依赖 DOM 测量（指针坐标 / 卡片矩形 / 长按计时），
 * 但「指针落在第几个插入位」「移动后新的顺序」是可以脱离浏览器验证的纯函数。
 * 组件只负责把测量结果喂进来，规则集中在这里，单测覆盖边界（列表首尾、空列表、越界）。
 */

/** 参与插入位计算的卡片矩形（DOMRect 的最小子集） */
export interface DropRect {
  top: number
  height: number
}

/** 长按判定：手指按住不动超过这个时长才进入拖拽（避免和页面滚动/点击打架） */
export const DRAG_LONG_PRESS_MS = 280
/** 长按期间允许的抖动（超过就当作滚动，取消拖拽） */
export const DRAG_HOLD_SLOP_PX = 8
/** 鼠标拖动：移动超过这个距离就进入拖拽（不用等长按） */
export const DRAG_MOUSE_SLOP_PX = 4
/** 切天滑动阈值：横向位移超过它才算「翻一天」 */
export const DAY_SWIPE_THRESHOLD_PX = 56
/** 切天方向锁：横向位移至少是纵向的这么多倍，避免和纵向滚动抢手势 */
export const DAY_SWIPE_RATIO = 1.4

/** 插入位置夹取到 [0, length]（length = 列表长度，等于「放到末尾」） */
export function clampInsertIndex(index: number, length: number): number {
  if (!Number.isFinite(index)) return 0
  const max = Math.max(0, Math.trunc(length))
  return Math.max(0, Math.min(max, Math.trunc(index)))
}

/**
 * 指针 Y 坐标 → 插入位置。
 *
 * rects 必须是**被拖动块之外**的卡片，按视觉顺序排列（同一天的 sortOrder）。
 * 规则：卡片中线在指针上方 → 插到它后面；否则插到它前面。
 * 返回 0..rects.length（等于长度时表示放到这一天最末尾）。
 */
export function insertIndexFromRects(rects: ReadonlyArray<DropRect>, clientY: number): number {
  let index = 0
  for (const rect of rects) {
    const middle = rect.top + rect.height / 2
    if (clientY > middle) index += 1
  }
  return clampInsertIndex(index, rects.length)
}

/** 长按期间是否应该取消（抖动超过阈值 = 用户在滚页面） */
export function shouldCancelHold(dx: number, dy: number, slop: number = DRAG_HOLD_SLOP_PX): boolean {
  return Math.hypot(dx, dy) > slop
}

/** 是否已经达到进入拖拽的条件：鼠标看位移，触摸看长按计时 */
export function isDragActivated(options: {
  pointerType: string
  movedPx: number
  heldMs: number
  mouseSlop?: number
  holdMs?: number
}): boolean {
  if (options.pointerType === 'mouse') {
    return options.movedPx >= (options.mouseSlop ?? DRAG_MOUSE_SLOP_PX)
  }
  return options.heldMs >= (options.holdMs ?? DRAG_LONG_PRESS_MS)
}

/**
 * 把 itemId 移到 index 后的新顺序（index 是**移除自己之后**的插入位）。
 * 用于乐观更新：先算出目标顺序，再逐块写 sortOrder，失败时整体回滚。
 */
export function orderedIdsAfterMove(ids: ReadonlyArray<number>, itemId: number, index: number): number[] {
  const rest = ids.filter((id) => id !== itemId)
  const target = clampInsertIndex(index, rest.length)
  rest.splice(target, 0, itemId)
  return rest
}

/** 上/下移动一个位置（键盘可达）：返回新 index，越界原样返回 */
export function stepIndex(index: number, direction: -1 | 1, length: number): number {
  const next = index + direction
  if (next < 0 || next >= length) return index
  return next
}

/** 相邻的一天（左右键换天用）：越界返回 null */
export function adjacentDayIndex(index: number, direction: -1 | 1, length: number): number | null {
  const next = index + direction
  return next >= 0 && next < length ? next : null
}

export type SwipeDirection = 'prev' | 'next' | 'none'

/**
 * 横向滑动 → 切天方向。
 *
 * 方向锁：横向位移必须超过阈值、且明显大于纵向位移；否则当作纵向滚动/点击。
 * 返回 'next' 表示「向左划」（手指往左，看下一天），'prev' 表示「向右划」。
 */
export function swipeDirection(dx: number, dy: number): SwipeDirection {
  if (Math.abs(dx) < DAY_SWIPE_THRESHOLD_PX) return 'none'
  if (Math.abs(dx) < Math.abs(dy) * DAY_SWIPE_RATIO) return 'none'
  return dx < 0 ? 'next' : 'prev'
}
