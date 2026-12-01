/**
 * O2 快速添加单测：模板集合、按当天日期 + 时间段算墙上时间、默认时间段推断。
 */
import { describe, it, expect } from 'vitest'
import {
  QUICK_ADD_PERIODS,
  QUICK_ADD_TEMPLATES,
  defaultQuickAddPeriod,
  quickAddPeriodOf,
  quickAddWindow,
  startHourOf,
  wallClockText,
} from '@/components/space/plans/plan-quick-add'

const afternoon = QUICK_ADD_PERIODS.find((period) => period.key === 'AFTERNOON')!
const evening = QUICK_ADD_PERIODS.find((period) => period.key === 'EVENING')!
const morning = QUICK_ADD_PERIODS.find((period) => period.key === 'MORNING')!

describe('模板集合', () => {
  it('5 个高频模板（交通/餐饮/景点/住宿/自由活动），类型互不重复', () => {
    expect(QUICK_ADD_TEMPLATES).toHaveLength(5)
    expect(QUICK_ADD_TEMPLATES.map((template) => template.label)).toEqual(['交通', '餐饮', '景点', '住宿', '自由活动'])
    expect(new Set(QUICK_ADD_TEMPLATES.map((template) => template.id)).size).toBe(5)
  })

  it('4 个时间段按上午/中午/下午/晚上排列', () => {
    expect(QUICK_ADD_PERIODS.map((period) => period.label)).toEqual(['上午', '中午', '下午', '晚上'])
  })
})

describe('按当天日期预填时间（墙上时间）', () => {
  it('下午 + 景点 150 分钟 → 14:30–17:00', () => {
    const win = quickAddWindow('2026-12-18', afternoon, { minutes: 150 })
    expect(win).toEqual({ startAt: '2026-12-18T14:30', endAt: '2026-12-18T17:00' })
  })

  it('晚上 + 住宿 120 分钟 → 19:00–21:00', () => {
    const win = quickAddWindow('2026-12-18', evening, { minutes: 120 })
    expect(win).toEqual({ startAt: '2026-12-18T19:00', endAt: '2026-12-18T21:00' })
  })

  it('跨过当天 24:00 夹到 23:59（不生成「次日」的歧义时间）', () => {
    const late = { ...evening, startHour: 23, startMinute: 30 }
    const win = quickAddWindow('2026-12-18', late, { minutes: 120 })
    expect(win.startAt).toBe('2026-12-18T23:30')
    expect(win.endAt).toBe('2026-12-18T23:59')
  })

  it('天没有日期（老计划）→ 只给类型/标题，不编时间', () => {
    expect(quickAddWindow(null, morning, { minutes: 60 })).toEqual({ startAt: null, endAt: null })
  })

  it('时刻格式化：0 点与 23:59', () => {
    expect(wallClockText(0)).toBe('00:00')
    expect(wallClockText(23 * 60 + 59)).toBe('23:59')
    expect(wallClockText(-10)).toBe('00:00')
  })
})

describe('默认时间段推断', () => {
  it('当天没安排时按当前钟点推断', () => {
    expect(defaultQuickAddPeriod([], { getHours: () => 8 })).toBe('MORNING')
    expect(defaultQuickAddPeriod([], { getHours: () => 13 })).toBe('AFTERNOON')
    expect(defaultQuickAddPeriod([], { getHours: () => 22 })).toBe('EVENING')
  })

  it('当天已有安排时接在最后一项之后', () => {
    expect(defaultQuickAddPeriod([{ startAt: '2026-12-18T09:00' }], { getHours: () => 23 })).toBe('NOON')
    expect(defaultQuickAddPeriod([{ startAt: '2026-12-18T09:00' }, { startAt: '2026-12-18T13:10' }], { getHours: () => 0 })).toBe('AFTERNOON')
    expect(defaultQuickAddPeriod([{ startAt: '2026-12-18T20:00' }], { getHours: () => 8 })).toBe('EVENING')
  })

  it('startAt 解析容错；未知时间段回落到上午', () => {
    expect(startHourOf({ startAt: '2026-12-18T14:30' })).toBe(14)
    expect(startHourOf({ startAt: null })).toBeNull()
    expect(startHourOf({ startAt: '乱码' })).toBeNull()
    expect(quickAddPeriodOf('NOPE').key).toBe('MORNING')
  })
})
