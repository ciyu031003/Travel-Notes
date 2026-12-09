import { prisma } from '@/lib/db'
import { logger } from '@/lib/infrastructure/logger'
import { toYmd, tripPhaseOf, ymdDiff, ymdInTimeZone } from './trip-phase'
import { planTimezoneOf, runDueTripReminders, schedulePlanReminders } from './trip-reminder.service'

/**
 * 旅程生命周期推进（V3 P0）
 * ============================================================================
 * · cron 每 5–10 分钟调用 syncTripLifecycle（受保护内部端点）；
 * · 读计划/旅行详情时调用 syncPlanLifecycle 兜底，避免 cron 漏跑；
 * · 到出发日：自动把计划转成旅行记录（幂等），计划/旅行置 ONGOING；
 * · 不做“结束自动归档”：收尾由用户确认，避免把未记录的旅程强行完成。
 */

const DEFAULT_TIMEZONE = 'Asia/Shanghai'
const LEGACY_GRACE_DAYS = 14

interface PlanLifecycleRow {
  id: number
  spaceId: number
  title: string
  startDate: Date | null
  endDate: Date | null
  status: string
  convertedTravelId: number | null
  createdById: number | null
  planMeta: unknown
}

async function spaceOwnerActor(spaceId: number): Promise<{ username: string; userId: number | null } | null> {
  const owner = await prisma.spaceMember
    .findFirst({
      where: { spaceId, status: 'ACTIVE', role: 'OWNER' },
      select: { username: true, userId: true },
    })
    .catch(() => null)
  if (!owner?.username) return null
  return { username: owner.username, userId: owner.userId ?? null }
}

async function notifyTripOngoing(plan: PlanLifecycleRow): Promise<void> {
  const members = await prisma.spaceMember
    .findMany({
      where: { spaceId: plan.spaceId, status: 'ACTIVE', userId: { not: null } },
      select: { userId: true },
    })
    .catch(() => [])
  const ids = new Set<number>()
  if (plan.createdById != null) ids.add(plan.createdById)
  for (const member of members) if (member.userId != null) ids.add(member.userId)
  if (ids.size === 0) return

  const space = await prisma.space.findUnique({ where: { id: plan.spaceId }, select: { slug: true } }).catch(() => null)
  const link = '/space/plans?plan=' + plan.id + (space?.slug ? '&slug=' + encodeURIComponent(space.slug) : '')
  for (const userId of Array.from(ids)) {
    await prisma.notification
      .create({
        data: {
          userId,
          type: 'TRIP_ONGOING',
          refType: 'SpaceTravelPlan',
          refId: plan.id,
          title: '旅程开始 · ' + plan.title,
          body: '今天出发。打开计划进入记录模式，照片、花销、感受都可以随手记。',
          link,
          payload: { planId: plan.id },
        },
      })
      .catch(() => undefined)
  }
}

async function ensurePlanStarted(plan: PlanLifecycleRow, now: Date): Promise<boolean> {
  const startYmd = toYmd(plan.startDate)
  const endYmd = toYmd(plan.endDate) || startYmd
  if (!startYmd || !endYmd) return false

  const timezone = planTimezoneOf({ planMeta: plan.planMeta })
  const today = ymdInTimeZone(now, timezone)
  if (today < startYmd) return false

  // 老计划（结束超过 14 天）不自动建档，避免上线时批量生成历史记录；保留手动转换。
  if (ymdDiff(endYmd, today) > LEGACY_GRACE_DAYS) return false

  let travelId = plan.convertedTravelId
  if (travelId == null) {
    const actor = await spaceOwnerActor(plan.spaceId)
    if (!actor) {
      logger.warn('trip-lifecycle', 'no-owner-actor', { planId: plan.id, spaceId: plan.spaceId })
      return false
    }
    try {
      // 动态 import：space-plan.service 会反向 import 提醒服务，避免模块环
      const { spacePlanService } = await import('@/lib/modules/space/space-plan.service')
      const result = await spacePlanService.convertPlan(actor, plan.spaceId, plan.id, { publish: false })
      travelId = result.travelId
    } catch (error) {
      logger.error('trip-lifecycle', 'auto-convert-failed', {
        planId: plan.id,
        message: (error as Error)?.message,
      })
      return false
    }
  }

  // 计划 → ONGOING（CAS：只有还没推进过的才计数）
  const planUpdated = await prisma.spaceTravelPlan
    .updateMany({
      where: { id: plan.id, status: { in: ['PLANNING', 'CONFIRMED'] } },
      data: { status: 'ONGOING' },
    })
    .catch(() => ({ count: 0 }))

  if (travelId != null) {
    await prisma.travel
      .updateMany({
        where: { id: travelId, status: 'PLANNED' },
        data: { status: 'ONGOING' },
      })
      .catch(() => undefined)
  }

  // 只有真正完成 PLANNING/CONFIRMED → ONGOING 的那一次才通知，避免多副本/重复 cron 重复发
  if (planUpdated.count === 1) {
    plan.status = 'ONGOING'
    plan.convertedTravelId = travelId
    await notifyTripOngoing(plan)
  }
  return true
}

/** 全量推进（cron）：只处理有日期、尚未完成的计划 */
export async function syncTripLifecycle(now: Date = new Date()): Promise<{ started: number; scanned: number }> {
  const plans = (await prisma.spaceTravelPlan.findMany({
    where: {
      startDate: { not: null },
      endDate: { not: null },
      status: { in: ['PLANNING', 'CONFIRMED', 'ONGOING'] },
    },
    orderBy: { startDate: 'asc' },
    take: 200,
    select: {
      id: true,
      spaceId: true,
      title: true,
      startDate: true,
      endDate: true,
      status: true,
      convertedTravelId: true,
      createdById: true,
      planMeta: true,
    },
  })) as PlanLifecycleRow[]

  let started = 0
  for (const plan of plans) {
    try {
      if (await ensurePlanStarted(plan, now)) started += 1
    } catch (error) {
      logger.error('trip-lifecycle', 'sync-plan-failed', { planId: plan.id, message: (error as Error)?.message })
    }
  }
  return { started, scanned: plans.length }
}

/** 读时兜底：打开某个计划时只推进它 */
export async function syncPlanLifecycle(planId: number, now: Date = new Date()): Promise<boolean> {
  const plan = (await prisma.spaceTravelPlan
    .findUnique({
      where: { id: planId },
      select: {
        id: true,
        spaceId: true,
        title: true,
        startDate: true,
        endDate: true,
        status: true,
        convertedTravelId: true,
        createdById: true,
        planMeta: true,
      },
    })
    .catch(() => null)) as PlanLifecycleRow | null
  if (!plan) return false
  return ensurePlanStarted(plan, now)
}

/** 读时兜底：打开一条旅行记录时推进自己的状态 */
export async function syncTravelLifecycle(travelId: number, now: Date = new Date()): Promise<boolean> {
  const travel = await prisma.travel
    .findUnique({
      where: { id: travelId },
      select: { id: true, status: true, startDate: true, endDate: true, spaceId: true },
    })
    .catch(() => null)
  if (!travel || !travel.startDate) return false
  const startYmd = toYmd(travel.startDate)
  const endYmd = toYmd(travel.endDate) || startYmd
  if (!startYmd || !endYmd) return false
  const today = ymdInTimeZone(now, DEFAULT_TIMEZONE)
  if (today < startYmd) return false
  if (ymdDiff(endYmd, today) > LEGACY_GRACE_DAYS) return false
  if (travel.status === 'PLANNED') {
    await prisma.travel.update({ where: { id: travelId }, data: { status: 'ONGOING' } }).catch(() => undefined)
  }
  return true
}

/** cron 入口：提醒 + 生命周期 */
export async function runTripLifecycle(now: Date = new Date()): Promise<{
  reminders: { sent: number; failed: number }
  lifecycle: { started: number; scanned: number }
}> {
  const reminders = await runDueTripReminders({ now })
  const lifecycle = await syncTripLifecycle(now)
  return { reminders, lifecycle }
}

/** 计划确认/改期后：重排提醒（失败只记日志，不影响主流程） */
export async function reschedulePlanRemindersSafe(planId: number): Promise<void> {
  try {
    await schedulePlanReminders(planId)
  } catch (error) {
    logger.error('trip-lifecycle', 'schedule-reminders-failed', { planId, message: (error as Error)?.message })
  }
}

/** 计划删除/关闭提醒：取消未发送 */
export async function cancelPlanRemindersSafe(planId: number): Promise<void> {
  const { cancelPlanReminders } = await import('./trip-reminder.service')
  await cancelPlanReminders(planId).catch(() => undefined)
}

/** 给读侧用的阶段（含记录状态） */
export function planPhaseOf(plan: {
  status: string
  startDate: Date | null
  endDate: Date | null
  convertedTravelId: number | null
  planMeta: unknown
}, travelStatus?: string | null, now: Date = new Date()) {
  const meta = (plan.planMeta && typeof plan.planMeta === 'object' ? plan.planMeta : {}) as { timezone?: string }
  return tripPhaseOf(
    {
      planStatus: plan.status,
      startDate: plan.startDate,
      endDate: plan.endDate,
      convertedTravelId: plan.convertedTravelId,
      travelStatus,
      timezone: meta.timezone,
    },
    now,
  )
}
