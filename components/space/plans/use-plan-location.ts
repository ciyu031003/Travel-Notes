'use client'

/**
 * 计划页的「当前地址栏 query」订阅（列表 ↔ 详情是同一条路由的两个状态）。
 *
 * 为什么需要它：`/space/plans` 既是列表也是详情（静态导出只产出这一份 HTML，
 * 详情靠 `?plan=<id>` 区分，见 app/space/plans/page.tsx 顶部注释）。
 * 于是「列表 → 详情 → 返回」在 App Router 里是**同一 pathname 的 query 变化**：
 * 页面组件不会重新挂载，`useEffect(..., [])` 只会在首次进入时读一次
 * `window.location.search` —— 之后 URL 变了、UI 却永远停在进入时的那一刻。
 * 真机表现就是「点计划进不去」「返回后点第二个计划没反应」，只能刷新。
 *
 * 为什么不用 `useSearchParams`：静态导出（Capacitor 壳 `output: 'export'`）下
 * 该 hook 会让整棵客户端树退化成 CSR，并要求 Suspense 边界；这个页面是壳里
 * 唯一的入口，宁可自己订阅 History API，也不改变构建/水合行为。
 *
 * 实现：Next 的 <Link> 客户端跳转最终调用 history.pushState / replaceState
 * （已实测），浏览器前进后退是 popstate。这里包一层转发原函数，只**额外**
 * 广播一个自定义事件；不改变任何既有行为，多次调用只包装一次。
 *
 * 返回值语义：
 *   · `null` = 还没水合（服务端渲染阶段），调用方应显示占位；
 *   · 字符串 = 当前 `location.search`（可能为空串）。
 * 这样 SSR/静态 HTML 与首帧水合完全一致，不会 hydration mismatch。
 */
import { useSyncExternalStore } from 'react'

const LOCATION_EVENT = 'tiantu:locationchange'

let patched = false

/**
 * 广播「地址栏变了」。
 *
 * 为什么放到微任务：Next 的客户端路由是在 React 的 effect 提交阶段**同步**调用
 * history.pushState 的。若这里同步通知订阅者，useSyncExternalStore 会在 commit 阶段
 * 触发 setState —— React 会报 "useInsertionEffect must not schedule updates"（console error）。
 * 推到微任务后仍在本轮事件循环内完成重渲染（用户感知不到），但已经离开 commit 阶段。
 */
function notify(): void {
  queueMicrotask(() => {
    window.dispatchEvent(new Event(LOCATION_EVENT))
  })
}

function ensurePatched(): void {
  if (patched || typeof window === 'undefined') return
  patched = true
  const history = window.history as History & {
    pushState: (...args: unknown[]) => void
    replaceState: (...args: unknown[]) => void
  }
  for (const name of ['pushState', 'replaceState'] as const) {
    const original = history[name]
    history[name] = function patchedHistoryMethod(...args: unknown[]) {
      original.apply(history, args)
      // 原函数先落地，订阅者在回调里读到的就是新地址
      notify()
    } as typeof history[typeof name]
  }
  window.addEventListener('popstate', notify)
  window.addEventListener('hashchange', notify)
}

function subscribe(listener: () => void): () => void {
  ensurePatched()
  window.addEventListener(LOCATION_EVENT, listener)
  return () => {
    window.removeEventListener(LOCATION_EVENT, listener)
  }
}

function getSnapshot(): string {
  return window.location.search
}

/** 服务端（含静态导出预渲染）没有地址栏状态：返回 null 让调用方渲染占位 */
function getServerSnapshot(): string | null {
  return null
}

export function useLocationSearch(): string | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}

export interface PlanRoute {
  slug: string
  planId: number | null
}

/** `?slug=...&plan=...` → { slug, planId }；plan 非正整数一律当「列表」 */
export function parsePlanRoute(search: string | null): PlanRoute {
  if (!search) return { slug: '', planId: null }
  const params = new URLSearchParams(search)
  const slug = params.get('slug') || ''
  const raw = parseInt(params.get('plan') || '', 10)
  return { slug, planId: Number.isFinite(raw) && raw > 0 ? raw : null }
}
