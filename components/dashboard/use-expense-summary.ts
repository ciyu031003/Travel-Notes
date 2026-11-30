'use client'

/**
 * 逐本旅行账本聚合（数据看板的「花费」口径）
 *
 * 为什么在前端聚合：仓库里没有「全部旅行花销合计」的接口 —— 只有
 * GET /api/travels/:id/expenses（单本旅行，见 app/api/travels/[id]/expenses/route.ts）。
 * 看板要展示「已记账花费合计 + 按月花费」，在不新增/不改动业务接口的前提下
 * （本任务写域只有 app/dashboard/**、components/dashboard/**），只能复用这个既有接口。
 *
 * 为了不把 N+1 请求变成体验问题，做了四件事：
 *  1. 延后发起：首屏先画（概览/趋势/城市位立刻可用），220ms 后才开始拉账本，
 *     花费位置先是骨架，到账后再填 —— 关键路径不被拖慢；
 *  2. 限量：最多统计最近 24 本旅行（MAX_TRAVELS），更多则只统计最近的，
 *     并在卡面注明「近 N 次」，不假装是全量；
 *  3. 并发受控：4 路并发（CONCURRENCY），不一次性打满移动端连接池；
 *  4. 缓存：同一批旅行（签名相同）在页面生命周期内只拉一次，5 分钟内有效。
 *
 * 遗留：真正的解法是给 /api/dashboard 增加 totalExpense / monthlyExpenses 字段
 * （一条 SQL 聚合），本次受写域限制未做，已在报告里列为遗留项。
 */
import { useEffect, useRef, useState } from 'react'
import { apiUrl } from '@/lib/api-base'
import { monthKeyOf } from './dashboard-data'
import type { ExpenseSummary } from './types'

/** 一次最多统计多少本旅行 */
const MAX_TRAVELS = 24
/** 并发路数 */
const CONCURRENCY = 4
/** 首屏之后多久再拉账本 */
const DEFER_MS = 220
/** 模块级缓存有效期 */
const CACHE_TTL_MS = 5 * 60 * 1000

interface RawExpense {
  amount?: number | string | null
  happenedAt?: string | null
}

interface RawExpensesPayload {
  expenses?: RawExpense[]
  total?: number
  budget?: number | null
}

export function emptyExpenseSummary(status: ExpenseSummary['status'] = 'idle'): ExpenseSummary {
  return {
    status,
    total: 0,
    count: 0,
    budgetTotal: 0,
    byMonth: {},
    travelsCounted: 0,
    truncated: false,
  }
}

function toNumber(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : 0
}

async function fetchTravelExpenses(id: number): Promise<RawExpensesPayload | null> {
  try {
    const res = await fetch(apiUrl('/api/travels/' + id + '/expenses'), {
      credentials: 'include',
      headers: { accept: 'application/json' },
    })
    if (!res.ok) return null
    const json = (await res.json()) as RawExpensesPayload | null
    return json && typeof json === 'object' ? json : null
  } catch {
    return null
  }
}

/** 受控并发的批量执行（不引依赖） */
async function runPool<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let cursor = 0
  const runners = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      results[index] = await worker(items[index])
    }
  })
  await Promise.all(runners)
  return results
}

/**
 * @param payloads 与 ids 一一对应的响应（null = 这本旅行拉取失败）
 * @param dates    旅行出发日期（账目缺少 happenedAt 时回退到出发月）
 */
function summarize(
  payloads: Array<RawExpensesPayload | null>,
  dates: Record<number, string | undefined>,
  ids: number[],
): ExpenseSummary {
  let total = 0
  let count = 0
  let budgetTotal = 0
  const byMonth: Record<string, number> = {}
  let okCount = 0

  ids.forEach((id, index) => {
    const payload = payloads[index]
    if (!payload) return
    okCount += 1
    const budget = payload.budget
    if (typeof budget === 'number' && Number.isFinite(budget)) budgetTotal += budget
    const fallbackMonth = monthKeyOf(dates[id])
    const expenses = Array.isArray(payload.expenses) ? payload.expenses : []
    for (const expense of expenses) {
      const amount = toNumber(expense.amount)
      if (amount === 0) continue
      total += amount
      count += 1
      const month = monthKeyOf(expense.happenedAt) ?? fallbackMonth
      if (month) byMonth[month] = (byMonth[month] ?? 0) + amount
    }
    // 账本里 total 与逐条相加可能有分币差；以逐条为准，total 仅在无明细时兜底
    if (expenses.length === 0) {
      const fallbackTotal = toNumber(payload.total)
      if (fallbackTotal > 0) {
        total += fallbackTotal
        const month = fallbackMonth
        if (month) byMonth[month] = (byMonth[month] ?? 0) + fallbackTotal
      }
    }
  })

  const status: ExpenseSummary['status'] =
    okCount === 0 ? 'error' : okCount < ids.length ? 'partial' : 'ready'

  return {
    status,
    total: Math.round(total * 100) / 100,
    count,
    budgetTotal: Math.round(budgetTotal * 100) / 100,
    byMonth,
    travelsCounted: okCount,
    truncated: false,
  }
}

let cache: { sig: string; at: number; value: ExpenseSummary } | null = null
let inflight: { sig: string; promise: Promise<ExpenseSummary> } | null = null

async function loadExpenses(
  ids: number[],
  dates: Record<number, string | undefined>,
  sig: string,
): Promise<ExpenseSummary> {
  const limited = ids.slice(0, MAX_TRAVELS)
  const payloads = await runPool(limited, CONCURRENCY, (id) => fetchTravelExpenses(id))
  const summary = summarize(payloads, dates, limited)
  summary.truncated = ids.length > MAX_TRAVELS
  cache = { sig, at: Date.now(), value: summary }
  return summary
}

/**
 * @param ids     旅行主键（由调用方按时间倒序排好；超过 24 只统计最近的）
 * @param dates   id → 出发日期（ISO），用于缺失 happenedAt 时归月
 * @param enabled 是否开始加载（上游数据未就绪时传 false）
 */
export function useExpenseSummary(
  ids: number[],
  dates: Record<number, string | undefined>,
  enabled: boolean,
): ExpenseSummary {
  const sig = ids.join(',')
  const idsRef = useRef(ids)
  const datesRef = useRef(dates)
  idsRef.current = ids
  datesRef.current = dates

  const [state, setState] = useState<ExpenseSummary>(() => {
    if (cache && cache.sig === sig && Date.now() - cache.at < CACHE_TTL_MS) return cache.value
    if (!enabled || ids.length === 0) return emptyExpenseSummary('idle')
    return emptyExpenseSummary('loading')
  })

  useEffect(() => {
    if (!enabled || ids.length === 0) return
    if (cache && cache.sig === sig && Date.now() - cache.at < CACHE_TTL_MS) {
      setState(cache.value)
      return
    }
    let alive = true
    setState(emptyExpenseSummary('loading'))
    const timer = setTimeout(() => {
      const promise =
        inflight && inflight.sig === sig
          ? inflight.promise
          : loadExpenses(idsRef.current, datesRef.current, sig)
      inflight = { sig, promise }
      promise
        .then((value) => {
          if (!alive) return
          setState(value)
        })
        .catch(() => {
          if (!alive) return
          setState(emptyExpenseSummary('error'))
        })
        .finally(() => {
          if (inflight && inflight.sig === sig) inflight = null
        })
    }, DEFER_MS)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [sig, enabled, ids.length])

  return state
}
