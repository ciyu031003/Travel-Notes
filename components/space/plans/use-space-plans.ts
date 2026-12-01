'use client'

import { useCallback, useEffect, useState } from 'react'
import { apiUrl } from '@/lib/api-base'
import { errorMessageOf, type SpacePlan } from './plan-types'

/**
 * 空间旅行计划列表的**共享取数层**（M3 · 我的空间 Bento 总览）。
 *
 * 为什么把它从 SpacePlanSection 里抽出来：M3 要在页面顶部的 Bento 总览里显示
 * 「计划数 / N 天 / 已填 x/y 项」，而计划列表区块自己也要同一份数据。
 * 如果两处各 fetch 一次，会多打一个请求、且两块数字可能短暂不一致。
 *
 * 语义（与重构前的 SpacePlanSection 完全一致，只是搬了位置）：
 *   · 模块级快照：同一空间第二次进入立刻有完整列表（返回详情页不再闪骨架）；
 *   · 快照存在时后台静默刷新（SWR），刷新失败不打断阅读；
 *   · **in-flight 去重**：Bento 与计划区块在同一帧挂载，共享同一个 Promise，
 *     全程只有一个网络请求（这是本文件存在的核心理由）；
 *   · 发布订阅：任一实例 reload 成功后，其它实例同步更新（新建/删除计划后
 *     顶部数字与列表不会各说各话）。
 *
 * 视觉与路由都不在这里：本文件只负责「同一份数据一次请求」。
 */

/** spaceId → 最近一次成功结果 */
const plansCache = new Map<number, SpacePlan[]>()
/** spaceId → 正在飞的请求（Bento 与区块共享同一次请求） */
const inFlight = new Map<number, Promise<SpacePlan[]>>()
/** spaceId → 订阅者（多实例同步） */
const listeners = new Map<number, Set<(plans: SpacePlan[]) => void>>()

function publish(spaceId: number, plans: SpacePlan[]) {
  plansCache.set(spaceId, plans)
  const set = listeners.get(spaceId)
  if (!set) return
  // 用 forEach 而不是 for...of：项目的 tsconfig target 没开 downlevelIteration，
  // 直接迭代 Set 会触发 TS2802（同样的写法在本项目其它文件里也都避开）
  set.forEach((fn) => fn(plans))
}

async function requestPlans(spaceId: number): Promise<SpacePlan[]> {
  const res = await fetch(apiUrl(`/api/spaces/${spaceId}/plans`), { credentials: 'include' })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || '加载旅行计划失败')
  const next = Array.isArray(json.plans) ? (json.plans as SpacePlan[]) : []
  publish(spaceId, next)
  return next
}

/** 读快照（不触发请求）：Bento 首帧要判断「有快照就直接显示数字」 */
export function peekPlans(spaceId: number): SpacePlan[] | null {
  return plansCache.get(spaceId) ?? null
}

/**
 * 取计划列表。
 * @param force false 时有快照直接返回（同步 resolve），true 时强制重新请求
 */
export function loadSpacePlans(spaceId: number, force = false): Promise<SpacePlan[]> {
  if (!force) {
    const cached = plansCache.get(spaceId)
    if (cached) return Promise.resolve(cached)
  }
  const running = inFlight.get(spaceId)
  if (running) return running
  const task = requestPlans(spaceId).finally(() => {
    inFlight.delete(spaceId)
  })
  inFlight.set(spaceId, task)
  return task
}

export interface SpacePlansState {
  plans: SpacePlan[]
  /** 首次加载（没有快照）中；有快照的后台刷新不算 loading，界面不闪 */
  loading: boolean
  /** 只有首次加载失败才有值（有快照时刷新失败静默保留旧列表） */
  error: string
  reload: (opts?: { silent?: boolean }) => Promise<void>
}

export function useSpacePlans(spaceId: number): SpacePlansState {
  const [plans, setPlans] = useState<SpacePlan[]>(() => plansCache.get(spaceId) ?? [])
  const [loading, setLoading] = useState(() => !plansCache.has(spaceId))
  const [error, setError] = useState('')

  // 订阅其它实例的更新（Bento / 列表区块同屏时数字同步）
  useEffect(() => {
    const set = listeners.get(spaceId) ?? new Set<(plans: SpacePlan[]) => void>()
    const fn = (next: SpacePlan[]) => {
      setPlans(next)
      setLoading(false)
      setError('')
    }
    set.add(fn)
    listeners.set(spaceId, set)
    return () => {
      set.delete(fn)
      if (set.size === 0) listeners.delete(spaceId)
    }
  }, [spaceId])

  // 首次进入（或切换空间）：有快照先渲染快照，再后台刷新
  useEffect(() => {
    let alive = true
    const cached = plansCache.get(spaceId)
    if (cached) setPlans(cached)
    void loadSpacePlans(spaceId)
      .then((next) => {
        if (!alive) return
        setPlans(next)
        setError('')
      })
      .catch((e) => {
        if (!alive) return
        if (!plansCache.has(spaceId)) setError(errorMessageOf(e, '加载旅行计划失败'))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [spaceId])

  const reload = useCallback(
    async (opts: { silent?: boolean } = {}) => {
      if (!opts.silent) setError('')
      try {
        const next = await loadSpacePlans(spaceId, true)
        setPlans(next)
      } catch (e) {
        if (!plansCache.has(spaceId)) setError(errorMessageOf(e, '加载旅行计划失败'))
      } finally {
        setLoading(false)
      }
    },
    [spaceId],
  )

  return { plans, loading, error, reload }
}
