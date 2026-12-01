/**
 * 「快速添加」的模板与时间预填（纯函数，可单测）。
 *
 * 设计意图：一天结束时用户想补一项，不想先选类型、再填时间、再打开编辑器。
 * 这里给出 5 个常用模板（交通 / 餐饮 / 景点 / 住宿 / 自由活动）+ 4 个时间段
 * （上午 / 中午 / 下午 / 晚上）；点一下模板 = 按当天日期 + 所选时间段算出起止时间
 * （墙上时间 'YYYY-MM-DDTHH:mm'，与服务端 plan-item 的约定一致），
 * 由调用方写进 REST + Y.Doc 并顺手打开编辑器继续补细节。
 */
import type { PlanItemKind } from '@/lib/client/plan-collab-types'

export type QuickAddPeriodKey = 'MORNING' | 'NOON' | 'AFTERNOON' | 'EVENING'

export interface QuickAddPeriod {
  key: QuickAddPeriodKey
  label: string
  /** 该时间段的默认开始时刻（墙上时间的小时） */
  startHour: number
  startMinute: number
}

export const QUICK_ADD_PERIODS: ReadonlyArray<QuickAddPeriod> = [
  { key: 'MORNING', label: '上午', startHour: 9, startMinute: 0 },
  { key: 'NOON', label: '中午', startHour: 12, startMinute: 0 },
  { key: 'AFTERNOON', label: '下午', startHour: 14, startMinute: 30 },
  { key: 'EVENING', label: '晚上', startHour: 19, startMinute: 0 },
]

export interface QuickAddTemplate {
  id: string
  kind: PlanItemKind
  label: string
  /** 预填标题（用户随后可在编辑器里改） */
  title: string
  /** 默认时长（分钟） */
  minutes: number
  /** 一句话说明，让用户知道这一项适合放什么 */
  hint: string
}

export const QUICK_ADD_TEMPLATES: ReadonlyArray<QuickAddTemplate> = [
  { id: 'transport', kind: 'TRANSPORT', label: '交通', title: '交通出发', minutes: 120, hint: '机场 / 车站 / 换乘' },
  { id: 'food', kind: 'FOOD', label: '餐饮', title: '吃顿好的', minutes: 60, hint: '正餐 / 小吃 / 咖啡' },
  { id: 'spot', kind: 'SPOT', label: '景点', title: '逛个景点', minutes: 150, hint: '景点 / 博物馆 / 老街' },
  { id: 'hotel', kind: 'HOTEL', label: '住宿', title: '入住酒店', minutes: 120, hint: '办理入住 / 放行李' },
  { id: 'flex', kind: 'FLEX', label: '自由活动', title: '自由活动', minutes: 120, hint: '随便走走 / 留白' },
]

export interface QuickAddWindow {
  /** 'YYYY-MM-DDTHH:mm'（墙上时间）；没有日期时为 null */
  startAt: string | null
  endAt: string | null
}

function two(value: number): string {
  return String(value).padStart(2, '0')
}

/** 分钟数 → 'HH:mm'（跨过当天 24:00 时夹到 23:59，避免生成「次日 01:00」的歧义时间） */
export function wallClockText(minutesOfDay: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.trunc(minutesOfDay)))
  return two(Math.floor(clamped / 60)) + ':' + two(clamped % 60)
}

/**
 * 当天日期 + 时间段 + 模板时长 → 起止墙上时间。
 * 日期缺省（老计划的天没日期）时返回 null，调用方只预填类型/标题。
 */
export function quickAddWindow(
  date: string | null | undefined,
  period: QuickAddPeriod,
  template: Pick<QuickAddTemplate, 'minutes'>,
): QuickAddWindow {
  const ymd = /^(\d{4}-\d{2}-\d{2})/.exec(String(date ?? ''))
  if (!ymd) return { startAt: null, endAt: null }
  const start = period.startHour * 60 + period.startMinute
  const end = Math.min(start + Math.max(15, Math.trunc(template.minutes)), 23 * 60 + 59)
  return { startAt: ymd[1] + 'T' + wallClockText(start), endAt: ymd[1] + 'T' + wallClockText(end) }
}

/** 从块的 startAt 里取墙上小时（0-23）；取不到返回 null */
export function startHourOf(item: { startAt?: string | null }): number | null {
  const match = /^\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2})/.exec(String(item.startAt ?? ''))
  if (!match) return null
  const hour = Number(match[1])
  return Number.isFinite(hour) && hour >= 0 && hour <= 23 ? hour : null
}

/**
 * 默认时间段：当天已有块时接在最后一项之后；没有块时按当前钟点推断。
 * 这样打开面板时高亮的时间段通常就是用户想填的那个，少点一次。
 */
export function defaultQuickAddPeriod(
  items: ReadonlyArray<{ startAt?: string | null }>,
  now: { getHours?: () => number } = new Date(),
): QuickAddPeriodKey {
  const hours = items.map(startHourOf).filter((hour): hour is number => hour != null)
  const lastHour = hours.length > 0 ? Math.max(...hours) : (typeof now.getHours === 'function' ? now.getHours() : 9)
  const next = QUICK_ADD_PERIODS.find((period) => period.startHour > lastHour && period.startHour >= 5)
  // 最后一项已经在晚上之后：仍默认「晚上」，让用户自己改时间，而不是跳回上午
  return (next ?? QUICK_ADD_PERIODS[QUICK_ADD_PERIODS.length - 1]).key
}

export function quickAddPeriodOf(key: string | null | undefined): QuickAddPeriod {
  return QUICK_ADD_PERIODS.find((period) => period.key === key) ?? QUICK_ADD_PERIODS[0]
}
