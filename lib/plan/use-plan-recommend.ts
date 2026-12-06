'use client'

import { useEffect, useRef, useState } from 'react'
import { apiUrl } from '@/lib/api-base'
import type { RecommendedPlan } from '@/lib/modules/space/plan-recommend'

export interface PlanRecommendState {
  items: RecommendedPlan[]
  loading: boolean
  degraded: boolean
  reason: string
}

/**
 * 其他人的同地行程推荐（旅行圈公开内容）
 * · 防抖 500ms：用户还在敲目的地时不发请求；
 * · 目的地 <2 字、编辑已有计划、或组件卸载时不请求；
 * · 失败一律空列表 + degraded，不挡创建计划。
 */
export function usePlanRecommend(
  destination: string,
  enabled: boolean,
  days?: number | null,
  budget?: number | null,
): PlanRecommendState {
  const [items, setItems] = useState<RecommendedPlan[]>([])
  const [loading, setLoading] = useState(false)
  const [degraded, setDegraded] = useState(false)
  const [reason, setReason] = useState('')
  const requestedRef = useRef('')
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    const keyword = destination.trim()
    if (!enabled || keyword.length < 2) {
      setItems([])
      setLoading(false)
      setDegraded(false)
      setReason('')
      return
    }
    const signature = keyword + '|' + (days ?? '') + '|' + (budget ?? '')
    if (requestedRef.current === signature) return
    requestedRef.current = signature
    const timer = window.setTimeout(() => {
      setLoading(true)
      const params = new URLSearchParams({ destination: keyword })
      if (days && days > 0) params.set('days', String(days))
      if (budget && budget > 0) params.set('budget', String(Math.round(budget)))
      void (async () => {
        try {
          const res = await fetch(apiUrl('/api/plans/recommend?' + params.toString()), { credentials: 'include' })
          const json = (await res.json().catch(() => ({}))) as { items?: RecommendedPlan[]; degraded?: boolean; reason?: string }
          if (!mountedRef.current) return
          setItems(Array.isArray(json.items) ? json.items : [])
          setDegraded(Boolean(json.degraded))
          setReason(json.reason || '')
        } catch {
          if (mountedRef.current) {
            setItems([])
            setDegraded(true)
            setReason('推荐暂时不可用')
          }
        } finally {
          if (mountedRef.current) setLoading(false)
        }
      })()
    }, 500)
    return () => window.clearTimeout(timer)
  }, [destination, enabled, days, budget])

  return { items, loading, degraded, reason }
}