'use client'

/**
 * 「快速添加」面板（底部抽屉）：时间段 × 模板，一次点击落一块。
 *
 * 为什么不是先弹空块再让用户填：手机上的真实场景是「刚吃完饭，顺手记一笔」，
 * 空块要连点三次（加一项 → 选类型 → 填时间）才成形。这里把四个高频时间段
 * （上午/中午/下午/晚上）与 5 个模板（交通/餐饮/景点/住宿/自由活动）平铺出来，
 * 默认时间段按当天已有行程自动推断，点一下 = 按**当天日期**预填起止时间、
 * 写进 REST + Y.Doc，然后直接把编辑器打开继续补细节。
 */
import { useEffect, useRef, useState } from 'react'
import { BottomSheet } from '@/components/mobile/BottomSheet'
import { IconBadge } from '@/components/mobile/IconBadge'
import type { PlanDayRow, PlanItemRow } from '@/lib/client/plan-collab-types'
import { PLAN_ITEM_KIND_ICON, PLAN_ITEM_KIND_TONE, dayDateLabel } from './plan-itinerary-meta'
import {
  QUICK_ADD_PERIODS,
  QUICK_ADD_TEMPLATES,
  defaultQuickAddPeriod,
  quickAddPeriodOf,
  quickAddWindow,
  wallClockText,
  type QuickAddPeriodKey,
  type QuickAddTemplate,
  type QuickAddWindow,
} from './plan-quick-add'

export interface QuickAddSubmission {
  template: QuickAddTemplate
  period: QuickAddPeriodKey
  startAt: string | null
  endAt: string | null
}

function windowLabel(win: QuickAddWindow): string {
  if (!win.startAt || !win.endAt) return '日期待定'
  return win.startAt.slice(11, 16) + '–' + win.endAt.slice(11, 16)
}

export function PlanQuickAddSheet({
  open,
  day,
  items,
  busy,
  onClose,
  onCreate,
}: {
  open: boolean
  day: PlanDayRow | null
  items: ReadonlyArray<PlanItemRow>
  busy: boolean
  onClose: () => void
  onCreate: (submission: QuickAddSubmission) => void
}) {
  const [period, setPeriod] = useState<QuickAddPeriodKey>('MORNING')
  // items 会在协同/轮询时变化；只在「打开面板 / 换一天」时重新推断默认时间段，
  // 面板开着时远端更新不应该把用户已经选好的时间段重置掉。
  const itemsRef = useRef(items)
  itemsRef.current = items

  useEffect(() => {
    if (!open) return
    setPeriod(defaultQuickAddPeriod(itemsRef.current))
  }, [open, day?.id])

  const current = quickAddPeriodOf(period)
  const dateLabel = dayDateLabel(day?.date ?? null)

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={'快速添加' + (day ? ' · ' + (dateLabel || '这一天') : '')}
    >
      <div className="plan-quick-add">
        <p className="plan-quick-add-lead">选一个时间段，再点模板：会自动填好当天的时间，并打开编辑器继续补细节。</p>

        <div className="plan-quick-add-periods" role="group" aria-label="时间段">
          {QUICK_ADD_PERIODS.map((option) => {
            const selected = option.key === period
            return (
              <button
                key={option.key}
                type="button"
                className="plan-quick-add-period"
                aria-pressed={selected}
                onClick={() => setPeriod(option.key)}
              >
                <span className="plan-quick-add-period-label">{option.label}</span>
                <span className="plan-quick-add-period-time">
                  {wallClockText(option.startHour * 60 + option.startMinute)}
                </span>
              </button>
            )
          })}
        </div>

        <ul className="plan-quick-add-list">
          {QUICK_ADD_TEMPLATES.map((template) => {
            const win = quickAddWindow(day?.date ?? null, current, template)
            return (
              <li key={template.id}>
                <button
                  type="button"
                  className="plan-quick-add-item"
                  disabled={busy}
                  onClick={() => onCreate({ template, period: current.key, startAt: win.startAt, endAt: win.endAt })}
                >
                  <IconBadge icon={PLAN_ITEM_KIND_ICON[template.kind]} tone={PLAN_ITEM_KIND_TONE[template.kind]} size="sm" />
                  <span className="plan-quick-add-text">
                    <span className="plan-quick-add-label">{template.label}</span>
                    <span className="plan-quick-add-hint">{template.hint}</span>
                  </span>
                  <span className="plan-quick-add-time">{windowLabel(win)}</span>
                </button>
              </li>
            )
          })}
        </ul>

        <p className="plan-quick-add-foot">
          {busy ? '正在添加…' : '添加后会直接打开编辑器，可以把标题、地点、花销补全；其他人会实时看到。'}
        </p>
      </div>
    </BottomSheet>
  )
}

export default PlanQuickAddSheet
