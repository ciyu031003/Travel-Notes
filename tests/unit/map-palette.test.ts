import { describe, it, expect } from 'vitest'
import { MAP_DAY_COLORS, dayColor, formatDayKm } from '@/lib/map/map-palette'

describe('地图天数色板', () => {
  it('第 1 天用主色，第 9 天循环回第 1 天', () => {
    expect(dayColor(0)).toBe(MAP_DAY_COLORS[0].light)
    expect(dayColor(8)).toBe(MAP_DAY_COLORS[0].light)
    expect(dayColor(9)).toBe(MAP_DAY_COLORS[1].light)
  })

  it('暗色返回暗色变体，空值回退第 1 天', () => {
    expect(dayColor(0, true)).toBe(MAP_DAY_COLORS[0].dark)
    expect(dayColor(null)).toBe(MAP_DAY_COLORS[0].light)
  })

  it('距离胶囊：<10km 一位小数，其余取整，0 空串', () => {
    expect(formatDayKm(9.94)).toBe('9.9km')
    expect(formatDayKm(10.2)).toBe('10km')
    expect(formatDayKm(0)).toBe('')
    expect(formatDayKm(Number.NaN)).toBe('')
  })
})
