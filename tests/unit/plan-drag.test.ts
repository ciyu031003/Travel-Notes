/**
 * O2 拖拽排序 / 左右滑切天的纯计算单测。
 *
 * 这些函数是「手感规则」的唯一事实源：组件只负责测量 DOM 与派发事件，
 * 插入位、越界夹取、方向锁、长按/鼠标阈值都在这里被钉住。
 */
import { describe, it, expect } from 'vitest'
import {
  DRAG_LONG_PRESS_MS,
  adjacentDayIndex,
  clampInsertIndex,
  insertIndexFromRects,
  isDragActivated,
  orderedIdsAfterMove,
  shouldCancelHold,
  stepIndex,
  swipeDirection,
} from '@/components/space/plans/plan-drag'

// 三张 60px 高、间距 10px 的卡片（top: 100 / 170 / 240）
const rects = [
  { top: 100, height: 60 },
  { top: 170, height: 60 },
  { top: 240, height: 60 },
]

describe('拖拽落点：指针 Y → 插入位置', () => {
  it('在列表上方 → 0；逐张卡片中线之后依次 +1；在列表下方 → 末尾', () => {
    expect(insertIndexFromRects(rects, 80)).toBe(0)
    expect(insertIndexFromRects(rects, 120)).toBe(0) // 第一张中线 130 之前
    expect(insertIndexFromRects(rects, 140)).toBe(1) // 越过第一张中线
    expect(insertIndexFromRects(rects, 205)).toBe(2) // 越过第二张中线（200）
    expect(insertIndexFromRects(rects, 400)).toBe(3) // 末尾
  })

  it('空列表（这一天只有被拖的块）→ 0', () => {
    expect(insertIndexFromRects([], 123)).toBe(0)
  })

  it('插入位夹取到 [0, length]，异常数字不炸', () => {
    expect(clampInsertIndex(-5, 3)).toBe(0)
    expect(clampInsertIndex(9, 3)).toBe(3)
    expect(clampInsertIndex(2.7, 3)).toBe(2)
    expect(clampInsertIndex(Number.NaN, 3)).toBe(0)
  })
})

describe('移动后的顺序（乐观更新 / 键盘移动共用）', () => {
  it('往下挪、往上挪、挪到末尾都不丢块', () => {
    expect(orderedIdsAfterMove([1, 2, 3], 1, 2)).toEqual([2, 3, 1])
    expect(orderedIdsAfterMove([1, 2, 3], 3, 0)).toEqual([3, 1, 2])
    expect(orderedIdsAfterMove([1, 2, 3], 2, 9)).toEqual([1, 3, 2])
    expect(orderedIdsAfterMove([1, 2, 3], 2, 1)).toEqual([1, 2, 3])
  })

  it('键盘上移/下移在边界处不动（不循环）', () => {
    expect(stepIndex(0, -1, 3)).toBe(0)
    expect(stepIndex(2, 1, 3)).toBe(2)
    expect(stepIndex(1, -1, 3)).toBe(0)
    expect(stepIndex(1, 1, 3)).toBe(2)
  })

  it('左右键换天：相邻天存在才返回索引', () => {
    expect(adjacentDayIndex(0, -1, 3)).toBeNull()
    expect(adjacentDayIndex(2, 1, 3)).toBeNull()
    expect(adjacentDayIndex(1, 1, 3)).toBe(2)
    expect(adjacentDayIndex(1, -1, 3)).toBe(0)
  })
})

describe('左右滑动切天：阈值 + 方向锁', () => {
  it('横向够长、且明显大于纵向 → 左滑下一天 / 右滑上一天', () => {
    expect(swipeDirection(-80, 10)).toBe('next')
    expect(swipeDirection(80, 10)).toBe('prev')
  })

  it('位移不够 / 纵向占优 → 不翻页（让浏览器滚页面）', () => {
    expect(swipeDirection(-40, 4)).toBe('none')
    expect(swipeDirection(-80, 90)).toBe('none')
    expect(swipeDirection(0, -120)).toBe('none')
  })
})

describe('拖拽激活条件', () => {
  it('鼠标移动 4px 即可拖；触摸要长按 280ms', () => {
    expect(isDragActivated({ pointerType: 'mouse', movedPx: 3, heldMs: 0 })).toBe(false)
    expect(isDragActivated({ pointerType: 'mouse', movedPx: 4, heldMs: 0 })).toBe(true)
    expect(isDragActivated({ pointerType: 'touch', movedPx: 0, heldMs: DRAG_LONG_PRESS_MS - 1 })).toBe(false)
    expect(isDragActivated({ pointerType: 'touch', movedPx: 0, heldMs: DRAG_LONG_PRESS_MS })).toBe(true)
  })

  it('长按容差：抖动超过 8px 视为滚动，取消拖拽候选', () => {
    expect(shouldCancelHold(3, 3)).toBe(false)
    expect(shouldCancelHold(9, 0)).toBe(true)
  })
})
