import type { CSSProperties, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * MarqueeStrip · CSS 无限滚动条（M1 原语 #6）
 * ============================================================================
 * 形状参考 React Bits 的 InfiniteMovingCards / Magic UI 的 marquee，自己重写：
 *
 *  · **纯 CSS**：一个轨道装两份 children，@keyframes 从 0 → -50% 线性无限循环
 *    （两份等宽 → -50% 正好是「一份」，首尾无缝）；没有 JS 定时器、没有 rAF；
 *  · 两侧渐隐用 mask-image（--mb-marquee-mask），fade=false 时去掉；
 *  · hover / focus-within 暂停（animation-play-state）；触屏等价反馈是"可横向滚动"；
 *  · 速度只有 normal(26s) / slow(44s) 两档（motion token 思路，不给任意值）；
 *  · prefers-reduced-motion: reduce 与 html.low-end → animation:none、去掉渐隐、
 *    隐藏第二份内容、允许横向拖动查看（静态但可用）。
 *
 * 本组件没有 hook，可被服务端组件直接使用；第二份内容 aria-hidden，读屏不会读两遍。
 */
export type MarqueeStripProps = {
  children?: ReactNode
  /** 速度档位，默认 normal */
  speed?: 'normal' | 'slow'
  /** 两侧渐隐，默认 true */
  fade?: boolean
  className?: string
  style?: CSSProperties
}

export function MarqueeStrip({ children, speed = 'normal', fade = true, className, style }: MarqueeStripProps) {
  return (
    <div
      className={cn('mb-marquee', className)}
      data-mb-fade={fade ? 'true' : 'false'}
      data-mb-speed={speed}
      style={style}
    >
      <div className="mb-marquee__viewport">
        <div className="mb-marquee__group">{children}</div>
        <div className="mb-marquee__group" aria-hidden="true">
          {children}
        </div>
      </div>
    </div>
  )
}

export default MarqueeStrip
