'use client'

import Link from 'next/link'
import { motion } from 'motion/react'
import { CalendarDays, ChevronRight, MapPin, Plane, Sparkles } from '@/lib/mobile/icon-system'
import { Icon } from '@/components/mobile/Icon'
import { Pill } from '@/components/mobile/Pills'
import { SpaceAvatarStack, type SpaceMemberPreview } from '../SpaceAvatarStack'
import { SPACE_DUR, SPACE_EASE_OUT } from '../space-motion'
import {
  PLAN_STATUS_ICONS,
  PLAN_STATUS_TONES,
  fmtBudget,
  fmtDateRange,
  planDayCount,
  planProgress,
  planStatusLabelOf,
  spacePlanDetailHref,
  type SpacePlan,
} from './plan-types'

/**
 * 计划卡片（M3 重做）。
 *
 * 信息优先级（从粗到细，一条视线扫完）：
 *   ① 标题 + 状态（这趟到底定没定）
 *   ② 目的地 / 日期（去哪里、什么时候）
 *   ③ 天数 · 已填 x/y 项 · 预算（做到哪一步了）  ← M3 新增：一条进度把"进度"变成可读的
 *   ④ 进度条 + 参与人头像（谁在一起弄）
 *
 * 为什么把这些压在一张卡里而不是再开一个详情：空间详情页的计划区只展示
 * 最近 2–3 个计划，用户在这里要判断的是"要不要点进去接着弄"，
 * 进度与预算就是那个判断依据；藏进详情等于让人挨个点一遍。
 *
 * 交互：整卡是链接，指向 /space/plans?slug=&plan=（静态导出兼容）。
 * 参与人头像**不可单独点**（卡内没有第二层交互），避免<a>里套按钮的语义问题。
 */
export function SpacePlanCard({
  plan,
  spaceSlug,
  members,
}: {
  plan: SpacePlan
  spaceSlug: string
  /** 空间成员（一起规划的人）。列表页没有成员数据时传 undefined → 不渲染头像行 */
  members?: SpaceMemberPreview[]
}) {
  const range = fmtDateRange(plan.startDate, plan.endDate)
  const days = planDayCount(plan.startDate, plan.endDate)
  const progress = planProgress(plan)
  const budget = fmtBudget(plan.budget)
  const converted = plan.convertedTravelId != null
  const hasTasks = plan.taskCount > 0

  return (
    <Link
      href={spacePlanDetailHref(spaceSlug, plan.id)}
      className="space-plan-card m-card-pressable"
    >
      <div className="flex items-start gap-3">
        {/* 状态色：规划中=空间主题色 / 已敲定=日光黄 / 已完成=中性灰。
            色值都在 space.css 的 .space-plan-tile 里，组件只传 data-status。 */}
        <span
          className="space-plan-tile flex h-10 w-10 flex-none items-center justify-center rounded-[12px]"
          data-status={plan.status}
        >
          <Icon icon={PlanIconOf(plan)} size="md" />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="min-w-0 truncate text-[15px] font-semibold leading-5 text-[var(--ui-social-text)]">
              {plan.title}
            </p>
            <Pill
              icon={PLAN_STATUS_ICONS[plan.status]}
              tone={PLAN_STATUS_TONES[plan.status]}
              size="sm"
              className="flex-none"
            >
              {planStatusLabelOf(plan.status)}
            </Pill>
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--ui-social-faint)]">
            {plan.destination && (
              <span className="inline-flex min-w-0 items-center gap-1">
                <Icon icon={MapPin} size="sm" />
                <span className="truncate">{plan.destination}</span>
              </span>
            )}
            {range && (
              <span className="inline-flex items-center gap-1">
                <Icon icon={CalendarDays} size="sm" />
                {range}
              </span>
            )}
          </div>
        </div>

        <span className="mt-2 flex-none text-[var(--ui-social-faint)]">
          <Icon icon={ChevronRight} size="sm" />
        </span>
      </div>

      {/* ③ 一条可读的进度：N 天 · 已填 x/y 项 · 预算；右侧是参与人 */}
      <div className="mt-3">
        <div className="flex items-end justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[11px] tabular-nums text-[var(--ui-social-muted)]">
            {days != null && <span>{days} 天</span>}
            {days != null && hasTasks && <span aria-hidden="true" className="opacity-40">·</span>}
            {hasTasks && (
              <span>
                已填 {plan.taskDoneCount}/{plan.taskCount} 项
              </span>
            )}
            <span aria-hidden="true" className="opacity-40">·</span>
            {budget ? <span>预算 {budget}</span> : <span className="text-[var(--ui-social-faint)]">预算待定</span>}
          </div>
          {members && members.length > 0 ? (
            <span className="flex flex-none items-center gap-1.5">
              <span className="text-[11px] text-[var(--ui-social-faint)]">一起规划</span>
              <SpaceAvatarStack members={members} max={3} size="sm" />
            </span>
          ) : null}
        </div>

        {/* 进度：只动 transform（scaleX），不碰 width —— 勾选一次不会重排整张卡片。
            没有清单时给一条 6px 的空轨道（保持三张卡的基线一致），仍带 aria 语义。 */}
        <div
          className="space-plan-progress mt-1.5"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
          aria-label={hasTasks ? `清单完成 ${progress}%` : '还没有填清单'}
        >
          <motion.span
            className="space-plan-progress-fill"
            initial={{ scaleX: 0 }}
            animate={{ scaleX: progress / 100 }}
            transition={{ duration: SPACE_DUR.slow, ease: SPACE_EASE_OUT }}
          />
        </div>
      </div>

      {converted && (
        <div className="mt-2.5 flex items-center gap-1 text-[11px] text-[var(--ui-space-accent-strong)]">
          <Icon icon={Sparkles} size="sm" />
          已成旅行记录
        </div>
      )}
    </Link>
  )
}

function PlanIconOf(plan: SpacePlan) {
  if (plan.convertedTravelId != null) return Sparkles
  if (plan.destination) return Plane
  return CalendarDays
}

export default SpacePlanCard
