'use client'

/**
 * 天内容区「左右滑动切天」。
 *
 * 为什么不监听 touchstart/touchend：需要区分「横滑翻页」和「纵向滚动」，
 * 只有看得到完整的按下→移动→抬起轨迹才能做方向锁；Pointer Events 同时覆盖触摸与鼠标，
 * 桌面端也能用触控板/鼠标拖一下（对可访问性无副作用）。
 *
 * 方向锁：横向位移 ≥ 56px 且明显大于纵向（1.4 倍）才算翻页，
 * 否则交给浏览器做纵向滚动（容器上 touch-action: pan-y，纵向原生滚动不被拦截）。
 *
 * 与拖拽排序互斥：拖拽期间 body[data-plan-dragging=1]，此时直接放弃手势；
 * 翻页成功后吞掉紧随的 click，避免「滑完顺手点开了某一块」。
 */
import { useCallback, useRef } from 'react'
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import { DAY_SWIPE_RATIO, swipeDirection, type SwipeDirection } from './plan-drag'

const DRAG_ATTR = 'planDragging'

function planDragging(): boolean {
  return typeof document !== 'undefined' && document.body.dataset[DRAG_ATTR] === '1'
}

export function useDaySwipe({
  enabled,
  onSwipe,
}: {
  enabled: boolean
  onSwipe: (direction: Exclude<SwipeDirection, 'none'>) => void
}) {
  const pressRef = useRef<{ pointerId: number; x: number; y: number; horizontal: boolean } | null>(null)
  const suppressClickRef = useRef(false)

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (!enabled || planDragging()) return
      if (event.pointerType === 'mouse' && event.button !== 0) return
      pressRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, horizontal: false }
    },
    [enabled],
  )

  const onPointerMove = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const press = pressRef.current
    if (!press || press.pointerId !== event.pointerId) return
    if (planDragging()) {
      pressRef.current = null
      return
    }
    const dx = event.clientX - press.x
    const dy = event.clientY - press.y
    if (!press.horizontal && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * DAY_SWIPE_RATIO) {
      press.horizontal = true
    }
  }, [])

  const finish = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const press = pressRef.current
      pressRef.current = null
      if (!press || press.pointerId !== event.pointerId) return
      if (planDragging()) return
      const direction = swipeDirection(event.clientX - press.x, event.clientY - press.y)
      if (direction === 'none') return
      suppressClickRef.current = true
      window.setTimeout(() => {
        suppressClickRef.current = false
      }, 0)
      onSwipe(direction)
    },
    [onSwipe],
  )

  const onPointerCancel = useCallback(() => {
    pressRef.current = null
  }, [])

  /** 滑动后吞掉这一次 click（编辑器/勾选不要被顺手触发） */
  const onClickCapture = useCallback((event: ReactMouseEvent<HTMLElement>) => {
    if (!suppressClickRef.current) return
    suppressClickRef.current = false
    event.preventDefault()
    event.stopPropagation()
  }, [])

  return { onPointerDown, onPointerMove, onPointerUp: finish, onPointerCancel, onClickCapture }
}
