import { describe, it, expect } from 'vitest'

/**
 * /api/travels 的旅程天数口径（O1）。
 *
 * 海报/列表要显示「地点 · 日期 · N 天」，天数由出发日/返程日算（含首尾）。
 * 这里锁住几个边界：同日出发当天回来 = 1 天、跨年、没填返程日回退 1 天、
 * 连出发日都没有时返回 null（不谎报天数）。
 */
import { resolveTravelDayCount, travelDayCount, travelDayLabel } from '@/app/api/travels/travel-meta'

/** 本地日历日零点（与库里的存法一致：本地零点 = 前一天 16:00Z） */
function d(y: number, m: number, day: number) {
  return new Date(y, m - 1, day).toISOString()
}

describe('travelDayCount', () => {
  it('同日出发当天回来 = 1 天（不是 0 天）', () => {
    expect(travelDayCount(d(2026, 3, 12), d(2026, 3, 12))).toBe(1)
  })

  it('含首尾：3 月 12 日 → 3 月 17 日 = 6 天', () => {
    expect(travelDayCount(d(2026, 3, 12), d(2026, 3, 17))).toBe(6)
  })

  it('跨年：12 月 30 日 → 1 月 2 日 = 4 天', () => {
    expect(travelDayCount(d(2025, 12, 30), d(2026, 1, 2))).toBe(4)
  })

  it('跨月 / 闰年 2 月', () => {
    expect(travelDayCount(d(2028, 2, 28), d(2028, 3, 1))).toBe(3) // 2028 是闰年
    expect(travelDayCount(d(2027, 2, 28), d(2027, 3, 1))).toBe(2)
  })

  it('没有返程日 → 回退 1 天', () => {
    expect(travelDayCount(d(2026, 3, 12), null)).toBe(1)
    expect(travelDayCount(d(2026, 3, 12), undefined)).toBe(1)
  })

  it('日期区间倒置（脏数据）不会算出 0 天或负数', () => {
    expect(travelDayCount(d(2026, 3, 17), d(2026, 3, 12))).toBe(1)
  })

  it('没有出发日 → null（不谎报）', () => {
    expect(travelDayCount(null, d(2026, 3, 12))).toBe(null)
    expect(travelDayCount('', '')).toBe(null)
  })

  it('解析不了的日期串 → null / 回退 1 天', () => {
    expect(travelDayCount('not-a-date', d(2026, 3, 12))).toBe(null)
    expect(travelDayCount(d(2026, 3, 12), 'not-a-date')).toBe(1)
  })
})

describe('resolveTravelDayCount（接口口径：起止日优先，无日期才退回「天」行数）', () => {
  it('有日期：用起止日算，忽略 TravelDay 行数', () => {
    expect(resolveTravelDayCount(d(2026, 3, 12), d(2026, 3, 17), 1)).toBe(6)
    expect(resolveTravelDayCount(d(2026, 3, 12), d(2026, 3, 17), 99)).toBe(6)
  })

  it('只有出发日：回退 1 天（一日游 / 还没排返程）', () => {
    expect(resolveTravelDayCount(d(2026, 3, 12), null, 1)).toBe(1)
  })

  it('完全没有日期：单条空"天"不显示 1 天（undefined）', () => {
    expect(resolveTravelDayCount(null, null, 1)).toBe(undefined)
    expect(resolveTravelDayCount(null, null, 0)).toBe(undefined)
    expect(resolveTravelDayCount('', '', undefined)).toBe(undefined)
  })

  it('没有日期但有多天：退回「天」的行数（历史数据仍有参考价值）', () => {
    expect(resolveTravelDayCount(null, null, 5)).toBe(5)
  })
})

describe('travelDayLabel', () => {
  it('拼出「N 天」；无天数返回空串（调用方直接拼接）', () => {
    expect(travelDayLabel(6)).toBe('6 天')
    expect(travelDayLabel(1)).toBe('1 天')
    expect(travelDayLabel(0)).toBe('')
    expect(travelDayLabel(null)).toBe('')
    expect(travelDayLabel(Number.NaN)).toBe('')
  })
})
