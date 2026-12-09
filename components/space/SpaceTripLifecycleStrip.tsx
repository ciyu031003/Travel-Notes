'use client'

import Link from 'next/link'
import { CalendarDays, Plane } from '@/lib/mobile/icon-system'
import { Icon } from '@/components/mobile/Icon'
import { tripPhaseOf, toYmd, ymdDiff, ymdInTimeZone } from '@/lib/modules/trips/trip-phase'
import { spacePlanDetailHref, type SpacePlan } from './plans/plan-types'

/**
 * 空间详情顶部的「即将出发 / 进行中」条（V3 P1）。
 * 计划数据来自 useSpacePlans 的共享快照，不额外请求。
 */
export function SpaceTripLifecycleStrip({ plans, spaceSlug }: { plans: SpacePlan[]; spaceSlug: string }) {
  const now = new Date()
  const rows = plans
    .map((plan) => {
      const timezone = typeof plan.planMeta?.timezone === 'string' ? plan.planMeta.timezone : 'Asia/Shanghai'
      const phase = tripPhaseOf(
        {
          planStatus: plan.status,
          startDate: plan.startDate,
          endDate: plan.endDate,
          timezone,
        },
        now,
      )
      const start = toYmd(plan.startDate)
      const end = toYmd(plan.endDate) || start
      if (!start || !end || (phase !== 'UPCOMING' && phase !== 'ONGOING')) return null
      const today = ymdInTimeZone(now, timezone)
      return {
        plan,
        phase,
        dayIndex: Math.max(1, ymdDiff(start, today) + 1),
        daysToStart: ymdDiff(today, start),
        totalDays: ymdDiff(start, end) + 1,
      }
    })
    .filter((row): row is NonNullable<typeof row> => row != null)
    .sort((a, b) => (a.phase === b.phase ? 0 : a.phase === 'ONGOING' ? -1 : 1))

  if (rows.length === 0) return null

  return (
    <section className="-mt-1 mb-1">
      <div className="-mx-5 flex gap-2.5 overflow-x-auto px-5 pb-1 md:-mx-8 md:px-8">
        {rows.map(({ plan, phase, dayIndex, daysToStart, totalDays }) => (
          <Link
            key={plan.id}
            href={spacePlanDetailHref(spaceSlug, plan.id)}
            className="m-pressable flex min-w-[220px] flex-none items-center gap-2.5 rounded-[var(--m-radius-card)] border border-[var(--m-line)] bg-[var(--m-surface-solid)] px-3.5 py-2.5"
          >
            <span className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-[var(--ui-space-accent-soft)] text-[var(--ui-space-accent-strong)]">
              <Icon icon={phase === 'ONGOING' ? Plane : CalendarDays} size="sm" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold text-[var(--m-text)]">{plan.title}</span>
              <span className="block text-[11px] text-[var(--m-muted)]">
                {phase === 'ONGOING'
                  ? '进行中 · 第 ' + dayIndex + '/' + totalDays + ' 天'
                  : (daysToStart <= 0 ? '今天出发' : daysToStart + ' 天后出发') + ' · ' + totalDays + ' 天'}
              </span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  )
}
