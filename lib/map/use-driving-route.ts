'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { apiUrl } from '@/lib/api-base'
import type { GeoPoint } from './route-metrics'

export interface DrivingLegResult {
  km: number
  minutes: number
  path: Array<{ lat: number; lng: number }>
}

export interface DrivingRouteState {
  /** 与相邻点一一对应；null = 该段没拿到真实路线（调用方回退估算） */
  legs: Array<DrivingLegResult | null> | null
  loading: boolean
  /** 至少一段降级（配额/网络/服务不可用） */
  degraded: boolean
}

/**
 * 真实驾车路线（服务端代理 /api/map/route）
 * ============================================================================
 * · 输入相邻停留点，输出每段的真实距离/耗时/路线点；
 * · 失败/降级时 legs=null，调用方继续用 routeLegs() 的估算（地图不会因此空白）；
 * · 请求去重：同一组坐标只请求一次（坐标串作为 key），避免 React 重渲染反复扣配额。
 */
export function useDrivingRoute(points: readonly GeoPoint[], enabled = true): DrivingRouteState {
  const signature = useMemo(
    () => points.map((p) => p.lat.toFixed(5) + ',' + p.lng.toFixed(5)).join(';'),
    [points],
  )
  const [legs, setLegs] = useState<Array<DrivingLegResult | null> | null>(null)
  const [loading, setLoading] = useState(false)
  const [degraded, setDegraded] = useState(false)
  const requestedRef = useRef<string>('')
  /**
   * 挂载标记：**不能**用 effect 的 cleanup 取消请求。
   * React 开发模式（StrictMode）会把 effect 跑两遍：第一次 cleanup 若置 cancelled=true，
   * 而第二次又因「同 signature 已请求」提前 return，响应回来时就没人接 → 真实路线永远不生效
   * （表现：控制台明明看到 /api/map/route 200，界面却一直是估算值）。
   */
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    if (!enabled || points.length < 2) {
      setLegs(null)
      setLoading(false)
      setDegraded(false)
      return
    }
    if (requestedRef.current === signature) return
    requestedRef.current = signature
    const rawLegs = []
    for (let index = 1; index < points.length; index += 1) {
      rawLegs.push({ from: points[index - 1], to: points[index] })
    }
    setLoading(true)
    void (async () => {
      try {
        const res = await fetch(apiUrl('/api/map/route'), {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ legs: rawLegs }),
        })
        const json = (await res.json().catch(() => ({}))) as {
          legs?: Array<DrivingLegResult | null>
          degraded?: boolean
        }
        if (!mountedRef.current) return
        if (!res.ok || !Array.isArray(json.legs)) {
          setLegs(null)
          setDegraded(true)
          return
        }
        setLegs(json.legs)
        setDegraded(Boolean(json.degraded))
      } catch {
        if (mountedRef.current) {
          setLegs(null)
          setDegraded(true)
        }
      } finally {
        if (mountedRef.current) setLoading(false)
      }
    })()
    // points 的具体内容由 signature 表达，避免数组引用变化导致重复请求
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, enabled])

  return { legs, loading, degraded }
}