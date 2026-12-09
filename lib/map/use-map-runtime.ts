'use client'

import { useSyncExternalStore } from 'react'

/**
 * 地图运行时的「按需启用」开关（P0 性能策略）
 * ============================================================================
 * 背景：高德 JS API 一注入就会拉脚本、建 WebGL 上下文、初始化图面（按次计费），
 * 打开 App 就挂地图卡会白白消耗首屏带宽与配额。
 *
 * 策略：默认 **不加载** 高德 SDK；只有用户真正要选点（打开全屏选点器）或
 * 在某张地图卡上主动点「加载实时地图」时，才把开关置为 armed。
 * 之后同一会话内其它地图面可以正常加载（不再反复询问）。
 *
 * 注意：这里只控制「是否加载 SDK」，地图卡在未 armed 时展示项目自有的离线示意图，
 * 不是白屏。
 */

let armed = false
const listeners = new Set<() => void>()

export function isMapRuntimeArmed(): boolean {
  return armed
}

/** 启用地图运行时（幂等）；会通知已订阅的组件重新渲染 */
export function armMapRuntime(): void {
  if (armed) return
  armed = true
  for (const listener of Array.from(listeners)) {
    try {
      listener()
    } catch {
      // 单个订阅者异常不影响其它订阅者
    }
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 组件里读「是否已启用」；未启用时不要挂 AmapView */
export function useMapRuntimeArmed(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => armed,
    () => false,
  )
}

/** 测试专用：恢复未启用状态 */
export function resetMapRuntimeForTests(): void {
  armed = false
}
