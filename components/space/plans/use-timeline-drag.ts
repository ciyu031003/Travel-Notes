'use client'

/**
 * 时间轴块的指针拖拽（长按 / 鼠标 / 跨天）。
 *
 * 为什么不用 HTML5 draggable：移动端 WebView 里原生 drag 事件不生效（iOS 完全不派发），
 * 而「长按拖动排序」是这个页面在手机上的主要操作。这里统一用 Pointer Events：
 *   · 触摸 / 手写笔：按住 280ms 不动进入拖拽（先让页面滚动与点击正常工作）；
 *   · 鼠标：移动 4px 进入拖拽，不用等长按；
 *   · 卡片右侧的抓手按钮：按下立即进入拖拽（明确的排序入口，也方便鼠标用户）。
 *
 * 滚动冲突：进入拖拽后给 window 挂一个非被动 touchmove 监听并 preventDefault，
 * 浏览器就不会把这次手势当成页面滚动（pointercancel 也就不会来打断拖拽）。
 *
 * 落点：同天用卡片矩形中线判断插入位；跨天用底部「落点条」的日期芯片
 * （data-drop-day-id），松手 = 移到那一天末尾。整个过程不切换当前天，
 * 所以不会和「左右滑动切天」抢手势（滑动在拖拽期间被 body 标记禁用）。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { PlanItemRow } from '@/lib/client/plan-collab-types'
import {
  DRAG_HOLD_SLOP_PX,
  DRAG_LONG_PRESS_MS,
  DRAG_MOUSE_SLOP_PX,
  clampInsertIndex,
  insertIndexFromRects,
  shouldCancelHold,
} from './plan-drag'

export interface DragVisual {
  itemId: number
  /** 源天 */
  dayId: number
  /** 当前落点天（默认 = 源天） */
  targetDayId: number
  /** 同天插入位（0..n）；跨天时为 -1，表示追加到目标天末尾 */
  dropIndex: number
  /** 拖动卡片的原始矩形（fixed 浮层定位用） */
  rect: { left: number; top: number; width: number; height: number }
}

interface PressState {
  itemId: number
  pointerId: number
  pointerType: string
  startX: number
  startY: number
  immediate: boolean
  timer: ReturnType<typeof setTimeout> | null
}

interface ActiveDrag {
  itemId: number
  dayId: number
  fromIndex: number
  pointerId: number
  pointerType: string
  startY: number
  rect: { left: number; top: number; width: number; height: number }
  /** 同天其余卡片的矩形（按视觉顺序），插入位以它为准 */
  rects: Array<{ top: number; height: number }>
  targetDayId: number
  dropIndex: number
}

/** 拖拽期间给 body 打的标记：切天滑动等其它手势看到它就主动让路 */
const DRAGGING_ATTR = 'planDragging'

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(target.closest('input, textarea, [contenteditable="true"]'))
}

export function useTimelineDrag({
  enabled,
  items,
  activeDayId,
  onDrop,
}: {
  enabled: boolean
  items: ReadonlyArray<PlanItemRow>
  activeDayId: number | null
  onDrop: (itemId: number, dayId: number, index?: number) => void
}) {
  const [drag, setDrag] = useState<DragVisual | null>(null)
  const dragRef = useRef<ActiveDrag | null>(null)
  const pressRef = useRef<PressState | null>(null)
  const ghostRef = useRef<HTMLDivElement | null>(null)
  const disconnectRef = useRef<(() => void) | null>(null)
  const suppressClickRef = useRef(false)
  const itemsRef = useRef(items)
  itemsRef.current = items
  const activeDayRef = useRef(activeDayId)
  activeDayRef.current = activeDayId

  const cleanup = useCallback(() => {
    const press = pressRef.current
    if (press?.timer) clearTimeout(press.timer)
    pressRef.current = null
    dragRef.current = null
    disconnectRef.current?.()
    disconnectRef.current = null
    const body = document.body
    body.classList.remove('is-plan-dragging')
    delete body.dataset[DRAGGING_ATTR]
    document.removeEventListener('touchmove', preventTouchMove, { passive: false } as EventListenerOptions)
  }, [])

  useEffect(() => cleanup, [cleanup])

  /** 进入拖拽：抓取同天其它卡片矩形 + 当前卡片矩形，开始跟手 */
  const activate = useCallback((press: PressState) => {
    if (dragRef.current) return
    const body = document.body
    const nodes = body.querySelectorAll('[data-plan-block-id]')
    const rects: Array<{ top: number; height: number }> = []
    let cardRect: DOMRect | null = null
    for (const node of Array.from(nodes)) {
      const id = Number((node as HTMLElement).dataset.planBlockId)
      const rect = node.getBoundingClientRect()
      if (id === press.itemId) {
        cardRect = rect
        continue
      }
      if (rect.width > 0) rects.push({ top: rect.top, height: rect.height })
    }
    if (!cardRect) return
    const dayId = activeDayRef.current
    if (dayId == null) return
    const fromIndex = Math.max(0, itemsRef.current.findIndex((item) => item.id === press.itemId))
    const active: ActiveDrag = {
      itemId: press.itemId,
      dayId,
      fromIndex,
      pointerId: press.pointerId,
      pointerType: press.pointerType,
      startY: press.startY,
      rect: { left: cardRect.left, top: cardRect.top, width: cardRect.width, height: cardRect.height },
      rects,
      targetDayId: dayId,
      dropIndex: fromIndex,
    }
    dragRef.current = active
    body.classList.add('is-plan-dragging')
    body.dataset[DRAGGING_ATTR] = '1'
    if (press.pointerType !== 'mouse') {
      window.addEventListener('touchmove', preventTouchMove, { passive: false })
    }
    setDrag({
      itemId: active.itemId,
      dayId: active.dayId,
      targetDayId: active.targetDayId,
      dropIndex: active.dropIndex,
      rect: active.rect,
    })
  }, [])

  const finish = useCallback(
    (cancelled: boolean) => {
      const active = dragRef.current
      const hadDrag = Boolean(active)
      if (pressRef.current?.timer) clearTimeout(pressRef.current.timer)
      const up = () => {
        cleanup()
        setDrag(null)
      }
      up()
      if (!hadDrag || !active) return
      // 拖拽结束后紧跟的 click 要吞掉，否则会顺手打开编辑器
      suppressClickRef.current = true
      window.setTimeout(() => {
        suppressClickRef.current = false
      }, 0)
      if (cancelled) return
      if (active.targetDayId !== active.dayId) {
        onDrop(active.itemId, active.targetDayId)
        return
      }
      const index = clampInsertIndex(active.dropIndex, active.rects.length)
      if (index === active.fromIndex) return
      onDrop(active.itemId, active.dayId, index)
    },
    [cleanup, onDrop],
  )

  const updateTarget = useCallback((clientX: number, clientY: number) => {
    const active = dragRef.current
    if (!active) return
    const hit = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(clientX, clientY) : null
    const chip = hit instanceof Element ? hit.closest('[data-drop-day-id]') : null
    let nextDay = active.dayId
    let nextIndex = active.dropIndex
    if (chip) {
      const raw = Number(chip.getAttribute('data-drop-day-id'))
      if (Number.isInteger(raw) && raw > 0) {
        nextDay = raw
        nextIndex = raw === active.dayId ? active.rects.length : -1
      }
    } else if (hit instanceof Element && hit.closest('[data-plan-timeline]')) {
      nextDay = active.dayId
      nextIndex = insertIndexFromRects(active.rects, clientY)
    }
    if (nextDay === active.targetDayId && nextIndex === active.dropIndex) return
    active.targetDayId = nextDay
    active.dropIndex = nextIndex
    setDrag((prev) => (prev ? { ...prev, targetDayId: nextDay, dropIndex: nextIndex } : prev))
  }, [])

  const moveGhost = useCallback((clientY: number) => {
    const active = dragRef.current
    const ghost = ghostRef.current
    if (!active || !ghost) return
    ghost.style.transform = 'translate3d(0, ' + (clientY - active.startY) + 'px, 0)'
  }, [])

  const beginPress = useCallback(
    (itemId: number, event: ReactPointerEvent<HTMLElement>, immediate: boolean) => {
      if (!enabled) return
      if (event.pointerType === 'mouse' && event.button !== 0) return
      if (isEditableTarget(event.target)) return
      if (pressRef.current || dragRef.current) return
      const press: PressState = {
        itemId,
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        startX: event.clientX,
        startY: event.clientY,
        immediate,
        timer: null,
      }
      pressRef.current = press

      const onMove = (moveEvent: PointerEvent) => {
        if (moveEvent.pointerId !== press.pointerId) return
        const active = dragRef.current
        if (active) {
          moveGhost(moveEvent.clientY)
          updateTarget(moveEvent.clientX, moveEvent.clientY)
          return
        }
        const dx = moveEvent.clientX - press.startX
        const dy = moveEvent.clientY - press.startY
        if (press.immediate) {
          activate(press)
          moveGhost(moveEvent.clientY)
          updateTarget(moveEvent.clientX, moveEvent.clientY)
          return
        }
        if (shouldCancelHold(dx, dy, DRAG_HOLD_SLOP_PX)) {
          // 抖动超过容差：用户在滚页面 / 想点击，不进入拖拽
          if (press.timer) clearTimeout(press.timer)
          pressRef.current = null
          disconnectRef.current?.()
          disconnectRef.current = null
          return
        }
        if (press.pointerType === 'mouse' && Math.hypot(dx, dy) >= DRAG_MOUSE_SLOP_PX) {
          activate(press)
          moveGhost(moveEvent.clientY)
          updateTarget(moveEvent.clientX, moveEvent.clientY)
        }
      }
      const onUp = (upEvent: PointerEvent) => {
        if (upEvent.pointerId !== press.pointerId) return
        finish(false)
      }
      const onCancel = (cancelEvent: PointerEvent) => {
        if (cancelEvent.pointerId !== press.pointerId) return
        finish(true)
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onCancel)
      disconnectRef.current = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onCancel)
      }

      if (immediate) {
        activate(press)
      } else {
        press.timer = setTimeout(() => {
          press.timer = null
          if (pressRef.current === press) activate(press)
        }, DRAG_LONG_PRESS_MS)
      }
    },
    [activate, enabled, finish, moveGhost, updateTarget],
  )

  /** 卡片上的「长按拖动」（按钮 / 输入框区域排除） */
  const cardPointerDown = useCallback(
    (itemId: number) => (event: ReactPointerEvent<HTMLElement>) => {
      const target = event.target as HTMLElement
      if (target.closest('[data-no-drag]') || target.closest('[data-drag-handle]')) return
      beginPress(itemId, event, false)
    },
    [beginPress],
  )

  /** 抓手按钮：按下立即拖动 */
  const handlePointerDown = useCallback(
    (itemId: number) => (event: ReactPointerEvent<HTMLElement>) => {
      event.preventDefault()
      event.stopPropagation()
      beginPress(itemId, event, true)
    },
    [beginPress],
  )

  /** 拖拽结束后是否应该吞掉这一次 click（由列表容器的 onClickCapture 读取） */
  const shouldSuppressClick = useCallback(() => {
    if (!suppressClickRef.current) return false
    suppressClickRef.current = false
    return true
  }, [])

  return { drag, ghostRef, cardPointerDown, handlePointerDown, shouldSuppressClick }
}

function preventTouchMove(event: TouchEvent): void {
  if (event.cancelable) event.preventDefault()
}
