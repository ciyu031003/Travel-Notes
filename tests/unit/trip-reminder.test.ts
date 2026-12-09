import { describe, it, expect } from 'vitest'
import { planTimezoneOf, reminderWindowOf, zonedWallTimeToUtc } from '@/lib/modules/trips/trip-reminder.service'

describe('行程提醒时间', () => {
  it('计划时区默认上海，支持 planMeta.timezone（对象/字符串）', () => {
    expect(planTimezoneOf({ planMeta: null })).toBe('Asia/Shanghai')
    expect(planTimezoneOf({ planMeta: { timezone: 'America/New_York' } })).toBe('America/New_York')
    expect(planTimezoneOf({ planMeta: JSON.stringify({ timezone: 'Europe/Paris' }) })).toBe('Europe/Paris')
  })

  it('墙上时间转 UTC：上海 20:00 = 12:00Z', () => {
    expect(zonedWallTimeToUtc('2026-12-11', 20, 0, 'Asia/Shanghai').toISOString()).toBe('2026-12-11T12:00:00.000Z')
    expect(zonedWallTimeToUtc('2026-12-11', 7, 30, 'Asia/Shanghai').toISOString()).toBe('2026-12-10T23:30:00.000Z')
  })

  it('纽约夏令时：2026-07-01 20:00 = 次日 00:00Z', () => {
    expect(zonedWallTimeToUtc('2026-07-01', 20, 0, 'America/New_York').toISOString()).toBe('2026-07-02T00:00:00.000Z')
  })

  it('提醒窗口：T-2 到结束日之间', () => {
    const now = new Date('2026-12-09T12:00:00+08:00')
    expect(reminderWindowOf(new Date('2026-12-11'), new Date('2026-12-13'), now)).toBe(true)
    expect(reminderWindowOf(new Date('2026-12-20'), new Date('2026-12-22'), now)).toBe(false)
    expect(reminderWindowOf(new Date('2026-12-05'), new Date('2026-12-08'), now)).toBe(false)
  })
})
