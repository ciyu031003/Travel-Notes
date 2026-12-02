import { describe, it, expect } from 'vitest'
import { matchArtifactCity, matchArtifactCities } from '@/lib/map/offline-projection'
import type { ArtifactCity } from '@/lib/map-artifact'
import type { PlaceRef } from '@/lib/map/types'

const cities: ArtifactCity[] = [
  { id: 'dali', name: '大理', p: 'yunnan', x: 120, y: 300 },
  { id: 'qingdao', name: '青岛', p: 'shandong', x: 300, y: 180 },
]

function place(partial: Partial<PlaceRef> & { name: string }): PlaceRef {
  return { lat: 25.6, lng: 100.2, coordSys: 'gcj02', source: 'city', ...partial }
}

describe('matchArtifactCity', () => {
  it('优先用 place.city 精确匹配', () => {
    expect(matchArtifactCity(cities, place({ name: '洱海', city: '大理' }))?.name).toBe('大理')
  })

  it('city 缺失时用 name 精确匹配', () => {
    expect(matchArtifactCity(cities, place({ name: '青岛' }))?.name).toBe('青岛')
  })

  it('「云南 大理」这类带前缀文本走包含匹配', () => {
    expect(matchArtifactCity(cities, place({ name: '云南 大理' }))?.name).toBe('大理')
  })

  it('匹配不到返回 null（进文字列表，不硬塞坐标）', () => {
    expect(matchArtifactCity(cities, place({ name: '青海湖' }))).toBeNull()
  })
})

describe('matchArtifactCities', () => {
  it('分离可落点与不可落点', () => {
    const result = matchArtifactCities(cities, [place({ name: '大理' }), place({ name: '青海湖' })])
    expect(result.pinned).toHaveLength(1)
    expect(result.pinned[0].city.name).toBe('大理')
    expect(result.unpinned.map((p) => p.name)).toEqual(['青海湖'])
  })
})
