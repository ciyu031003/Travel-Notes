'use client'

import { useEffect, useState } from 'react'
import { fetchCityDistrictBounds } from './city-district'
import type { CityBounds } from './city-highlights'

/**
 * 城市行政区边界（客户端 DistrictSearch）
 * · 会话级缓存：同一城市只查一次（城市不变、组件反复挂载也不重复消耗配额）；
 * · 失败缓存为 null，避免离线时每次挂载都等超时；
 * · 只在 enabled（地图已启用/城市已知）时发起。
 */
const cache = new Map<string, CityBounds | null>()

export function useCityDistrictBounds(city: string | null | undefined, enabled: boolean): CityBounds | null {
  const name = (city || '').trim()
  const [bounds, setBounds] = useState<CityBounds | null>(() => (name ? cache.get(name) ?? null : null))

  useEffect(() => {
    if (!enabled || !name) {
      setBounds(null)
      return
    }
    if (cache.has(name)) {
      setBounds(cache.get(name) ?? null)
      return
    }
    let cancelled = false
    fetchCityDistrictBounds(name)
      .then((result) => {
        cache.set(name, result)
        if (!cancelled) setBounds(result)
      })
      .catch(() => {
        cache.set(name, null)
        if (!cancelled) setBounds(null)
      })
    return () => {
      cancelled = true
    }
  }, [name, enabled])

  return bounds
}
