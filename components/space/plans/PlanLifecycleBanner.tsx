'use client'

import Link from 'next/link'
import { ArrowRight, CalendarDays, Plane, Sparkles } from '@/lib/mobile/icon-system'
import { Icon } from '@/components/mobile/Icon'
import { tripPhaseOf, toYmd, ymdDiff, ymdInTimeZone } from '@/lib/modules/trips/trip-phase'
import type { PlanRecord } from '@/lib/client/plan-collab-types'

/**
 * 计划页的生命周期条（V3 P0）：
 * 已敲定倒计时 / 进行中去记录 / 结束后去收尾 / 已完成看记录。
 * 只做展示与跳转，不在这里改状态（状态由服务端/ cron 推进）。
 */
export function PlanLifecycleBanner({ plan }: { plan: PlanRecord }) {
  const start = toYmd(plan.startDate)
  const end = toYmd(plan.endDate) || start
  if (!start || !end) return null

  const timezone = typeof plan.planMeta?.timezone === 'string' ? plan.planMeta.timezone : 'Asia/Shanghai'
  const today = ymdInTimeZone(new Date(), timezone)
  const phase = tripPhaseOf(
    {
      planStatus: plan.status,
      startDate: plan.startDate,
      endDate: plan.endDate,
      convertedTravelId: plan.convertedTravelId,
      timezone,
    },
    new Date(),
  )
  const travelHref = plan.convertedTravelSlug ? '/travel/' + encodeURIComponent(plan.convertedTravelSlug) : null
  const dayIndex = Math.max(1, ymdDiff(start, today) + 1)
  const daysToStart = ymdDiff(today, start)

  if (phase === 'PLANNING' || phase === 'CONFIRMED') {
    if (phase === 'PLANNING') return null
    return (
      <div className="mt-3 flex items-center gap-2 rounded-[var(--m-radius-card)] border border-[var(--m-line)] bg-[var(--m-surface-solid)] px-3.5 py-2.5">
        <Icon icon={CalendarDays} size="sm" className="text-[var(--ui-space-accent-strong)]" />
        <p className="min-w-0 flex-1 text-[12px] leading-[17px] text-[var(--m-muted)]">
          已敲定 · <span className="font-semibold text-[var(--m-text)]">{daysToStart} 天后出发</span>
          {plan.status === 'CONFIRMED' ? '，出发提醒已开启' : ''}
        </p>
      </div>
    )
  }

  if (phase === 'UPCOMING') {
    return (
      <div className="mt-3 flex items-center gap-2 rounded-[var(--m-radius-card)] border border-[var(--m-line)] bg-[var(--m-tone-sun-bg)] px-3.5 py-2.5">
        <Icon icon={Plane} size="sm" className="text-[var(--m-tone-sun-fg)]" />
        <p className="min-w-0 flex-1 text-[12px] leading-[17px] text-[var(--m-muted)]">
          {daysToStart <= 0 ? '今天出发' : daysToStart + ' 天后出发'} · 提醒已开启，出发前 2 天会通知你
        </p>
      </div>
    )
  }

  if (phase === 'ONGOING') {
    return (
      <div className="mt-3 flex items-center gap-2 rounded-[var(--m-radius-card)] border border-[var(--ui-space-accent)] bg-[var(--ui-space-accent-soft)] px-3.5 py-2.5">
        <Icon icon={Plane} size="sm" className="text-[var(--ui-space-accent-strong)]" />
        <p className="min-w-0 flex-1 text-[12px] leading-[17px] text-[var(--ui-space-accent-text)]">
          旅程进行中 · 第 {dayIndex} 天。照片、花销、感受都可以随手记。
        </p>
        {travelHref ? (
          <Link href={travelHref} className="inline-flex flex-none items-center gap-0.5 text-[12px] font-semibold text-[var(--ui-space-accent-strong)]">
            去记录
            <Icon icon={ArrowRight} size="sm" />
          </Link>
        ) : (
          <span className="flex-none text-[11px] text-[var(--m-faint)]">正在建立记录…</span>
        )}
      </div>
    )
  }

  if (phase === 'WRAP_UP') {
    return (
      <div className="mt-3 flex items-center gap-2 rounded-[var(--m-radius-card)] border border-[var(--m-line)] bg-[var(--m-surface-solid)] px-3.5 py-2.5">
        <Icon icon={Sparkles} size="sm" className="text-[var(--ui-space-accent-strong)]" />
        <p className="min-w-0 flex-1 text-[12px] leading-[17px] text-[var(--m-muted)]">
          旅程已结束，补照片和感受后可以收尾、公开。
        </p>
        {travelHref ? (
          <Link href={travelHref} className="inline-flex flex-none items-center gap-0.5 text-[12px] font-semibold text-[var(--ui-space-accent-strong)]">
            去收尾
            <Icon icon={ArrowRight} size="sm" />
          </Link>
        ) : null}
      </div>
    )
  }

  return (
    <div className="mt-3 flex items-center gap-2 rounded-[var(--m-radius-card)] border border-[var(--m-line)] bg-[var(--m-surface-solid)] px-3.5 py-2.5">
      <Icon icon={Sparkles} size="sm" className="text-[var(--ui-space-accent-strong)]" />
      <p className="min-w-0 flex-1 text-[12px] leading-[17px] text-[var(--m-muted)]">这段旅程已完成。</p>
      {travelHref ? (
        <Link href={travelHref} className="inline-flex flex-none items-center gap-0.5 text-[12px] font-semibold text-[var(--ui-space-accent-strong)]">
          看记录
          <Icon icon={ArrowRight} size="sm" />
        </Link>
      ) : null}
    </div>
  )
}
