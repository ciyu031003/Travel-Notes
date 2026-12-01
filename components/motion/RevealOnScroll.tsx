'use client'

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { cn } from '@/lib/utils'

/**
 * RevealOnScroll · 滚动入场（M1 原语 #4）
 * ============================================================================
 * 形状参考 Aceternity 的 container-scroll-animation / Magic UI 的 blur-fade，
 * 但**不用 framer-motion**，只用 IntersectionObserver + CSS transition：
 *
 *  · threshold 0.15、rootMargin '0px 0px -8% 0px'（视口底部先让出 8%，元素真正
 *    "露出" 才播，避免贴边触发后用户看不到动画）；
 *  · once 默认 true：进入一次后 unobserve，来回滚动不重播（省掉持续回调）；
 *    显式 once={false} 才会在离开视口后回退隐藏；
 *  · prefers-reduced-motion / html.low-end：完全不设置隐藏属性，内容直接可见；
 *  · **无 JS 也安全**：隐藏态由 JS 写入的 data-mb-hidden 属性触发，SSR 首帧没有该
 *    属性 → 内容默认可读（不会出现"JS 失败整页空白"）；
 *  · 首帧隐藏用 useLayoutEffect 在 paint 前完成，避免「先看到内容再缩回去」的闪烁。
 */
export type RevealOnScrollProps = {
  /** 延迟（毫秒），用于同屏多块做错峰；建议 0 / 60 / 120 */
  delay?: number
  /** 入场位移（px），默认 12；reduce-motion 下忽略 */
  y?: number
  /** 只播一次，默认 true */
  once?: boolean
  className?: string
  children?: ReactNode
}

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)'

/** SSR 阶段没有 window，useLayoutEffect 会告警；用同名替身保证服务端不出错、客户端仍同步执行 */
const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

export function RevealOnScroll({
  delay = 0,
  y = 12,
  once = true,
  className,
  children,
}: RevealOnScrollProps) {
  const ref = useRef<HTMLDivElement | null>(null)
  const [hidden, setHidden] = useState(false)

  useIsomorphicLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (typeof window === 'undefined') return
    if (typeof window.matchMedia === 'function' && window.matchMedia(REDUCED_QUERY).matches) return
    if (document.documentElement.classList.contains('low-end')) return
    if (typeof IntersectionObserver !== 'function') return

    setHidden(true)

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setHidden(false)
            if (once) {
              // 一次性：进入即停掉观察，长列表里不会持续消耗回调
              observer.disconnect()
            }
          } else if (!once) {
            setHidden(true)
          }
        }
      },
      { threshold: 0.15, rootMargin: '0px 0px -8% 0px' },
    )

    observer.observe(el)
    return () => observer.disconnect()
  }, [once])

  return (
    <div
      ref={ref}
      className={cn('mb-reveal', className)}
      data-mb-hidden={hidden ? 'true' : 'false'}
      style={
        {
          '--mb-reveal-delay': delay + 'ms',
          '--mb-reveal-y': y + 'px',
        } as CSSProperties
      }
    >
      {children}
    </div>
  )
}

export default RevealOnScroll
