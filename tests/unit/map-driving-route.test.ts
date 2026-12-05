import { describe, expect, it } from 'vitest'
import { parseDrivingRoute, thinPath } from '@/lib/map/amap-web'

const RAW = {
  status: '1',
  route: {
    paths: [
      {
        distance: '128400',
        duration: '7080',
        steps: [
          { polyline: '116.40,39.90;116.45,39.93;116.50,39.95' },
          { polyline: '116.50,39.95;116.55,39.98' },
        ],
      },
    ],
  },
}

describe('parseDrivingRoute', () => {
  it('解析距离/耗时/路线点（米→公里、秒→分钟向上取整、步骤点拼接）', () => {
    const route = parseDrivingRoute(RAW)
    expect(route).not.toBeNull()
    expect(route!.km).toBe(128.4)
    expect(route!.minutes).toBe(118)
    expect(route!.path).toHaveLength(5)
    expect(route!.path[0]).toEqual({ lat: 39.9, lng: 116.4 })
  })

  it('兼容直接在 path 上给 polyline 的响应', () => {
    const route = parseDrivingRoute({ route: { paths: [{ distance: '1000', duration: '600', polyline: '120.1,30.2;120.2,30.3' }] } })
    expect(route).toEqual({ km: 1, minutes: 10, path: [{ lat: 30.2, lng: 120.1 }, { lat: 30.3, lng: 120.2 }] })
  })

  it('缺字段/无效坐标/点数不足 → null（调用方回退估算）', () => {
    expect(parseDrivingRoute(null)).toBeNull()
    expect(parseDrivingRoute({})).toBeNull()
    expect(parseDrivingRoute({ route: { paths: [] } })).toBeNull()
    expect(parseDrivingRoute({ route: { paths: [{ distance: '0', duration: '0' }] } })).toBeNull()
    expect(parseDrivingRoute({ route: { paths: [{ distance: '100', duration: '60', steps: [{ polyline: 'oops' }] }] } })).toBeNull()
  })
})

describe('thinPath', () => {
  it('点数超限时等间隔抽稀并保留首尾', () => {
    const path = Array.from({ length: 500 }, (_, i) => ({ lat: 30 + i / 1000, lng: 120 + i / 1000 }))
    const thin = thinPath(path, 100)
    expect(thin).toHaveLength(100)
    expect(thin[0]).toEqual(path[0])
    expect(thin[99]).toEqual(path[499])
  })

  it('点数未超限时原样返回', () => {
    const path = [{ lat: 1, lng: 2 }, { lat: 3, lng: 4 }]
    expect(thinPath(path, 200)).toBe(path)
  })
})
