import { describe, it, expect } from 'vitest'
import { distanceMeters, gcj02ToWgs84, isInChinaMainland, wgs84ToGcj02 } from '@/lib/map/gcj02'

describe('isInChinaMainland（多边形判定，不用外接矩形）', () => {
  it('中国大陆城市判为境内', () => {
    expect(isInChinaMainland({ lat: 39.908692, lng: 116.397477 })).toBe(true) // 北京
    expect(isInChinaMainland({ lat: 31.2304, lng: 121.4737 })).toBe(true) // 上海
    expect(isInChinaMainland({ lat: 25.5927, lng: 100.233 })).toBe(true) // 大理
    expect(isInChinaMainland({ lat: 19.2, lng: 109.7 })).toBe(true) // 海南（岛矩形）
  })

  it('海外城市判为境外（外接矩形会误判的这几个必须为 false）', () => {
    expect(isInChinaMainland({ lat: 35.0116, lng: 135.7681 })).toBe(false) // 京都
    expect(isInChinaMainland({ lat: 34.6937, lng: 135.5023 })).toBe(false) // 大阪
    expect(isInChinaMainland({ lat: 37.5665, lng: 126.978 })).toBe(false) // 首尔
    expect(isInChinaMainland({ lat: 21.0278, lng: 105.8342 })).toBe(false) // 河内
    expect(isInChinaMainland({ lat: 13.7563, lng: 100.5018 })).toBe(false) // 曼谷
    expect(isInChinaMainland({ lat: 35.68, lng: 139.76 })).toBe(false) // 东京
    expect(isInChinaMainland({ lat: 48.85, lng: 2.35 })).toBe(false) // 巴黎
  })

  it('非法数值判为境外（不崩）', () => {
    expect(isInChinaMainland({ lat: Number.NaN, lng: 116 })).toBe(false)
  })
})

describe('wgs84ToGcj02', () => {
  const beijingWgs = { lat: 39.908692, lng: 116.397477 }

  it('北京偏移量落在公开算法范围内（约 +0.0014 / +0.0062）', () => {
    const gcj = wgs84ToGcj02(beijingWgs)
    const dLat = gcj.lat - beijingWgs.lat
    const dLng = gcj.lng - beijingWgs.lng
    expect(dLat).toBeGreaterThan(0.0005)
    expect(dLat).toBeLessThan(0.005)
    expect(dLng).toBeGreaterThan(0.001)
    expect(dLng).toBeLessThan(0.01)
  })

  it('确定性：同样输入永远同样输出', () => {
    expect(wgs84ToGcj02(beijingWgs)).toEqual(wgs84ToGcj02(beijingWgs))
  })

  it('海外（京都/首尔/曼谷）原样返回，不做偏移', () => {
    for (const overseas of [
      { lat: 35.0116, lng: 135.7681 },
      { lat: 37.5665, lng: 126.978 },
      { lat: 13.7563, lng: 100.5018 },
    ]) {
      expect(wgs84ToGcj02(overseas)).toEqual(overseas)
    }
  })

  it('非法数值原样返回（不产生 NaN 炸弹）', () => {
    const bad = { lat: Number.NaN, lng: 116 }
    const out = wgs84ToGcj02(bad)
    expect(Number.isNaN(out.lat)).toBe(true)
  })
})

describe('gcj02ToWgs84', () => {
  it('往返误差小于 1e-6 度（迭代 3 次实测 ~1e-9 量级）', () => {
    const wgs = { lat: 39.908692, lng: 116.397477 }
    const back = gcj02ToWgs84(wgs84ToGcj02(wgs))
    expect(Math.abs(back.lat - wgs.lat)).toBeLessThan(1e-6)
    expect(Math.abs(back.lng - wgs.lng)).toBeLessThan(1e-6)
  })

  it('迭代次数非法/为 Infinity 时不死循环（回退到安全值）', () => {
    const wgs = { lat: 31.2304, lng: 121.4737 }
    const base = gcj02ToWgs84(wgs84ToGcj02(wgs), 3)
    expect(gcj02ToWgs84(wgs84ToGcj02(wgs), Number.POSITIVE_INFINITY)).toEqual(base)
    // 0 会被限幅到 1 次迭代：结果仍有限，且与 3 次迭代相差约 1.5m（5e-5 度内）
    const oneIter = gcj02ToWgs84(wgs84ToGcj02(wgs), 0)
    expect(Number.isFinite(oneIter.lat)).toBe(true)
    expect(Math.abs(oneIter.lat - base.lat)).toBeLessThan(5e-5)
    expect(Math.abs(oneIter.lng - base.lng)).toBeLessThan(5e-5)
  })

  it('海外原样返回', () => {
    const paris = { lat: 48.85, lng: 2.35 }
    expect(gcj02ToWgs84(paris)).toEqual(paris)
  })
})

describe('distanceMeters', () => {
  it('1 度纬度约 111km', () => {
    const d = distanceMeters({ lat: 30, lng: 120 }, { lat: 31, lng: 120 })
    expect(d).toBeGreaterThan(110000)
    expect(d).toBeLessThan(112500)
  })

  it('同一点距离为 0', () => {
    expect(distanceMeters({ lat: 25.59, lng: 100.23 }, { lat: 25.59, lng: 100.23 })).toBe(0)
  })
})