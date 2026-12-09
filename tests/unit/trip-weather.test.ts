import { describe, it, expect } from 'vitest'
import { formatWeatherLine, weatherCodeLabel } from '@/lib/modules/trips/weather.service'

describe('天气提醒文案', () => {
  it('WMO code 映射', () => {
    expect(weatherCodeLabel(0)).toBe('晴')
    expect(weatherCodeLabel(2)).toBe('多云')
    expect(weatherCodeLabel(61)).toBe('下雨')
    expect(weatherCodeLabel(95)).toBe('雷雨')
    expect(weatherCodeLabel(999)).toBe('天气多变')
  })

  it('温度/降水/天气一行', () => {
    expect(formatWeatherLine({ city: '大理', tMax: 18.4, tMin: 7.6, rainChance: 20, code: 1 })).toBe('大理 8~18°C，多云，降水 20%')
    expect(formatWeatherLine({ city: '丽江', tMax: 20, tMin: 9, rainChance: null, code: 0 })).toBe('丽江 9~20°C，晴')
  })
})
