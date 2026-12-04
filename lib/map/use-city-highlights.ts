'use client'

import { useEffect, useState } from 'react'
import { apiUrl } from '@/lib/api-base'
import type { CityHighlights } from './city-highlights'

/**
 * 城市景点数据（客户端 hook）
 * ============================================================================
 *  · 输入城市名 → 调自有代理 `/api/map/city-highlights`（服务端持有 Web 服务 Key）；
 *  · 300ms 防抖：用户逐字输入城市名时不要每个字符都打一次接口（烧配额）；
 *  · 降级：未配置 Key / 超限 / 网络错误 → `degraded=true`，UI 退回离线示意图（不报错弹窗）。
 */
export function useCityHighlights(
  city: string | null | undefined,
  /** 门控：抽屉关闭/页面不可见时不要发请求（一次选城 2 次上游调用，别白烧配额） */
  enabled = true,
): {
  data: CityHighlights | null
  loading: boolean
  degraded: boolean
} {
  const [data, setData] = useState<CityHighlights | null>(null)
  const [loading, setLoading] = useState(false)
  const [degraded, setDegraded] = useState(false)

  useEffect(() => {
    const name = (city || '').trim()
    setData(null)
    setDegraded(false)
    if (!enabled || !name) return
    let cancelled = false
    setLoading(true)
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(apiUrl('/api/map/city-highlights?city=' + encodeURIComponent(name)), {
          credentials: 'include',
        })
        const json = (await res.json().catch(() => null)) as
          | (CityHighlights & { degraded?: boolean })
          | null
        if (cancelled) return
        if (!res.ok || !json || json.degraded || !Array.isArray(json.attractions)) {
          setDegraded(true)
          return
        }
        setData({
          city: json.city,
          center: json.center,
          bounds: json.bounds ?? null,
          attractions: json.attractions,
          counts: json.counts ?? { fiveA: 0, themePark: 0, scenic: 0 },
        })
      } catch {
        if (!cancelled) setDegraded(true)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }, 300)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [city, enabled])

  return { data, loading, degraded }
}