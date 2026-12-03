import { describe, expect, it } from 'vitest'
import { planRouteOf, type RoutablePlanItem } from '@/lib/map/plan-route'

function item(partial: Partial<RoutablePlanItem> & { id: number }): RoutablePlanItem {
  return { sortOrder: partial.id, ...partial }
}

describe('planRouteOf', () => {
  it('优先用落库坐标，其次按 place 文本用本地城市表兜底', () => {
    const { places, unresolved } = planRouteOf([
      item({ id: 1, place: '大理古城', lat: 25.69, lng: 100.16 }),
      item({ id: 2, place: '青岛' }),
    ])
    expect(places).toHaveLength(2)
    expect(places[0]).toMatchObject({ name: '大理古城', lat: 25.69, lng: 100.16, source: 'manual' })
    expect(places[1].source).toBe('city')
    expect(unresolved).toHaveLength(0)
  })

  it('无法解析的地点进 unresolved，不硬塞坐标', () => {
    const { places, unresolved } = planRouteOf([item({ id: 1, place: '青海湖' }), item({ id: 2, place: '不存在的地方' })])
    expect(places).toHaveLength(0)
    expect(unresolved.map((u) => u.id)).toEqual([1, 2])
  })

  it('按 sortOrder 排序，而不是数组顺序', () => {
    const { places } = planRouteOf([
      item({ id: 2, place: '大理', sortOrder: 2 }),
      item({ id: 1, place: '青岛', sortOrder: 1 }),
    ])
    expect(places.map((p) => p.name)).toEqual(['青岛', '大理'])
  })

  it('相邻重复坐标会去重（同城多块不叠编号）', () => {
    const { places } = planRouteOf([
      item({ id: 1, place: '大理', lat: 25.59, lng: 100.23 }),
      item({ id: 2, place: '大理古城', lat: 25.59, lng: 100.23 }),
      item({ id: 3, place: '洱海', lat: 25.7, lng: 100.2 }),
    ])
    expect(places).toHaveLength(2)
  })

  it('非法坐标忽略并走文本兜底', () => {
    const { places } = planRouteOf([item({ id: 1, place: '大理', lat: Number.NaN, lng: 999 })])
    expect(places).toHaveLength(1)
    expect(places[0].source).toBe('city')
  })
})
