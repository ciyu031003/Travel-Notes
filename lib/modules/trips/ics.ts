/**
 * 计划 → ICS 日历（V3 P2）
 * 纯函数：每天一个全天事件，描述里带当天行程块。
 */

export interface IcsPlanDay {
  id: number
  date: string | null
  title?: string | null
  summary?: string | null
  items?: Array<{ title?: string | null; place?: string | null; startAt?: string | null; endAt?: string | null }>
}

export interface IcsPlan {
  id: number
  title: string
  destination?: string | null
  startDate?: string | null
  endDate?: string | null
  days: IcsPlanDay[]
}

function pad(value: number): string {
  return value < 10 ? '0' + value : String(value)
}

function ymdOf(value: string | null | undefined): string | null {
  if (!value) return null
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/)
  return match ? match[1] + '-' + match[2] + '-' + match[3] : null
}

function icsDate(ymd: string): string {
  return ymd.replace(/-/g, '')
}

function nextDay(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number)
  return icsDate(new Date(Date.UTC(y, m - 1, d) + 86400000).toISOString().slice(0, 10))
}

export function escapeIcs(value: string): string {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;')
}

function fold(line: string): string {
  // RFC5545 建议 75 字节折行；中文按 UTF-8 迭代避免截断字符
  const encoder = new TextEncoder()
  const chunks: string[] = []
  let current = ''
  let bytes = 0
  for (const char of line) {
    const size = encoder.encode(char).length
    if (bytes + size > 73 && current) {
      chunks.push(current)
      current = ''
      bytes = 0
    }
    current += char
    bytes += size
  }
  if (current) chunks.push(current)
  return chunks.join('\r\n ')
}

export function buildPlanIcs(plan: IcsPlan, now: Date = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Tiantu//Trip Plan//CN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ]
  const days: IcsPlanDay[] = plan.days.length > 0 ? plan.days : []
  for (let index = 0; index < days.length; index += 1) {
    const day = days[index]
    const date = ymdOf(day.date) || ymdOf(plan.startDate)
    if (!date) continue
    const title = day.title?.trim() || '第 ' + (index + 1) + ' 天'
    const items = (day.items || [])
      .map((item) => {
        const time = item.startAt ? String(item.startAt).slice(0, 5) + ' ' : ''
        return time + (item.title || '') + (item.place ? ' · ' + item.place : '')
      })
      .filter(Boolean)
    const desc = [day.summary?.trim(), items.join('\n')].filter(Boolean).join('\n')
    lines.push(
      'BEGIN:VEVENT',
      'UID:plan-' + plan.id + '-day-' + (day.id || index) + '@travel-notes',
      'DTSTAMP:' + stamp,
      'DTSTART;VALUE=DATE:' + icsDate(date),
      'DTEND;VALUE=DATE:' + nextDay(date),
      'SUMMARY:' + escapeIcs(plan.title + ' · ' + title),
      'DESCRIPTION:' + escapeIcs(desc),
      'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}
