'use client'

import {
  useCallback,
  useEffect,
  useRef,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { cn } from '@/lib/utils'
import { useMotionEnv } from './use-motion-env'

/**
 * SpotlightCard · 指针光斑卡（M1 原语 #2）
 * ============================================================================
 * 形状参考 Aceternity 的 card-spotlight，自己重写：
 *
 *  · 指针坐标写 --mb-spot-x/--mb-spot-y，光斑本身是 CSS radial-gradient（半径由
 *    radius 决定 → --mb-spot-r），组件里没有任何颜色/渐变字符串；
 *  · 光标进入/移动才点亮（--mb-spot-opacity 0→1），离开淡出；
 *  · 触屏没有 hover，改「长按 450ms」才点亮（松手即灭）—— 不劫持滚动；
 *  · html.low-end 与 prefers-reduced-motion 下不挂监听、不渲染光斑（双保险）；
 *  · 性能：pointermove 每帧最多一次 rAF 写变量，卸载 cancelAnimationFrame + clearTimeout。
 *
 * 无障碍：光斑是纯装饰（::before 伪元素），不参与 a11y 树。
 */
export type SpotlightCardProps = {
  className?: string
  children?: ReactNode
  /** 是否启用光斑，默认 true；关闭时不挂任何监听 */
  spotlight?: boolean
  /** 光斑半径（px），默认 280 */
  radius?: number
  style?: CSSProperties
}

/** 触屏长按多少毫秒后点亮光斑（比系统 long-press 稍短，避免与菜单手势打架） */
const LONG_PRESS_MS = 450

export function SpotlightCard({
  className,
  children,
  spotlight = true,
  radius = 280,
  style,
}: SpotlightCardProps) {
  const env = useMotionEnv()
  const elRef = useRef<HTMLDivElement | null>(null)
  const frameRef = useRef(0)
  const pointRef = useRef<{ x: number; y: number } | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const active = spotlight && env.mounted && !env.lowEnd && !env.reduced

  const paint = useCallback(() => {
    const node = elRef.current
    const point = pointRef.current
    if (!node || !point) return
    const rect = node.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    node.style.setProperty('--mb-spot-x', (((point.x - rect.left) / rect.width) * 100).toFixed(2) + '%')
    node.style.setProperty('--mb-spot-y', (((point.y - rect.top) / rect.height) * 100).toFixed(2) + '%')
    node.style.setProperty('--mb-spot-opacity', '1')
  }, [])

  const schedule = useCallback(() => {
    if (frameRef.current) return
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0
      paint()
    })
  }, [paint])

  const hide = useCallback(() => {
    if (frameRef.current) {
      cancelAnimationFrame(frameRef.current)
      frameRef.current = 0
    }
    pointRef.current = null
    const node = elRef.current
    if (node) node.style.setProperty('--mb-spot-opacity', '0')
  }, [])

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  useEffect(
    () => () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current)
      if (timerRef.current) clearTimeout(timerRef.current)
    },
    [],
  )

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!active) return
      // 触屏只在长按计时结束后点亮，移动手指不跟随
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return
      pointRef.current = { x: event.clientX, y: event.clientY }
      schedule()
    },
    [active, schedule],
  )

  const handlePointerLeave = useCallback(() => {
    if (!active) return
    clearTimer()
    hide()
  }, [active, clearTimer, hide])

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!active) return
      if (event.pointerType !== 'touch') return
      clearTimer()
      const point = { x: event.clientX, y: event.clientY }
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        pointRef.current = point
        paint()
      }, LONG_PRESS_MS)
    },
    [active, clearTimer, paint],
  )

  const handlePointerUp = useCallback(() => {
    if (!active) return
    clearTimer()
    hide()
  }, [active, clearTimer, hide])

  return (
    <div
      ref={elRef}
      className={cn('mb-spot', className)}
      data-mb-spot={active ? 'on' : 'off'}
      style={{ '--mb-spot-r': radius + 'px', ...style } as CSSProperties}
      onPointerMove={active ? handlePointerMove : undefined}
      onPointerLeave={active ? handlePointerLeave : undefined}
      onPointerCancel={active ? handlePointerUp : undefined}
      onPointerDown={active ? handlePointerDown : undefined}
      onPointerUp={active ? handlePointerUp : undefined}
    >
      {children}
    </div>
  )
}

export default SpotlightCard
