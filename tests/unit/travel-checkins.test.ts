import { describe, expect, it } from 'vitest'
import { aggregateCheckins } from '@/lib/travel/checkins'

describe('aggregateCheckins', () => {
  it('跨旅行并集：同一地点叠加次数，旧打卡不消失', () => {
    const checks = aggregateCheckins([
      { id: 1, title: '春游', slug: 'spring', places: [{ name: '大理', lat: 25.59, lng: 100.23 }], visitedAt: '2026-03-01T00:00:00.000Z' },
      { id: 2, title: '暑假', slug: 'summer', places: [{ name: '大理', lat: 25.59, lng: 100.23 }, { name: '丽江', lat: 26.87, lng: 100.23 }], visitedAt: '2026-08-01T00:00:00.000Z' },
      { id: 3, title: '空', slug: 'empty', places: null },
    ])
    expect(checks).toHaveLength(2)
    const dali = checks.find((item) => item.name === '大理')
    expect(dali?.count).toBe(2)
    expect(dali?.lastVisitedAt).toBe('2026-08-01T00:00:00.000Z')
    expect(dali?.travels.map((t) => t.id)).toEqual([1, 2])
    expect(checks.find((item) => item.name === '丽江')?.count).toBe(1)
  })

  it('没有坐标时按名字聚合', () => {
    const checks = aggregateCheckins([
      { id: 1, title: 'A', slug: null, places: [{ name: '青岛' }] },
      { id: 2, title: 'B', slug: null, places: [{ name: '青岛' }] },
    ])
    expect(checks).toHaveLength(1)
    expect(checks[0]).toMatchObject({ name: '青岛', count: 2, lat: null, lng: null })
  })

  it('脏数据（无名字/非数组/NaN 坐标）不参与聚合', () => {
    const checks = aggregateCheckins([
      { id: 1, title: 'A', slug: null, places: ['x', { name: '' }, { name: '   ' }, { name: '无坐标' }] },
      { id: 2, title: 'B', slug: null, places: { not: 'array' } },
    ])
    expect(checks).toHaveLength(1)
    expect(checks[0].name).toBe('无坐标')
  })

  it('按次数、再按最近日期排序', () => {
    const checks = aggregateCheckins([
      { id: 1, title: 'A', slug: null, places: [{ name: '一次', lat: 1, lng: 1 }], visitedAt: '2026-01-01T00:00:00.000Z' },
      { id: 2, title: 'B', slug: null, places: [{ name: '两次', lat: 2, lng: 2 }], visitedAt: '2026-02-01T00:00:00.000Z' },
      { id: 3, title: 'C', slug: null, places: [{ name: '两次', lat: 2, lng: 2 }], visitedAt: '2026-03-01T00:00:00.000Z' },
    ])
    expect(checks.map((item) => item.name)).toEqual(['两次', '一次'])
  })
})
