import { describe, expect, it } from 'vitest'
import { boundsFromDistrictResult, boundsCenter } from '@/lib/map/city-district'

describe('city-district · boundsFromDistrictResult', () => {
  it('解析 [lng,lat] 点串数组，得到 bbox（多段取并集）', () => {
    const bounds = boundsFromDistrictResult({
      districtList: [
        {
          boundaries: [
            [[116.1, 39.7], [116.6, 39.7], [116.6, 40.2], [116.1, 40.2]],
            [[115.8, 40.3], [116.2, 40.3], [116.2, 40.9]],
          ],
        },
      ],
    })
    expect(bounds).toEqual({ minLat: 39.7, maxLat: 40.9, minLng: 115.8, maxLng: 116.6 })
  })

  it('兼容 {lng,lat} 对象点（不同 SDK 版本返回形状不同）', () => {
    const bounds = boundsFromDistrictResult({
      districtList: [{ boundaries: [[{ lng: 120.1, lat: 30.2 }, { lng: 120.4, lat: 30.5 }]] }],
    })
    expect(bounds).toEqual({ minLat: 30.2, maxLat: 30.5, minLng: 120.1, maxLng: 120.4 })
  })

  it('没有边界 / 退化成一个点 / 非法坐标 → null（调用方回退到景点包围盒）', () => {
    expect(boundsFromDistrictResult(null)).toBeNull()
    expect(boundsFromDistrictResult({ districtList: [] })).toBeNull()
    expect(boundsFromDistrictResult({ districtList: [{ boundaries: [] }] })).toBeNull()
    expect(boundsFromDistrictResult({ districtList: [{ boundaries: [[[120, 30]]] }] })).toBeNull()
    expect(boundsFromDistrictResult({ districtList: [{ boundaries: [[[999, 999]]] }] })).toBeNull()
  })

  it('boundsCenter 取 bbox 中点', () => {
    expect(boundsCenter({ minLat: 30, maxLat: 32, minLng: 118, maxLng: 120 })).toEqual({ lat: 31, lng: 119 })
  })
})
