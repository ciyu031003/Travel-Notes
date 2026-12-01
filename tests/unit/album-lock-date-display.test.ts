import { describe, it, expect } from 'vitest'

/**
 * 「当前口令 / 取自纪念日记录」的日期口径（O1）。
 *
 * 服务端兜底口令按**本地日历日**取（app/api/verify-album-password：记录 2023-05-20
 * 存成 2023-05-19T16:00Z 时，口令是 2023-05-20）。设置页/相册锁页此前直接
 * slice(0,10) 拿到的却是 UTC 日期 2023-05-19 —— 用户照着看到的日期输入必然失败。
 * 这里锁住展示侧与服务端同口径。
 */
import { localDayKey, sortedLocalDayKeys } from '@/app/me/_shared/local-day'

/** 与运行时时区无关：用「本地 2023-05-20 零点」这个瞬刻，再转成 ISO UTC 串 */
const anniversaryIso = new Date(2023, 4, 20).toISOString()

describe('localDayKey', () => {
  it('纪念日记录的 ISO 串 → 本地日历日（不是 UTC 日期）', () => {
    expect(localDayKey(anniversaryIso)).toBe('2023-05-20')
  })

  it('已经是 YYYY-MM-DD 的配置值原样保留', () => {
    expect(localDayKey('2023-05-20')).toBe('2023-05-20')
    expect(localDayKey('2024-02-14')).toBe('2024-02-14')
  })

  it('跨年边界不会串年', () => {
    expect(localDayKey(new Date(2026, 11, 31).toISOString())).toBe('2026-12-31')
    expect(localDayKey(new Date(2027, 0, 1).toISOString())).toBe('2027-01-01')
  })

  it('空值 / 非法串 → 空串（不显示假日期）', () => {
    expect(localDayKey(null)).toBe('')
    expect(localDayKey(undefined)).toBe('')
    expect(localDayKey('')).toBe('')
    expect(localDayKey('不是日期')).toBe('')
  })
})

describe('sortedLocalDayKeys', () => {
  it('按本地日历日升序，取第一条即服务端的兜底口令', () => {
    const keys = sortedLocalDayKeys([
      { date: new Date(2024, 1, 14).toISOString() },
      { date: new Date(2023, 4, 20).toISOString() },
      { date: new Date(2025, 0, 1).toISOString() },
    ])
    expect(keys).toEqual(['2023-05-20', '2024-02-14', '2025-01-01'])
  })

  it('同一天的多条记录去重；脏数据忽略', () => {
    const keys = sortedLocalDayKeys([
      { date: new Date(2023, 4, 20).toISOString() },
      { date: new Date(2023, 4, 20).toISOString() },
      { date: null },
      {},
      null,
      { date: 'bad' },
    ])
    expect(keys).toEqual(['2023-05-20'])
  })

  it('空列表 → 空数组（页面显示「未设置」）', () => {
    expect(sortedLocalDayKeys([])).toEqual([])
  })
})
