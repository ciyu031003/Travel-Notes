import { describe, it, expect } from 'vitest'
import { toYmd, tripPhaseOf, ymdDiff, ymdInTimeZone } from '@/lib/modules/trips/trip-phase'

const NOW = new Date('2026-12-09T12:00:00+08:00')

describe('tripPhaseOf', () => {
  it('没有日期：规划中/已敲定', () => {
    expect(tripPhaseOf({ planStatus: 'PLANNING' }, NOW)).toBe('PLANNING')
    expect(tripPhaseOf({ planStatus: 'CONFIRMED' }, NOW)).toBe('CONFIRMED')
  })

  it('未来 >2 天：CONFIRMED；T-2 起：UPCOMING', () => {
    expect(tripPhaseOf({ planStatus: 'CONFIRMED', startDate: '2026-12-20', endDate: '2026-12-22' }, NOW)).toBe('CONFIRMED')
    expect(tripPhaseOf({ planStatus: 'CONFIRMED', startDate: '2026-12-11', endDate: '2026-12-13' }, NOW)).toBe('UPCOMING')
    expect(tripPhaseOf({ planStatus: 'CONFIRMED', startDate: '2026-12-10', endDate: '2026-12-12' }, NOW)).toBe('UPCOMING')
  })

  it('出发日到结束日：ONGOING；结束后：WRAP_UP', () => {
    expect(tripPhaseOf({ planStatus: 'CONFIRMED', startDate: '2026-12-09', endDate: '2026-12-11' }, NOW)).toBe('ONGOING')
    expect(tripPhaseOf({ planStatus: 'CONFIRMED', startDate: '2026-12-07', endDate: '2026-12-08' }, NOW)).toBe('WRAP_UP')
  })

  it('归档 / 计划 DONE / 旅行 COMPLETED → COMPLETED', () => {
    expect(tripPhaseOf({ planStatus: 'CONFIRMED', startDate: '2026-12-01', endDate: '2026-12-02', confirmedAt: '2026-12-03' }, NOW)).toBe('COMPLETED')
    expect(tripPhaseOf({ planStatus: 'DONE', startDate: '2026-12-01', endDate: '2026-12-02' }, NOW)).toBe('COMPLETED')
    expect(tripPhaseOf({ planStatus: 'ONGOING', startDate: '2026-12-09', endDate: '2026-12-11', travelStatus: 'COMPLETED' }, NOW)).toBe('COMPLETED')
  })

  it('已推进 ONGOING 优先于日期', () => {
    expect(tripPhaseOf({ planStatus: 'ONGOING', startDate: '2026-12-20', endDate: '2026-12-22' }, NOW)).toBe('ONGOING')
  })

  it('时区：UTC 16:30 已是上海次日，按计划时区判定', () => {
    const lateUtc = new Date('2026-12-09T16:30:00Z')
    expect(ymdInTimeZone(lateUtc, 'Asia/Shanghai')).toBe('2026-12-10')
    expect(tripPhaseOf({ planStatus: 'CONFIRMED', startDate: '2026-12-10', endDate: '2026-12-12' }, lateUtc)).toBe('ONGOING')
  })
})

describe('日期工具', () => {
  it('toYmd 支持 Date 与 ISO', () => {
    expect(toYmd('2026-12-09T00:00:00.000Z')).toBe('2026-12-09')
    expect(toYmd(new Date('2026-12-09T00:00:00Z'))).toBe('2026-12-09')
    expect(toYmd(null)).toBeNull()
  })

  it('ymdDiff 计算跨月/跨年', () => {
    expect(ymdDiff('2026-12-30', '2027-01-02')).toBe(3)
    expect(ymdDiff('2026-12-09', '2026-12-09')).toBe(0)
  })
})
