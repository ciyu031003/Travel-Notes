'use client'

import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { countValueAt } from './motion-math'

/**
 * CountUp · 数字滚动（M1 原语 #3）
 * ============================================================================
 * 形状参考 React Bits 的 CountUp / Aceternity 的 number-ticker，自己重写：
 *
 *  · rAF 插值 + easeOutCubic（--motion-ease-out 同族的纯 JS 版本），默认 900ms；
 *  · SSR / 首帧输出**终值**，避免「先渲染 0 再跳数」的水合闪烁与 LCP 抖动；
 *  · 挂载后从 0 滚到终值（value 变化时从旧值滚到新值），卸载/依赖变化即
 *    cancelAnimationFrame；
 *  · prefers-reduced-motion: reduce → 不建动画，直接显示终值；
 *  · 数字用 font-variant-numeric: tabular-nums（.mb-countup），避免滚动时宽度抖动。
 *
 * format 收到的是**插值中的数字**（可能是小数），需要取整/千分位的场景在 format 里做，
 * 这样金额（¥1,280）和百分比（86%）都能复用同一个原语。
 */
export type CountUpProps = {
  value: number
  /** 时长（毫秒），默认 900；≤0 直接显示终值 */
  durationMs?: number
  /** 数字格式化，默认四舍五入后转字符串 */
  format?: (value: number) => string
  className?: string
}

/** 只看这一条媒体查询，和 use-motion-env 保持同一口径（组件不依赖 hook，SSR 更轻） */
const REDUCED_QUERY = '(prefers-reduced-motion: reduce)'

const defaultFormat = (value: number) => String(Math.round(value))

export function CountUp({ value, durationMs = 900, format = defaultFormat, className }: CountUpProps) {
  // 初值 = 终值：SSR/首帧就是正确数字
  const [display, setDisplay] = useState(value)
  const rafRef = useRef(0)
  /** 上一次动画的目标值：value 变更时从它继续滚（而不是每次从 0 重来） */
  const fromRef = useRef(0)

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia(REDUCED_QUERY).matches

    if (reduced || !(durationMs > 0) || typeof window === 'undefined') {
      fromRef.current = value
      setDisplay(value)
      return
    }

    const from = fromRef.current
    fromRef.current = value
    const start = performance.now()

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs)
      setDisplay(countValueAt(from, value, progress))
      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick)
      } else {
        rafRef.current = 0
      }
    }

    rafRef.current = requestAnimationFrame(tick)
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
    }
  }, [value, durationMs])

  return <span className={cn('mb-countup', className)}>{format(display)}</span>
}

export default CountUp
