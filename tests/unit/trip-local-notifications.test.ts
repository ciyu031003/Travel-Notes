import { describe, it, expect } from 'vitest'
import { tripLocalNotificationTimes } from '@/lib/mobile/trip-notifications'

describe('本地出发提醒', () => {
  it('生成 T-2/T-1/出发三条，时间按计划时区', () => {
    const now = new Date('2026-12-01T00:00:00Z').getTime()
    const rows = tripLocalNotificationTimes({ planId: 7, title: '大理 3 天', startDate: '2026-12-20', planMeta: { timezone: 'Asia/Shanghai' } }, now)
    expect(rows.map((row) => row.kind)).toEqual(['T_MINUS_2', 'T_MINUS_1', 'START'])
    expect(rows[0].at.toISOString()).toBe('2026-12-18T12:00:00.000Z')
    expect(rows[1].at.toISOString()).toBe('2026-12-19T12:00:00.000Z')
    expect(rows[2].at.toISOString()).toBe('2026-12-19T23:30:00.000Z')
  })

  it('已过去的提醒不排（当天下午打开只剩出发日早上已过 → 空）', () => {
    const now = new Date('2026-12-20T08:00:00+08:00').getTime()
    const rows = tripLocalNotificationTimes({ planId: 7, title: '今天出发', startDate: '2026-12-20' }, now)
    expect(rows).toHaveLength(0)
  })

  it('没有日期不排', () => {
    expect(tripLocalNotificationTimes({ planId: 7, title: '未定', startDate: null }, Date.now())).toEqual([])
  })
})
