import { describe, it, expect } from 'vitest'
import { resolvePlaceFromLocationText, resolveTravelLocations } from '@/lib/map/city-coords'

describe('resolvePlaceFromLocationText', () => {
  it('城市名 → GCJ-02 城市中心点', () => {
    const place = resolvePlaceFromLocationText('大理')
    expect(place).not.toBeNull()
    expect(place?.coordSys).toBe('gcj02')
    expect(place?.source).toBe('city')
    expect(place?.city).toBe('大理')
    // I1：返回的是**转换后的 GCJ-02**（原始 WGS 城市表值 25.5927 / 100.233 不再直接落库）
    expect(place?.lat).toBeCloseTo(25.58967, 4)
    expect(place?.lng).toBeCloseTo(100.2341, 4)
    expect(Math.abs((place?.lat || 0) - 25.5927)).toBeGreaterThan(0.001)
    expect(place?.province).toContain('云南')
  })

  it('带行政后缀/前缀的写法也能命中（复用 findCityByName 的四种策略）', () => {
    expect(resolvePlaceFromLocationText('南京市玄武区')?.city).toBe('南京')
    expect(resolvePlaceFromLocationText('中国·青岛')?.city).toBe('青岛')
  })

  it('空/未命中返回 null（不猜、不抛）', () => {
    expect(resolvePlaceFromLocationText('')).toBeNull()
    expect(resolvePlaceFromLocationText(null)).toBeNull()
    expect(resolvePlaceFromLocationText('   ')).toBeNull()
    expect(resolvePlaceFromLocationText('不存在的火星基地')).toBeNull()
  })
})

describe('resolveTravelLocations', () => {
  it('批量分离命中与未命中，并保留原文本', () => {
    const result = resolveTravelLocations([
      { id: 1, location: '大理' },
      { id: 2, location: '不存在的地方' },
      { id: 3, location: null },
    ])
    expect(result.resolved.map((r) => r.id)).toEqual([1])
    expect(result.resolved[0].place.city).toBe('大理')
    expect(result.unresolved.map((r) => r.id)).toEqual([2, 3])
  })
})