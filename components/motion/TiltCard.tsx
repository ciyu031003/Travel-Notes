'use client'

import {
  useCallback,
  useEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react'
import { cn } from '@/lib/utils'
import { tiltFromPointer } from './motion-math'
import { useMotionEnv } from './use-motion-env'

/**
 * TiltCard · 指针 3D 倾斜卡（M1 原语 #1）
 * ============================================================================
 * 形状参考 Aceternity 的 3d-card / React Bits 的 TiltedCard，**自己重写**（不引库）：
 *
 *  · 指针位置 → rotateX / rotateY（默认 ±6°），经 CSS 变量 --mb-tilt-rx/ry 驱动
 *    transform，组件不写死 transform 字符串，主题/样式全部在 app/motion-bits.css；
 *  · 只在 (hover: hover) and (pointer: fine) 且有精确指针时接管 —— 触屏不倾斜
 *    （触屏的等价反馈是「点按」，不靠 hover）；
 *  · glare 用一层 radial-gradient 遮罩跟随指针（--mb-glare-x/y），低端机关闭；
 *  · prefers-reduced-motion / html.low-end 时完全不接管（监听器不挂、变量不写）；
 *  · 性能：pointermove 只做「记坐标 + 每帧最多一次 rAF 写变量」，卸载即 cancelAnimationFrame。
 *
 * 无障碍：
 *  · onPress 存在时非 button 标签会补 role=&quot;button&quot; + tabIndex=0 + Enter/Space；
 *  · 装饰性高光层 aria-hidden。
 */
export type TiltCardProps = {
  className?: string
  children?: ReactNode
  /** 最大倾角（度），默认 6（rotateX / rotateY 同幅） */
  maxTilt?: number
  /** 是否显示跟随指针的斜向高光；low-end / reduced-motion 自动关闭 */
  glare?: boolean
  /** 关闭一切交互（仍保留静态外观） */
  disabled?: boolean
  /** 点击/回车/空格触发（不传则纯展示，不占 Tab 焦点） */
  onPress?: () => void
  /** 渲染标签，默认 div；传 button 时用原生按钮语义 */
  as?: 'div' | 'button' | 'article' | 'section' | 'li' | 'a'
  style?: CSSProperties
  'aria-label'?: string
}

/** 指针坐标的「待写」快照：每帧只消费一次，pointermove 高频事件不会穿透到样式层 */
type PendingPoint = { x: number; y: number; width: number; height: number }

export function TiltCard({
  className,
  children,
  maxTilt = 6,
  glare = false,
  disabled = false,
  onPress,
  as = 'div',
  style,
  'aria-label': ariaLabel,
}: TiltCardProps) {
  const env = useMotionEnv()
  const elRef = useRef<HTMLDivElement | null>(null)
  const frameRef = useRef(0)
  const pendingRef = useRef<PendingPoint | null>(null)

  /** 只有「桌面精确指针 + 未降级 + 未禁用」才接管倾斜 */
  const tiltOn = !disabled && env.mounted && env.finePointer && !env.reduced && !env.lowEnd
  /** 高光同样吃降级线；但它不依赖 hover 能力之外的额外条件 */
  const glareOn = glare && !env.reduced && !env.lowEnd

  const cancelFrame = useCallback(() => {
    if (frameRef.current) {
      cancelAnimationFrame(frameRef.current)
      frameRef.current = 0
    }
  }, [])

  useEffect(() => cancelFrame, [cancelFrame])

  const reset = useCallback(() => {
    cancelFrame()
    pendingRef.current = null
    const el = elRef.current
    if (!el) return
    el.style.setProperty('--mb-tilt-rx', '0deg')
    el.style.setProperty('--mb-tilt-ry', '0deg')
    el.style.setProperty('--mb-glare-opacity', '0')
  }, [cancelFrame])

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!tiltOn) return
      const el = elRef.current
      if (!el) return
      // 触屏/笔偶尔也会派发 pointermove，用 pointerType 再兜一层
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return
      const rect = el.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      pendingRef.current = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
        width: rect.width,
        height: rect.height,
      }
      if (frameRef.current) return
      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = 0
        const point = pendingRef.current
        const node = elRef.current
        if (!point || !node) return
        const { rx, ry } = tiltFromPointer({ ...point, maxTilt })
        node.style.setProperty('--mb-tilt-rx', rx.toFixed(2) + 'deg')
        node.style.setProperty('--mb-tilt-ry', ry.toFixed(2) + 'deg')
        if (glareOn) {
          node.style.setProperty('--mb-glare-x', ((point.x / point.width) * 100).toFixed(2) + '%')
          node.style.setProperty('--mb-glare-y', ((point.y / point.height) * 100).toFixed(2) + '%')
          node.style.setProperty('--mb-glare-opacity', '1')
        }
      })
    },
    [glareOn, maxTilt, tiltOn],
  )

  const handleClick = useCallback(() => {
    if (disabled) return
    onPress?.()
  }, [disabled, onPress])

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (!onPress || disabled) return
      if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return
      event.preventDefault()
      onPress()
    },
    [disabled, onPress],
  )

  const interactive = Boolean(onPress) && !disabled
  // 原生 button 的 Enter/Space 会自己派发 click，避免重复触发
  const needsFakeButton = interactive && as !== 'button'

  const Tag = as as 'div'
  const glareLayer: ReactElement | null = glareOn ? (
    <span className="mb-tilt__glare" aria-hidden="true" />
  ) : null

  return (
    <Tag
      ref={elRef}
      className={cn('mb-tilt', disabled && 'mb-tilt--disabled', className)}
      style={style}
      data-mb-tilt={tiltOn ? 'on' : 'off'}
      data-mb-pressable={interactive ? 'true' : 'false'}
      {...(as === 'button' ? { type: 'button' as const, disabled } : {})}
      {...(needsFakeButton ? { role: 'button', tabIndex: 0 } : {})}
      {...(ariaLabel ? { 'aria-label': ariaLabel } : {})}
      onPointerMove={tiltOn ? handlePointerMove : undefined}
      onPointerLeave={tiltOn ? reset : undefined}
      onPointerCancel={tiltOn ? reset : undefined}
      onPointerUp={tiltOn ? reset : undefined}
      onBlur={tiltOn ? reset : undefined}
      onClick={interactive ? handleClick : undefined}
      onKeyDown={needsFakeButton ? handleKeyDown : undefined}
    >
      {children}
      {glareLayer}
    </Tag>
  )
}

export default TiltCard
