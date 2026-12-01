/**
 * 计划列表 → 概览数字（M3 Bento 总览 / 计划卡共用）。
 *
 * 纯函数、无副作用、不碰 DOM：Bento 的「N 天 · 已填 x/y 项」和计划卡上的
 * 进度条必须用同一套口径，否则同一屏里两个地方会显示不同的百分比。
 * 天数/进度本身仍复用 plan-types 的 planDayCount / planProgress（唯一口径）。
 */
import { planDayCount, planProgress, type SpacePlan } from './plan-types'

export interface PlanHeadline {
  /** 「主计划」：优先最近要出发的，其次最近更新过的；没有计划时为 null */
  plan: SpacePlan | null
  /** 计划总数 */
  count: number
  /** 主计划的天数（日期不全 → null） */
  days: number | null
  /** 主计划清单进度 0-100 */
  progress: number
  /** 主计划已填项 / 总项 */
  done: number
  total: number
  /** 主计划预算（元；没填 → null） */
  budget: number | null
}

function timeOf(iso?: string | null): number {
  if (!iso) return Number.NaN
  return new Date(iso).getTime()
}

/**
 * 挑「主计划」：未来要出发的排前面（日期近的优先），其余按更新时间倒序。
 * 这样"下一次出发"永远出现在总览里，而不是一条很久以前的旧计划。
 */
export function planHeadlineOf(plans: SpacePlan[]): PlanHeadline {
  if (plans.length === 0) {
    return { plan: null, count: 0, days: null, progress: 0, done: 0, total: 0, budget: null }
  }
  const now = Date.now()
  const ranked = [...plans].sort((a, b) => {
    const sa = timeOf(a.startDate)
    const sb = timeOf(b.startDate)
    const ua = Number.isFinite(sa) && sa >= now
    const ub = Number.isFinite(sb) && sb >= now
    if (ua !== ub) return ua ? -1 : 1
    if (ua && ub) return sa - sb
    return timeOf(b.updatedAt) - timeOf(a.updatedAt)
  })
  const plan = ranked[0]
  return {
    plan,
    count: plans.length,
    days: planDayCount(plan.startDate, plan.endDate),
    progress: planProgress(plan),
    done: plan.taskDoneCount,
    total: plan.taskCount,
    budget: plan.budget,
  }
}
