'use client'

import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import { cn } from '@/lib/utils'
import { clamp, stackLayerLayout } from './motion-math'

/**
 * StackCards · 3 层堆叠卡（M1 原语 #5）
 * ============================================================================
 * 形状参考 Aceternity 的 card-stack，自己重写：层级几何由 stackLayerLayout() 算
 * （可单测），组件只把结果写成 CSS 变量，transform 本身在 app/motion-bits.css：
 *
 *   depth 0（最上层）  : 0°、0px、scale 1
 *   depth 1            : -3°、+8px、scale .955
 *   depth 2            : +3°、+16px、scale .91
 *
 *  · 最多渲染 maxVisible 层（默认/上限 3），第一项的 node 是「脸面」；
 *  · 只有最上层可交互：低层 pointer-events:none + aria-hidden，点击/回车只回调
 *    最上层 key（onSelect(item.key)），不内部改序 —— 顺序由消费方数据决定；
 *  · 键盘：最上层是 role=&quot;button&quot; tabIndex=0，Enter/Space 与点击同路径；
 *  · 堆叠是静态 transform（不跑动画），reduce-motion / low-end 下只是去掉 transition。
 *
 * 布局：display:grid + 所有层 grid-area:1/1 叠在同一格，容器高度自动等于最高的一层，
 * 所以消费方不需要给固定高度（比 absolute 定位稳）。
 */
export type StackCardItem = {
  key: string
  node: ReactNode
}

export type StackCardsProps = {
  items: StackCardItem[]
  /** 点击最上层（或键盘 Enter/Space）时回调该层 key */
  onSelect?: (key: string) => void
  /** 最多显示几层，默认 3，上限 3 */
  maxVisible?: number
  className?: string
  /** 最上层的无障碍名称（node 内容自带文字时可省略） */
  ariaLabel?: string
}

const MAX_VISIBLE = 3

export function StackCards({ items, onSelect, maxVisible = MAX_VISIBLE, className, ariaLabel }: StackCardsProps) {
  const visibleCount = clamp(Math.round(maxVisible), 1, MAX_VISIBLE)
  const visible = items.slice(0, visibleCount)
  if (visible.length === 0) return null

  const handleSelect = (key: string) => {
    onSelect?.(key)
  }

  return (
    <div className={cn('mb-stack', className)} role="group" aria-label={ariaLabel}>
      {visible.map((item, depth) => {
        const layout = stackLayerLayout(depth, visible.length)
        const isTop = depth === 0
        const layerStyle = {
          zIndex: layout.zIndex,
          '--mb-stack-offset-y': layout.offsetY + 'px',
          '--mb-stack-rotate': layout.rotate + 'deg',
          '--mb-stack-scale': String(layout.scale),
        } as CSSProperties

        const content = isTop && onSelect ? (
          <div
            className="mb-stack__hit"
            role="button"
            tabIndex={0}
            onClick={() => handleSelect(item.key)}
            onKeyDown={(event: ReactKeyboardEvent<HTMLDivElement>) => {
              if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return
              event.preventDefault()
              handleSelect(item.key)
            }}
          >
            {item.node}
          </div>
        ) : (
          item.node
        )

        return (
          <div
            key={item.key}
            className="mb-stack__layer"
            data-mb-stack-top={isTop ? 'true' : 'false'}
            style={layerStyle}
            // 低层是纯装饰（不可点、不可聚焦），避免读屏重复播报三份内容
            aria-hidden={isTop ? undefined : 'true'}
          >
            {content}
          </div>
        )
      })}
    </div>
  )
}

export default StackCards
