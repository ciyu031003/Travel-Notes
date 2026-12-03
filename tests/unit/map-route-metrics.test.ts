import { describe, expect, it } from 'vitest'
import { estimateMinutes, formatDistance, formatDuration, formatLeg, haversineKm, routeLegs } from '@/lib/map/route-metrics'

describe('route-metrics', () => {
  it('Haversine 距离与常识一致（北京→上海约 1067km）', () => {
    const km = haversineKm({ lat: 39.9042, lng: 116.4074 }, { lat: 31.2304, lng: 121.4737 })
    expect(km).toBeGreaterThan(1040)
    expect(km).toBeLessThan(1090)
  })

  it('同一点距离为 0', () => {
    expect(haversineKm({ lat: 25.59, lng: 100.23 }, { lat: 25.59, lng: 100.23 })).toBe(0)
  })

  it('耗时按距离分段速度估算，且有下限', () => {
    expect(estimateMinutes(0)).toBe(0)
    expect(estimateMinutes(0.01)).toBe(6)
    // 24km → 28km/h 档：ceil(24/28*60)=52 + 5 = 57
    expect(estimateMinutes(24)).toBe(57)
    // 142km → 55km/h 档：ceil(142/55*60)=155 + 5 = 160
    expect(estimateMinutes(142)).toBe(160)
    // 341km → 75km/h 档：ceil(341/75*60)=273 + 5 = 278
    expect(estimateMinutes(341)).toBe(278)
  })

  it('routeLegs 只连接相邻点；含非法坐标的那一段跳过，不硬算', () => {
    const legs = routeLegs([
      { lat: 25.59, lng: 100.23 },
      { lat: 25.7, lng: 100.19 },
      { lat: Number.NaN, lng: 100.1 },
      { lat: 26.87, lng: 100.23 },
    ])
    // (0→1) 合法；1→2、2→3 含 NaN → 跳过（调用方本来就只传已定位的点，这里是兜底）
    expect(legs).toHaveLength(1)
    expect(legs[0]).toMatchObject({ fromIndex: 0, toIndex: 1 })
    expect(routeLegs([{ lat: 1, lng: 1 }])).toEqual([])
    expect(routeLegs([{ lat: 25.59, lng: 100.23 }, { lat: 25.7, lng: 100.19 }, { lat: 26.87, lng: 100.23 }])).toHaveLength(2)
  })

  it('格式化：米/公里、分钟/小时', () => {
    expect(formatDistance(0.8)).toBe('800 米')
    expect(formatDistance(14.04)).toBe('14.0 公里')
    expect(formatDistance(1067.2)).toBe('1067 公里')
    expect(formatDuration(42)).toBe('42 分钟')
    expect(formatDuration(60)).toBe('1 小时')
    expect(formatDuration(178)).toBe('2 小时 58 分钟')
    expect(formatLeg({ fromIndex: 0, toIndex: 1, km: 14.04, minutes: 42 })).toBe('14.0 公里 · 42 分钟')
  })
})