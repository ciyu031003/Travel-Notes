import { describe, expect, it } from 'vitest'
import { buildImportSpots, importDateRange, mapRecommendRows, type RecommendRow } from '@/lib/modules/space/plan-recommend'

const row = (over: Partial<RecommendRow> = {}): RecommendRow => ({
  id: 1,
  slug: 'yun-nan-3-tian',
  title: '云南 3 天',
  location: '云南 · 大理',
  owner: { username: 'alice', nickname: '小 A' },
  days: [
    { sortOrder: 0, itineraryItems: [{ title: '洱海骑行', type: 'SPOT', location: { name: '洱海', latitude: 25.7, longitude: 100.2 } }] },
    { sortOrder: 1, itineraryItems: [{ title: '大理古城', type: 'SPOT', location: { name: '大理古城', latitude: 25.6, longitude: 100.16 } }] },
  ],
  ...over,
})

describe('mapRecommendRows', () => {
  it('映射行程项、作者名、天数与地点数', () => {
    const [plan] = mapRecommendRows([row()], { keyword: '大理', days: 3 })
    expect(plan.travelId).toBe(1)
    expect(plan.authorName).toBe('小 A')
    expect(plan.days).toBe(2)
    expect(plan.itemCount).toBe(2)
    expect(plan.items[0]).toEqual({ dayIndex: 0, title: '洱海骑行', type: 'SPOT', place: '洱海', lat: 25.7, lng: 100.2 })
  })

  it('无坐标时用城市中心兜底；空行程直接丢弃', () => {
    const withFallback = mapRecommendRows(
      [row({ days: [{ sortOrder: 0, itineraryItems: [{ title: '古城漫步', location: null }] }] })],
      { fallbackCenter: { lat: 25.6, lng: 100.2 } },
    )
    expect(withFallback[0].items[0]).toMatchObject({ title: '古城漫步', lat: 25.6, lng: 100.2 })

    const empty = mapRecommendRows([row({ days: [] })])
    expect(empty).toEqual([])
  })

  it('排序：地点名命中 > 天数接近 > 地点数', () => {
    const closer = mapRecommendRows([row({ id: 1, title: 'A', days: [row().days[0], row().days[1], row().days[0]] })], { days: 3 })[0]
    const farther = mapRecommendRows([row({ id: 2, title: 'B', days: [row().days[0]] })], { days: 3 })[0]
    expect(closer.score).toBeGreaterThan(farther.score)
  })

  it('limit 生效', () => {
    const rows = [row({ id: 1 }), row({ id: 2 }), row({ id: 3 }), row({ id: 4 })]
    expect(mapRecommendRows(rows, { limit: 2 })).toHaveLength(2)
  })
})

describe('buildImportSpots', () => {
  it('按名字+坐标去重、跳过无坐标项、最多 12 处', () => {
    const spots = buildImportSpots({
      items: [
        { dayIndex: 0, title: '洱海', type: 'SPOT', place: '洱海', lat: 25.7, lng: 100.2 },
        { dayIndex: 0, title: '洱海', type: 'SPOT', place: '洱海', lat: 25.7, lng: 100.2 },
        { dayIndex: 1, title: '只有文本没有坐标', type: 'SPOT' },
      ],
    })
    expect(spots).toEqual([{ name: '洱海', lat: 25.7, lng: 100.2 }])
  })
})

describe('importDateRange', () => {
  it('按天数生成从今天起的区间', () => {
    const range = importDateRange(3, new Date(2026, 11, 5))
    expect(range).toEqual({ startDate: '2026-12-05', endDate: '2026-12-07' })
  })
})