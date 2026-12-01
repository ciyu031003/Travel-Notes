'use client'

import { useEffect, useState } from 'react'

/**
 * 动效能力探测（M1 原语共用）
 * ============================================================================
 * 三条降级线必须由 JS 侧提前知道，否则监听器/变量已经挂上，CSS 再关只是"看不见"：
 *
 *   1. prefers-reduced-motion: reduce —— 全站静态化（transform / rAF 全不启用）；
 *   2. html.low-end（app/layout.tsx 的内联脚本按 deviceMemory/hardwareConcurrency 打的标）
 *      —— 低端机不挂 tilt/spotlight/marquee，只保留 transform/opacity 的极简淡入；
 *   3. (hover: hover) and (pointer: fine) —— 触屏没有 hover，tilt 不启用。
 *
 * SSR 安全：首帧一律返回「全部关闭」的静态值（服务端无 window），
 * effect 挂载后才读真实值 —— 服务端与客户端首帧输出完全一致，不会水合报错；
 * 关闭态渲染出的也是静止布局，所以「先静态后启用」不会闪。
 */
export type MotionEnv = {
  /** 是否已在浏览器里完成首次探测（false = SSR/首帧） */
  mounted: boolean
  /** prefers-reduced-motion: reduce */
  reduced: boolean
  /** html.low-end（低端设备标记） */
  lowEnd: boolean
  /** 有精确指针且支持 hover（桌面鼠标/触控板；触屏为 false） */
  finePointer: boolean
}

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)'
const FINE_POINTER_QUERY = '(hover: hover) and (pointer: fine)'

const STATIC_ENV: MotionEnv = { mounted: false, reduced: false, lowEnd: false, finePointer: false }

export function useMotionEnv(): MotionEnv {
  const [env, setEnv] = useState<MotionEnv>(STATIC_ENV)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      setEnv((prev) => (prev.mounted ? prev : { ...prev, mounted: true }))
      return
    }

    const read = () => {
      const next: MotionEnv = {
        mounted: true,
        reduced: window.matchMedia(REDUCED_QUERY).matches,
        finePointer: window.matchMedia(FINE_POINTER_QUERY).matches,
        lowEnd: document.documentElement.classList.contains('low-end'),
      }
      setEnv((prev) =>
        prev.mounted === next.mounted &&
        prev.reduced === next.reduced &&
        prev.lowEnd === next.lowEnd &&
        prev.finePointer === next.finePointer
          ? prev
          : next,
      )
    }

    read()

    const reducedMq = window.matchMedia(REDUCED_QUERY)
    const pointerMq = window.matchMedia(FINE_POINTER_QUERY)
    reducedMq.addEventListener('change', read)
    pointerMq.addEventListener('change', read)

    // low-end 由 app/layout.tsx 的 <head> 内联脚本在首帧前打上；理论上 effect 时已就绪，
    // 但壳内热切换 / 测试里手动加 class 时需要跟随，故监听 class 变化（只监听 class 属性，开销可忽略）
    let observer: MutationObserver | null = null
    if (typeof MutationObserver === 'function') {
      observer = new MutationObserver(read)
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    }

    return () => {
      reducedMq.removeEventListener('change', read)
      pointerMq.removeEventListener('change', read)
      observer?.disconnect()
    }
  }, [])

  return env
}
