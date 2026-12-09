/**
 * 旅程生命周期（V3）：计划/记录/空间/通知共用同一套阶段判定。
 *
 * 阶段：
 *   PLANNING   规划中（还没有日期，或还在改）
 *   CONFIRMED  已敲定（日期已定，离出发 > 2 天）
 *   UPCOMING   即将出发（T-2 到出发前）
 *   ONGOING    进行中（出发日 ~ 结束日）
 *   WRAP_UP    待收尾（结束日之后、未归档）
 *   COMPLETED  已完成（已归档 / 状态 COMPLETED / 计划 DONE）
 *
 * 设计约束：
 * - 纯函数、无 IO、可用固定 now 单测；
 * - 日期是「墙上日期」（date-only），按计划时区算今天，避免服务器 UTC 跨日；
 * - 只做展示/调度判定，不写库；写库由 trip-lifecycle.service 负责。
 */

export type TripPhase = 'PLANNING' | 'CONFIRMED' | 'UPCOMING' | 'ONGOING' | 'WRAP_UP' | 'COMPLETED'

export interface TripPhaseInput {
  planStatus?: string | null
  /** 日期字符串（YYYY-MM-DD 或 ISO）或 Date */
  startDate?: string | Date | null
  endDate?: string | Date | null
  /** 是否已转成旅行记录（仅用于判断“已归档/记录存在”） */
  convertedTravelId?: number | null
  travelStatus?: string | null
  /** 旅行归档时间（null = 还没归档） */
  confirmedAt?: string | Date | null
  /** IANA 时区；默认 Asia/Shanghai */
  timezone?: string | null
}

const DEFAULT_TZ = 'Asia/Shanghai'
const UPCOMING_DAYS = 2

/** 把输入日期归一成 YYYY-MM-DD（date-only 口径） */
export function toYmd(value: string | Date | null | undefined): string | null {
  if (!value) return null
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null
    return value.toISOString().slice(0, 10)
  }
  const raw = String(value).trim()
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (match) return match[1] + '-' + match[2] + '-' + match[3]
  const parsed = new Date(raw)
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10)
}

/** 某时刻在指定时区的 YYYY-MM-DD */
export function ymdInTimeZone(now: Date, timezone?: string | null): string {
  const tz = timezone && timezone.trim() ? timezone.trim() : DEFAULT_TZ
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now)
    const year = parts.find((part) => part.type === 'year')?.value
    const month = parts.find((part) => part.type === 'month')?.value
    const day = parts.find((part) => part.type === 'day')?.value
    if (year && month && day) return year + '-' + month + '-' + day
  } catch {
    // 非法时区回退默认
  }
  return now.toISOString().slice(0, 10)
}

/** 两个 YYYY-MM-DD 之间的整天差（b - a） */
export function ymdDiff(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number)
  const [by, bm, bd] = b.split('-').map(Number)
  if (!ay || !am || !ad || !by || !bm || !bd) return 0
  const aUtc = Date.UTC(ay, am - 1, ad)
  const bUtc = Date.UTC(by, bm - 1, bd)
  return Math.round((bUtc - aUtc) / 86400000)
}

export function tripPhaseOf(input: TripPhaseInput, now: Date = new Date()): TripPhase {
  const planStatus = (input.planStatus || '').toUpperCase()
  const travelStatus = (input.travelStatus || '').toUpperCase()

  // 已完成优先：归档 / 旅行 COMPLETED / 计划 DONE
  if (input.confirmedAt) return 'COMPLETED'
  if (travelStatus === 'COMPLETED') return 'COMPLETED'
  if (planStatus === 'DONE') return 'COMPLETED'

  const start = toYmd(input.startDate)
  const end = toYmd(input.endDate) || start
  if (!start || !end) {
    return planStatus === 'CONFIRMED' || planStatus === 'ONGOING' ? 'CONFIRMED' : 'PLANNING'
  }

  // 明确的进行中状态优先（cron/服务已推进）
  if (planStatus === 'ONGOING' || travelStatus === 'ONGOING') return 'ONGOING'

  const today = ymdInTimeZone(now, input.timezone)
  if (today < start) {
    if (planStatus === 'PLANNING') return 'PLANNING'
    const daysToStart = ymdDiff(today, start)
    return daysToStart <= UPCOMING_DAYS ? 'UPCOMING' : 'CONFIRMED'
  }
  if (today >= start && today <= end) return 'ONGOING'
  return 'WRAP_UP'
}

/** 是否是“需要记录模式”的阶段 */
export function isTripActive(phase: TripPhase): boolean {
  return phase === 'ONGOING'
}

/** 是否是“可收尾/公开”的阶段 */
export function isTripFinished(phase: TripPhase): boolean {
  return phase === 'WRAP_UP' || phase === 'COMPLETED'
}
