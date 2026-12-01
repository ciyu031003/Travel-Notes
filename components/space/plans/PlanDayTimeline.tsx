'use client'

/**
 * 时间轴上的一块（SpacePlanItem 卡片）+ 一天的列表容器。
 *
 * 只订阅自己这一块（usePlanItem）—— 别人改另一块/另一个字时这张卡不重渲染。
 * 右上角显示「谁正在编辑这一块」的彩色点（awareness.editingItemId），
 * 未填满的块用虚线 + 「填内容」CTA（任务 §4）。
 *
 * O2 新增（拖拽排序，见 use-timeline-drag）：
 *   · 卡片左侧抓手 / 长按整张卡 → 拖动重排；拖动期间原位置留虚位、目标位置出现落点线；
 *   · 拖到底部「落点条」的某一天 → 跨天移动（不切换当前天，不抢左右滑切天的手势）；
 *   · 键盘可达：抓手聚焦后 ↑↓ 同一日内上下移动，←→ 移到相邻天的末尾；
 *   · 所有移动都走 store.moveItem（乐观更新 + 失败回滚 + 409 提示），
 *     reduce-motion 下没有位移动画（CSS 里统一处理）。
 */
import { useCallback, useState } from 'react'
import { createPortal } from 'react-dom'
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from 'react'
import { Checkbox } from '@/components/mobile/Checkbox'
import { Icon } from '@/components/mobile/Icon'
import { IconBadge } from '@/components/mobile/IconBadge'
import { toast } from '@/lib/mobile/toast-store'
import { GripVertical, Plus } from '@/lib/mobile/icon-system'
import { isItemFilled, PlanStoreError } from '@/lib/client/plan-collab-store'
import type { PlanDayRow, PlanItemRow } from '@/lib/client/plan-collab-types'
import { usePlanItem, usePlanPeers, usePlanStore } from './plan-collab-context'
import {
  PLAN_ITEM_KIND_ICON,
  PLAN_ITEM_KIND_LABEL,
  PLAN_ITEM_KIND_TONE,
  dayDateLabel,
  moneyLabel,
  planItemKindOf,
  wallTimeLabel,
} from './plan-itinerary-meta'
import { planItemTicketSummary } from '@/lib/modules/space/plan-item-detail.types'
import { errorMessageOf } from './plan-types'
import { adjacentDayIndex } from './plan-drag'
import { useTimelineDrag } from './use-timeline-drag'

interface CardDragProps {
  onCardPointerDown: (event: ReactPointerEvent<HTMLLIElement>) => void
  onHandlePointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => void
  onHandleKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => void
}

export function PlanItemCard({
  itemId,
  canEdit,
  onOpen,
  drag,
}: {
  itemId: number
  canEdit: boolean
  onOpen: (itemId: number) => void
  drag?: CardDragProps
}) {
  const item = usePlanItem(itemId)
  const store = usePlanStore()
  const peers = usePlanPeers()
  if (!item) return null

  const kind = planItemKindOf(item.kind)
  const filled = isItemFilled(item)
  const editors = peers.filter((peer) => peer.editingItemId === itemId)
  const time = wallTimeLabel(item.startAt)
  const endTime = wallTimeLabel(item.endAt)
  // 左侧轨道已经显示开始时间，这里只补「到几点 / 地点 / 花销」，避免同一行出现两次 09:00
  // 交通块额外显示票面摘要（航班号/车次 · 站名 · 座位）：用户「填了高铁票」后要一眼看得到
  const ticket = kind === 'TRANSPORT' ? planItemTicketSummary(item.detail) : ''
  const meta = [endTime ? '至 ' + endTime : '', item.place, moneyLabel(item.costCents)].filter(Boolean).join(' · ')
  const title = item.title && item.title !== '待定' ? item.title : '待定'

  const toggle = async (next: boolean) => {
    try {
      await store.toggleItem(itemId)
      if (next) toast.success('已勾掉这一项')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '勾选失败')
    }
  }

  return (
    <li
      id={'plan-block-' + item.id}
      className="plan-block"
      data-plan-block-id={item.id}
      data-kind={kind}
      data-done={item.done ? 'true' : undefined}
      data-filled={filled ? 'true' : 'false'}
      data-editors={editors.length > 0 ? 'true' : undefined}
      onPointerDown={drag?.onCardPointerDown}
    >
      <div className="plan-block-rail" aria-hidden="true">
        <span className="plan-block-time">{time || '待定'}</span>
        <span className="plan-block-node" />
      </div>

      <div className="plan-block-card">
        {canEdit && drag && (
          <button
            type="button"
            className="plan-block-grip"
            data-drag-handle
            aria-label={'调整顺序：' + title + '（上下方向键移动，左右方向键换天）'}
            title="按住拖动排序；键盘 ↑↓ 移动，←→ 换天"
            onPointerDown={drag.onHandlePointerDown}
            onKeyDown={drag.onHandleKeyDown}
          >
            <Icon icon={GripVertical} size="sm" />
          </button>
        )}

        <button
          type="button"
          className="plan-block-open"
          onClick={() => onOpen(itemId)}
          aria-label={'编辑行程块：' + (item.title || '待定')}
        >
          <IconBadge icon={PLAN_ITEM_KIND_ICON[kind]} tone={PLAN_ITEM_KIND_TONE[kind]} size="sm" />
          <span className="plan-block-body">
            <span className="plan-block-title">{title}</span>
            <span className="plan-block-meta">{meta || (filled ? '' : '还没填内容')}</span>
            {ticket && <span className="plan-block-meta">{ticket}</span>}
          </span>
          {!filled && <span className="plan-block-cta">填内容</span>}
        </button>

        <div className="plan-block-actions" data-no-drag>
          <Checkbox
            bare
            checked={item.done}
            disabled={!canEdit}
            onCheckedChange={(next) => void toggle(next)}
            label={item.title || '这一项'}
          />
        </div>

        {editors.length > 0 && (
          <span className="plan-block-editors" aria-live="polite">
            {editors.slice(0, 3).map((peer) => (
              <span
                key={peer.clientId}
                className="plan-block-editor-dot"
                data-slot={peer.user?.slot ?? 0}
                title={(peer.user?.nickname || peer.user?.username || '有人') + '正在编辑这一块'}
              >
                {(peer.user?.nickname || peer.user?.username || '有').slice(0, 1)}
              </span>
            ))}
            <span className="plan-block-editors-label">
              {editors.length === 1
                ? (editors[0].user?.nickname || editors[0].user?.username || '有人') + '正在改'
                : editors.length + ' 人正在改'}
            </span>
          </span>
        )}
      </div>
    </li>
  )
}

/** 时间轴容器（一天的所有块 + 空态 CTA + 拖拽浮层 / 跨天落点条 / 快速添加入口） */
export function PlanDayTimeline({
  items,
  days,
  activeDayId,
  canEdit,
  onOpen,
  onQuickAdd,
  onMoved,
}: {
  items: ReadonlyArray<PlanItemRow>
  days: ReadonlyArray<PlanDayRow>
  activeDayId: number | null
  canEdit: boolean
  onOpen: (itemId: number) => void
  onQuickAdd: () => void
  onMoved: (dayId: number) => void
}) {
  const store = usePlanStore()
  const [announce, setAnnounce] = useState('')

  const moveTo = useCallback(
    async (itemId: number, dayId: number, index?: number) => {
      const item = store.getItem(itemId)
      if (!item) return
      const sameDay = item.dayId === dayId
      let movedTo = 0
      if (sameDay && index != null) {
        const list = store.getDayItems(dayId)
        const fromIndex = list.findIndex((row) => row.id === itemId)
        const target = Math.max(0, Math.min(list.length - 1, Math.trunc(index)))
        if (target === fromIndex) return
        movedTo = target
      }
      try {
        await store.moveItem(itemId, dayId, index)
        if (sameDay) {
          setAnnounce('已移到第 ' + (movedTo + 1) + ' 位')
        } else {
          const position = days.findIndex((day) => day.id === dayId)
          setAnnounce(position >= 0 ? '已移到 Day ' + (position + 1) : '已挪到别的天')
          onMoved(dayId)
        }
      } catch (error) {
        const message =
          error instanceof PlanStoreError && error.status === 409
            ? '这一块刚被别人改过，已还原'
            : errorMessageOf(error, '移动失败，已还原')
        setAnnounce(message)
        toast.error(message)
      }
    },
    [days, onMoved, store],
  )

  const { drag, ghostRef, cardPointerDown, handlePointerDown, shouldSuppressClick } = useTimelineDrag({
    enabled: canEdit,
    items,
    activeDayId,
    onDrop: (itemId, dayId, index) => void moveTo(itemId, dayId, index),
  })

  /**
   * 键盘移动后把焦点还给同一块的抓手。
   *
   * 为什么需要：列表按 sortOrder 重排会让 React 移动 <li> 的 DOM 位置，
   * 浏览器在节点被搬动时会丢掉焦点 —— 不还原的话「按一下 ↑ 就再也按不动了」，
   * 键盘可达等于只做了半套。跨天移动时当前天内容会整体换掉，
   * 所以这里带重试（等 AnimatePresence 把新一天挂上再聚焦）。
   */
  const focusGrip = useCallback((itemId: number) => {
    let attempts = 0
    const tryFocus = () => {
      const el = document.querySelector<HTMLElement>('[data-plan-block-id="' + itemId + '"] .plan-block-grip')
      if (el) {
        el.focus({ preventScroll: false })
        if (document.activeElement === el) return
      }
      attempts += 1
      if (attempts < 20) window.setTimeout(tryFocus, 50)
    }
    window.requestAnimationFrame(() => window.requestAnimationFrame(tryFocus))
  }, [])

  const onHandleKeyDown = (itemId: number) => (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    const item = store.getItem(itemId)
    if (!item) return
    const list = store.getDayItems(item.dayId)
    const index = list.findIndex((row) => row.id === itemId)
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (index > 0) void moveTo(itemId, item.dayId, index - 1).finally(() => focusGrip(itemId))
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (index >= 0 && index < list.length - 1) void moveTo(itemId, item.dayId, index + 1).finally(() => focusGrip(itemId))
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      const dayIndex = days.findIndex((day) => day.id === item.dayId)
      const next = adjacentDayIndex(dayIndex, event.key === 'ArrowLeft' ? -1 : 1, days.length)
      if (next == null) {
        setAnnounce(event.key === 'ArrowLeft' ? '已经是第一天了' : '已经是最后一天了')
        return
      }
      void moveTo(itemId, days[next].id).finally(() => focusGrip(itemId))
    }
  }

  const onListClickCapture = (event: ReactMouseEvent<HTMLUListElement>) => {
    if (!shouldSuppressClick()) return
    // 拖拽刚结束：吞掉紧随的 click，避免顺手打开编辑器
    event.preventDefault()
    event.stopPropagation()
  }

  const dragItem = drag ? store.getItem(drag.itemId) : null
  const draggingId = drag?.itemId ?? null
  const markerIndex = drag && drag.targetDayId === drag.dayId ? drag.dropIndex : null
  const dropDayIndex = drag ? days.findIndex((day) => day.id === drag.targetDayId) : -1

  if (items.length === 0) {
    return (
      <div className="plan-day-empty">
        <p className="plan-day-empty-text">这一天还没有安排。</p>
        {canEdit && (
          <button type="button" className="plan-day-empty-cta" onClick={onQuickAdd}>
            快速添加第一项
          </button>
        )}
      </div>
    )
  }

  let reducedIndex = 0
  const rows: ReactNode[] = []
  for (const item of items) {
    if (item.id === draggingId) {
      rows.push(<li key={'plan-drag-slot-' + item.id} className="plan-block plan-block-slot" aria-hidden="true" />)
      continue
    }
    if (markerIndex === reducedIndex) {
      rows.push(
        <li key={'plan-drop-marker-' + reducedIndex} className="plan-drop-marker" aria-hidden="true">
          <span className="plan-drop-marker-dot" />
        </li>,
      )
    }
    rows.push(
      <PlanItemCard
        key={item.id}
        itemId={item.id}
        canEdit={canEdit}
        onOpen={onOpen}
        drag={{
          onCardPointerDown: cardPointerDown(item.id),
          onHandlePointerDown: handlePointerDown(item.id),
          onHandleKeyDown: onHandleKeyDown(item.id),
        }}
      />,
    )
    reducedIndex += 1
  }
  if (markerIndex === reducedIndex) {
    rows.push(
      <li key="plan-drop-marker-end" className="plan-drop-marker" aria-hidden="true">
        <span className="plan-drop-marker-dot" />
      </li>,
    )
  }

  return (
    <>
      <ul
        className="plan-timeline"
        data-plan-timeline
        onClickCapture={onListClickCapture}
        data-dragging={drag ? 'true' : undefined}
      >
        {rows}
      </ul>

      {canEdit && (
        <button type="button" className="plan-quick-add-trigger" onClick={onQuickAdd} aria-haspopup="dialog">
          <span className="plan-quick-add-plus" aria-hidden="true">
            <Icon icon={Plus} size="sm" />
          </span>
          <span className="plan-quick-add-main">快速添加一项</span>
          <span className="plan-quick-add-hint">交通 / 餐饮 / 景点 / 住宿</span>
        </button>
      )}

      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>

      {drag && dragItem && typeof document !== 'undefined' &&
        createPortal(
          <div
            className="plan-drag-ghost"
            ref={ghostRef}
            style={{ left: drag.rect.left, top: drag.rect.top, width: drag.rect.width }}
            aria-hidden="true"
          >
            <div className="plan-block-card">
              <IconBadge icon={PLAN_ITEM_KIND_ICON[planItemKindOf(dragItem.kind)]} tone={PLAN_ITEM_KIND_TONE[planItemKindOf(dragItem.kind)]} size="sm" />
              <span className="plan-block-body">
                <span className="plan-block-title">{dragItem.title || '待定'}</span>
                <span className="plan-block-meta">
                  {[wallTimeLabel(dragItem.startAt), PLAN_ITEM_KIND_LABEL[planItemKindOf(dragItem.kind)]].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span className="plan-drag-ghost-grip" aria-hidden="true">
                <Icon icon={GripVertical} size="sm" />
              </span>
            </div>
          </div>,
          document.body,
        )}

      {drag && days.length > 1 && typeof document !== 'undefined' &&
        createPortal(
          <div className="plan-drop-bar" role="group" aria-label="拖到其它天">
            <p className="plan-drop-bar-title">
              {drag.targetDayId === drag.dayId
                ? '拖到下面某一天可以跨天移动'
                : '松手移到 Day ' + (dropDayIndex + 1) + (dayDateLabel(days[dropDayIndex]?.date) ? ' · ' + dayDateLabel(days[dropDayIndex]?.date) : '')}
            </p>
            <div className="plan-drop-bar-days">
              {days.map((day, index) => (
                <span
                  key={day.id}
                  className="plan-drop-day"
                  data-drop-day-id={day.id}
                  data-active={drag.targetDayId === day.id ? 'true' : undefined}
                  data-current={drag.dayId === day.id ? 'true' : undefined}
                >
                  <span className="plan-drop-day-index">Day {index + 1}</span>
                  <span className="plan-drop-day-date">{dayDateLabel(day.date) || '未定'}</span>
                </span>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
