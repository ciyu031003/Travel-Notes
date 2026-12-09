import { prisma } from '@/lib/db'
import { logger } from '@/lib/infrastructure/logger'
import { toYmd, ymdDiff, ymdInTimeZone } from './trip-phase'
import type { TripReminderKind } from '@prisma/client'

/**
 * 行程提醒（V3 P0）
 * ============================================================================
 * · 计划 CONFIRMED 时生成 T-2 / T-1 / 出发 / 每日 / 返程 / 收尾提醒；
 * · 到点由 cron（/api/internal/trip-lifecycle）或读时兜底发送；
 * · 只写站内 Notification（P1 再接本地通知/邮件）；
 * · 幂等：TripReminder 唯一键 + updateMany claim；重复跑不会重复发。
 */

const DEFAULT_TIMEZONE = 'Asia/Shanghai'

interface PlanReminderSource {
  id: number
  spaceId: number
  title: string
  destination: string | null
  startDate: Date | null
  endDate: Date | null
  status: string
  remindersEnabled: boolean
  createdById: number | null
  planMeta: unknown
}

function parsePlanMeta(value: unknown): Record<string, unknown> {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
    } catch {
      return {}
    }
  }
  return typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

export function planTimezoneOf(plan: Pick<PlanReminderSource, 'planMeta'>): string {
  const meta = parsePlanMeta(plan.planMeta)
  const tz = typeof meta.timezone === 'string' ? meta.timezone.trim() : ''
  return tz || DEFAULT_TIMEZONE
}

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  const next = new Date(Date.UTC(y, m - 1, d) + days * 86400000)
  return next.toISOString().slice(0, 10)
}

/** 某 IANA 时区在给定时刻的 UTC 偏移（分钟） */
function offsetMinutesAt(date: Date, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(date)
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value || 0)
    const hour = get('hour') === 24 ? 0 : get('hour')
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), hour, get('minute'), get('second'))
    return (asUtc - date.getTime()) / 60000
  } catch {
    return 8 * 60
  }
}

/** 把「计划时区的墙上时间」转成 UTC Date */
export function zonedWallTimeToUtc(ymd: string, hour: number, minute: number, timeZone: string): Date {
  const [y, m, d] = ymd.split('-').map(Number)
  const guess = Date.UTC(y, m - 1, d, hour, minute, 0)
  const first = guess - offsetMinutesAt(new Date(guess), timeZone) * 60000
  // DST 边界再校正一次
  const second = guess - offsetMinutesAt(new Date(first), timeZone) * 60000
  return new Date(second)
}

/** 用户收件人：计划创建者 + 空间 ACTIVE 成员（去重） */
async function reminderRecipients(plan: PlanReminderSource): Promise<number[]> {
  const members = await prisma.spaceMember
    .findMany({
      where: { spaceId: plan.spaceId, status: 'ACTIVE', userId: { not: null } },
      select: { userId: true },
    })
    .catch(() => [])
  const ids = new Set<number>()
  if (plan.createdById != null) ids.add(plan.createdById)
  for (const member of members) {
    if (member.userId != null) ids.add(member.userId)
  }
  return Array.from(ids)
}

function reminderTitle(kind: TripReminderKind, planTitle: string, dayIndex: number | null): string {
  switch (kind) {
    case 'T_MINUS_2':
      return '2 天后出发 · ' + planTitle
    case 'T_MINUS_1':
      return '明天出发 · ' + planTitle
    case 'START':
      return '今天出发 · ' + planTitle
    case 'DAILY':
      return '旅程第 ' + (dayIndex ?? 2) + ' 天 · ' + planTitle
    case 'END':
      return '今天返程 · ' + planTitle
    case 'WRAP_UP':
      return '旅程结束，来收尾 · ' + planTitle
    default:
      return planTitle
  }
}

function reminderBody(kind: TripReminderKind, plan: PlanReminderSource, startYmd: string, endYmd: string): string {
  const range = startYmd === endYmd ? startYmd : startYmd + ' ~ ' + endYmd
  switch (kind) {
    case 'T_MINUS_2':
      return range + ' · 检查证件、充电器和行前清单；点开计划再看看行程。'
    case 'T_MINUS_1':
      return '明天出发。把行李收好，提前确认交通与入住信息。'
    case 'START':
      return '今天出发。打开计划进入记录模式，照片、花销、感受都可以随手记。'
    case 'DAILY':
      return '今天的安排已经准备好，点开看看路线与时间。'
    case 'END':
      return '今天返程，记得退房、带好随身物品。'
    case 'WRAP_UP':
      return '把照片、感受和花销补一补，完成后可以公开分享给更多人。'
    default:
      return range
  }
}

function notificationTypeOf(kind: TripReminderKind): 'PLAN_REMINDER' | 'TRIP_WRAP_UP' {
  return kind === 'WRAP_UP' ? 'TRIP_WRAP_UP' : 'PLAN_REMINDER'
}

function planLink(spaceSlug: string | null, planId: number): string {
  const slug = spaceSlug ? '&slug=' + encodeURIComponent(spaceSlug) : ''
  return '/space/plans?plan=' + planId + slug
}

/**
 * 生成/重排一个计划的提醒。
 * 已发送的历史提醒保留；未发送的全部重建（改日期/改提醒开关时调用）。
 */
export async function schedulePlanReminders(planId: number, now: Date = new Date()): Promise<number> {
  const plan = (await prisma.spaceTravelPlan.findUnique({
    where: { id: planId },
    select: {
      id: true,
      spaceId: true,
      title: true,
      destination: true,
      startDate: true,
      endDate: true,
      status: true,
      remindersEnabled: true,
      createdById: true,
      planMeta: true,
    },
  })) as PlanReminderSource | null
  if (!plan) return 0

  await prisma.tripReminder.deleteMany({ where: { planId, sentAt: null } }).catch(() => undefined)
  if (!plan.remindersEnabled || plan.status === 'DONE') return 0

  const startYmd = toYmd(plan.startDate)
  const endYmd = toYmd(plan.endDate) || startYmd
  if (!startYmd || !endYmd) return 0

  const timezone = planTimezoneOf(plan)
  const recipients = await reminderRecipients(plan)
  if (recipients.length === 0) return 0

  const entries: Array<{ kind: TripReminderKind; ymd: string; hour: number; minute: number; dayIndex?: number }> = []
  entries.push({ kind: 'T_MINUS_2', ymd: addDaysYmd(startYmd, -2), hour: 20, minute: 0 })
  entries.push({ kind: 'T_MINUS_1', ymd: addDaysYmd(startYmd, -1), hour: 20, minute: 0 })
  entries.push({ kind: 'START', ymd: startYmd, hour: 7, minute: 30 })
  const totalDays = ymdDiff(startYmd, endYmd) + 1
  for (let index = 1; index < totalDays - 1; index += 1) {
    entries.push({ kind: 'DAILY', ymd: addDaysYmd(startYmd, index), hour: 8, minute: 0, dayIndex: index + 1 })
  }
  if (totalDays > 1) entries.push({ kind: 'END', ymd: endYmd, hour: 8, minute: 0 })
  entries.push({ kind: 'WRAP_UP', ymd: addDaysYmd(endYmd, 1), hour: 10, minute: 0 })

  const rows = entries
    .map((entry) => ({
      planId,
      kind: entry.kind,
      fireAt: zonedWallTimeToUtc(entry.ymd, entry.hour, entry.minute, timezone),
      payload: { planId, dayIndex: entry.dayIndex ?? null, startYmd, endYmd } as object,
    }))
    .filter((entry) => entry.fireAt.getTime() > now.getTime())

  let created = 0
  for (const row of rows) {
    for (const userId of recipients) {
      try {
        await prisma.tripReminder.create({
          data: {
            planId,
            userId,
            kind: row.kind,
            fireAt: row.fireAt,
            payload: row.payload,
            channel: 'IN_APP',
          },
        })
        created += 1
      } catch {
        // 唯一键冲突 = 已存在，忽略
      }
    }
  }
  return created
}

/** 取消某计划所有未发送提醒（删除/关闭提醒/归档时） */
export async function cancelPlanReminders(planId: number): Promise<void> {
  await prisma.tripReminder.deleteMany({ where: { planId, sentAt: null } }).catch(() => undefined)
}

/**
 * 发送到期提醒（站内通知）。
 * - 可只处理某个用户（读时兜底），也可全局（cron）；
 * - claim 成功才发，保证多副本/重复调用只发一次。
 */
export async function runDueTripReminders(options: { userId?: number; now?: Date; limit?: number } = {}): Promise<{
  sent: number
  failed: number
}> {
  const now = options.now ?? new Date()
  const limit = Math.max(1, Math.min(200, options.limit ?? 50))
  const rows = await prisma.tripReminder.findMany({
    where: {
      sentAt: null,
      fireAt: { lte: now },
      ...(options.userId != null ? { userId: options.userId } : {}),
    },
    orderBy: { fireAt: 'asc' },
    take: limit,
    include: {
      plan: {
        select: {
          id: true,
          title: true,
          destination: true,
          startDate: true,
          endDate: true,
          spaceId: true,
          space: { select: { slug: true } },
        },
      },
    },
  })

  let sent = 0
  let failed = 0
  for (const row of rows) {
    const claimed = await prisma.tripReminder.updateMany({
      where: { id: row.id, sentAt: null },
      data: { sentAt: now },
    })
    if (claimed.count !== 1) continue
    try {
      const startYmd = toYmd(row.plan.startDate) || ''
      const endYmd = toYmd(row.plan.endDate) || startYmd
      const payload = (row.payload || {}) as { dayIndex?: number | null }
      const dayIndex = typeof payload.dayIndex === 'number' ? payload.dayIndex : null
      const title = reminderTitle(row.kind, row.plan.title, dayIndex)
      const body = reminderBody(row.kind, row.plan as unknown as PlanReminderSource, startYmd, endYmd)
      await prisma.notification.create({
        data: {
          userId: row.userId,
          type: notificationTypeOf(row.kind),
          refType: 'SpaceTravelPlan',
          refId: row.planId,
          title,
          body,
          link: planLink(row.plan.space?.slug ?? null, row.planId),
          payload: { planId: row.planId, kind: row.kind, dayIndex },
        },
      })
      sent += 1
    } catch (error) {
      failed += 1
      await prisma.tripReminder
        .update({ where: { id: row.id }, data: { sentAt: null, lastError: (error as Error)?.message || '发送失败' } })
        .catch(() => undefined)
      logger.error('trip-reminder', 'send-failed', { id: row.id, planId: row.planId, message: (error as Error)?.message })
    }
  }
  return { sent, failed }
}

/** 当前是否在“即将出发/进行中”窗口（供读时兜底，只处理自己的提醒） */
export function reminderWindowOf(startDate: Date | null, endDate: Date | null, now: Date = new Date(), timezone?: string | null): boolean {
  const start = toYmd(startDate)
  if (!start) return false
  const end = toYmd(endDate) || start
  const today = ymdInTimeZone(now, timezone || DEFAULT_TIMEZONE)
  return ymdDiff(today, start) <= 2 && today <= end
}
