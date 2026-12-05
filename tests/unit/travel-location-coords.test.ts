import { describe, expect, it } from 'vitest'
import { hasLocationCoords, normalizeLocationCoords } from '@/lib/modules/travel/location-coords'

describe('normalizeLocationCoords', () => {
  it('成对合法坐标：保留 6 位小数', () => {
    expect(normalizeLocationCoords(25.5912345678, 100.2312345678)).toEqual({ locationLat: 25.591235, locationLng: 100.231235 })
  })

  it('只有一半 / 非数字 / 越界：整对丢弃', () => {
    expect(normalizeLocationCoords(25.5, null)).toEqual({ locationLat: null, locationLng: null })
    expect(normalizeLocationCoords('25.5', 100)).toEqual({ locationLat: null, locationLng: null })
    expect(normalizeLocationCoords(120, 200)).toEqual({ locationLat: null, locationLng: null })
    expect(normalizeLocationCoords(Number.NaN, Number.POSITIVE_INFINITY)).toEqual({ locationLat: null, locationLng: null })
  })

  it('haseLocationCoords：只有 undefined 算未提供', () => {
    expect(hasLocationCoords(undefined, undefined)).toBe(false)
    expect(hasLocationCoords(null, null)).toBe(true)
    expect(hasLocationCoords(25, 100)).toBe(true)
  })
})
