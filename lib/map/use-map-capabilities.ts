'use client'

import { useEffect, useState } from 'react'
import { apiUrl } from '@/lib/api-base'
import { isAmapConfigured } from './amap-loader'
import type { MapCapabilities } from './types'

/** 远端开关缓存 5 分钟（与 /api/map/flags 的 Cache-Control 对齐） */
const CACHE_TTL_MS = 5 * 60 * 1000
interface CachedFlags {
  value: Omit<MapCapabilities, 'keyConfigured'>
  at: number
}
let cache: CachedFlags | null = null

const DEGRADED: Omit<MapCapabilities, 'keyConfigured'> = {
  enabled: false,
  searchEnabled: false,
  regeoEnabled: false,
  degradeReason: '地图服务暂不可用',
}

/** 测试/登出用：清掉远端开关缓存 */
export function resetMapFlagsCache(): void {
  cache = null
}

async function fetchFlags(): Promise<Omit<MapCapabilities, 'keyConfigured'>> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.value
  try {
    const res = await fetch(apiUrl('/api/map/flags'), { credentials: 'include' })
    if (!res.ok) throw new Error('flags ' + res.status)
    const data = (await res.json()) as Partial<MapCapabilities>
    const value = {
      enabled: Boolean(data.enabled),
      searchEnabled: Boolean(data.searchEnabled),
      regeoEnabled: Boolean(data.regeoEnabled),
      degradeReason: typeof data.degradeReason === 'string' ? data.degradeReason : undefined,
    }
    cache = { value, at: Date.now() }
    return value
  } catch {
    // 接口不可用（离线/静态壳跨域失败）时**不缓存失败**，但仍给安全降级值
    return DEGRADED
  }
}

/**
 * 读取地图能力（客户端）。
 *  · keyConfigured 来自构建期环境变量（同步，SSR 一致：首帧 false → 挂载后可能变 true）；
 *  · 其余三项来自服务端开关（异步，失败即降级，绝不抛）。
 */
export function useMapCapabilities(): { capabilities: MapCapabilities; loading: boolean } {
  const [remote, setRemote] = useState<Omit<MapCapabilities, 'keyConfigured'>>(DEGRADED)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    void fetchFlags().then((value) => {
      if (cancelled) return
      setRemote(value)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const keyConfigured = isAmapConfigured()
  return {
    capabilities: { ...remote, keyConfigured, enabled: keyConfigured && remote.enabled },
    loading,
  }
}