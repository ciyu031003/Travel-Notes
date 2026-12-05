import { describe, expect, it } from 'vitest'
import { fitViewportForPoints, splitOutliers, zoomForFit, zoomForSpan } from '@/lib/map/fit-places'

/** 大理一带的 10 个景点（同城，跨度 ~0.4°） */
const DALI = [
  { lat: 25.6065, lng: 100.2676 },
  { lat: 25.7489, lng: 100.1782 },
  { lat: 25.8496, lng: 100.1265 },
  { lat: 25.6336, lng: 100.1151 },
  { lat: 25.5932, lng: 100.2301 },
  { lat: 25.6821, lng: 100.1927 },
  { lat: 25.5581, lng: 100.2411 },
  { lat: 25.7014, lng: 100.1603 },
  { lat: 25.6402, lng: 100.3012 },
  { lat: 25.5865, lng: 100.1846 },
]

describe('fitViewportForPoints', () => {
  it('同城 10 个景点：城市级视野（zoom >= 10），不出现全国视野', () => {
    const view = fitViewportForPoints(DALI)
    expect(view).not.toBeNull()
    expect(view!.outliers).toHaveLength(0)
    expect(view!.zoom).toBeGreaterThanOrEqual(10)
    expect(view!.center.lat).toBeGreaterThan(25.5)
    expect(view!.center.lat).toBeLessThan(25.9)
  })

  it('混入异常坐标（如 0,0 / 印度）：异常点被剔除，视野仍是城市', () => {
    const withNoise = [...DALI, { lat: 0, lng: 0 }, { lat: 20.5937, lng: 78.9629 }]
    const view = fitViewportForPoints(withNoise)!
    expect(view.outliers).toHaveLength(2)
    expect(view.inliers).toHaveLength(10)
    expect(view.zoom).toBeGreaterThanOrEqual(10)
  })

  it('跨城行程（北京 + 上海 + 广州）不会被误删', () => {
    const cities = [
      { lat: 39.9, lng: 116.4 },
      { lat: 31.23, lng: 121.47 },
      { lat: 23.13, lng: 113.26 },
    ]
    const { inliers, outliers } = splitOutliers(cities)
    expect(outliers).toHaveLength(0)
    expect(inliers).toHaveLength(3)
  })

  it('单点 / 空数组', () => {
    expect(fitViewportForPoints([])).toBeNull()
    const single = fitViewportForPoints([{ lat: 25.6, lng: 100.2 }])!
    expect(single.zoom).toBe(13)
    expect(single.center).toEqual({ lat: 25.6, lng: 100.2 })
  })

  it('zoomForFit：330x148 容器里 0.35° 跨度的大理景点 → 城市级小数 zoom（8.5~9.2）', () => {
    const zoom = zoomForFit(0.35, 0.19, 330, 148, 25.75)
    expect(zoom).toBeGreaterThanOrEqual(8.2)
    expect(zoom).toBeLessThanOrEqual(8.8)
  })

  it('zoomForFit：跨省行程（y 跨度 16°）→ 国家级 zoom（<=6.5）', () => {
    expect(zoomForFit(16, 18, 330, 148, 35)).toBeLessThanOrEqual(6.5)
  })

  it('zoomForSpan 单调递减', () => {
    expect(zoomForSpan(0.01)).toBeGreaterThan(zoomForSpan(0.5))
    expect(zoomForSpan(0.5)).toBeGreaterThan(zoomForSpan(5))
  })
})