import { describe, expect, it } from 'vitest'
import { sanitizeTravelPlaces, MAX_TRAVEL_PLACES } from '@/lib/travel/travel-places'

describe('sanitizeTravelPlaces', () => {
  it('保留合法地点并按坐标去重', () => {
    const places = sanitizeTravelPlaces([
      { name: '大理', lat: 25.5912345, lng: 100.2312345, city: '大理', kind: 'city' },
      { name: '大理古城', lat: 25.5912345, lng: 100.2312345, city: '大理' },
    ])
    expect(places).toHaveLength(1)
    expect(places[0]).toMatchObject({ name: '大理', lat: 25.591235, lng: 100.231235, kind: 'city' })
  })

  it('非法坐标置空、空名丢弃', () => {
    const places = sanitizeTravelPlaces([{ name: '' }, { name: '青岛', lat: 999, lng: 'x' }, { name: '昆明', lat: 24.88, lng: 102.83 }, { name: '半坐标', lat: 30, lng: 'bad' }])
    expect(places).toHaveLength(3)
    // 半坐标（只有一个合法）也要整对置空：否则会被当地图上的真实 (0,0) 坐标
    expect(places[0]).toMatchObject({ name: '青岛', lat: null, lng: null })
    expect(places[2]).toMatchObject({ name: '半坐标', lat: null, lng: null })
    expect(places[1].lat).toBe(24.88)
  })

  it('截断到上限、超长名字截断', () => {
    const many = Array.from({ length: MAX_TRAVEL_PLACES + 5 }, (_, index) => ({ name: '城市' + index, lat: index, lng: index }))
    expect(sanitizeTravelPlaces(many)).toHaveLength(MAX_TRAVEL_PLACES)
    const longName = sanitizeTravelPlaces([{ name: '很'.repeat(120) }])
    expect(longName[0].name).toHaveLength(80)
  })

  it('非数组输入返回空数组', () => {
    expect(sanitizeTravelPlaces(null)).toEqual([])
    expect(sanitizeTravelPlaces({ v: 1 })).toEqual([])
  })
})
