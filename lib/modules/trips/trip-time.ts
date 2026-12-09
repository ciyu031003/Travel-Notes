/**
 * 行程提醒的纯时间工具（无 db / 无 Node 依赖，客户端也可用）。
 * 从 trip-reminder.service 抽出，避免 Capacitor 本地通知把 Prisma 拖进浏览器包。
 */

export const DEFAULT_TIMEZONE = 'Asia/Shanghai'

export function parsePlanMeta(value: unknown): Record<string, unknown> {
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

export function planTimezoneOf(plan: { planMeta?: unknown }): string {
  const meta = parsePlanMeta(plan.planMeta)
  const tz = typeof meta.timezone === 'string' ? meta.timezone.trim() : ''
  return tz || DEFAULT_TIMEZONE
}

export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) + days * 86400000).toISOString().slice(0, 10)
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
  const second = guess - offsetMinutesAt(new Date(first), timeZone) * 60000
  return new Date(second)
}
