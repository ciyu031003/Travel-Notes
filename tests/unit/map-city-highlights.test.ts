import { describe, expect, it } from 'vitest'
import { classifyAttraction, clusterAttractions, mergeAttractions, summarizeAttractions, toAttraction, zoomForBounds } from '@/lib/map/city-highlights'

describe('city-highlights', () => {
  it('5A 优先：keytag/名称带 5A 归为 five-a', () => {
    expect(classifyAttraction({ name: '故宫博物院', keytag: '5A景区' })).toBe('five-a')
    expect(classifyAttraction({ name: '5A级景区·西湖' })).toBe('five-a')
  })

  it('游乐园按类型前缀或名称识别', () => {
    expect(classifyAttraction({ name: '某某乐园', type: '080501;体育休闲服务;娱乐场所' })).toBe('theme-park')
    expect(classifyAttraction({ name: '方特欢乐世界', type: '080301' })).toBe('theme-park')
  })

  it('其余归为 scenic（不让地图被图标淹没）', () => {
    expect(classifyAttraction({ name: '人民公园', type: '110101' })).toBe('scenic')
  })

  it('非法坐标/缺名丢弃', () => {
    expect(toAttraction({ name: '无坐标' })).toBeNull()
    expect(toAttraction({ lat: 25, lng: 100 })).toBeNull()
    expect(toAttraction({ name: '好', lat: 25.1, lng: 100.2 })).toMatchObject({ name: '好', category: 'scenic' })
  })

  it('聚类：5A 整体合成一枚带数字的徽章（北京 3 个 5A → 5A·3）', () => {
    const list = [
      toAttraction({ name: '故宫博物院', lat: 39.9163, lng: 116.3972, keytag: '5A景区' })!,
      toAttraction({ name: '天坛公园', lat: 39.8822, lng: 116.4066, keytag: '5A景区' })!,
      toAttraction({ name: '颐和园', lat: 39.9999, lng: 116.2755, keytag: '5A景区' })!,
      toAttraction({ name: '北京欢乐谷', lat: 39.8673, lng: 116.4969, type: '080501' })!,
      toAttraction({ name: '石景山游乐园', lat: 39.9129, lng: 116.2237, type: '080501' })!,
    ]
    const clusters = clusterAttractions(list, 0.04, ['five-a'])
    const fiveA = clusters.filter((cluster) => cluster.category === 'five-a')
    expect(fiveA).toHaveLength(1)
    expect(fiveA[0].count).toBe(3)
    expect(fiveA[0].names).toHaveLength(3)
    // 游乐园相距很远 → 保持两个独立徽章
    expect(clusters.filter((cluster) => cluster.category === 'theme-park')).toHaveLength(2)
  })

  it('由城市包围盒估算缩放档位（越大的城市 zoom 越小）', () => {
    expect(zoomForBounds(null)).toBe(11)
    expect(zoomForBounds({ minLat: 39.9, maxLat: 39.92, minLng: 116.39, maxLng: 116.42 })).toBe(14)
    expect(zoomForBounds({ minLat: 39.8, maxLat: 40.1, minLng: 116.2, maxLng: 116.7 })).toBe(11)
    expect(zoomForBounds({ minLat: 24, maxLat: 27, minLng: 100, maxLng: 104 })).toBe(8)
  })

  it('统计与去重（同名同坐标只留一条，截断到上限）', () => {
    const list = [
      toAttraction({ name: 'A', lat: 1, lng: 1, keytag: '5A景区' })!,
      toAttraction({ name: 'B', lat: 2, lng: 2, type: '080501' })!,
      toAttraction({ name: 'C', lat: 3, lng: 3 })!,
      toAttraction({ name: 'A', lat: 1, lng: 1, keytag: '5A景区' })!,
    ]
    const merged = mergeAttractions(list)
    expect(merged).toHaveLength(3)
    expect(summarizeAttractions(merged)).toEqual({ fiveA: 1, themePark: 1, scenic: 1 })
    expect(mergeAttractions(list, 2)).toHaveLength(2)
  })
})