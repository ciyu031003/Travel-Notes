'use client'

import { motion, useReducedMotion } from 'motion/react'
import { Icon } from '@/components/mobile/Icon'
import { LiquidGlass } from '@/components/ui/liquid-glass'
import { cn } from '@/lib/utils'
import { ALBUM_MODES, albumModeOf } from '@/lib/album-modes'

/** 相册三种呈现模式（拆分自 app/album/page.tsx，状态仍由页面持有） */
export type AlbumViewMode = 'book' | 'space' | 'pixel'

/**
 * 模式切换按钮（P2-32 拆分 · 2026-12-02 三段式重做）
 *
 * 历史问题：此前只有「画册 / 银河」两枚按钮，第二枚在像素页仍显示「银河」并且
 * 是 space↔pixel 的**开关**语义 —— 用户在像素页里既看不到「我现在是像素」，
 * 也不知道再点一下会去哪；真机反馈「没有做到很好的切换」。
 *
 * 现在直接渲染 lib/album-modes 的唯一事实源三模式（画册 / 像素 / 银河，顺序固定），
 * 每一枚都是**直达**目标模式（selected 高亮当前模式），玻璃胶囊 + layoutId 滑块不变。
 * 尺寸交给调用方：移动端顶栏第二行给 `flex-1`，桌面单行给固定宽度。
 */
export default function AlbumModeSwitch({
  viewMode,
  onSelect,
  className,
}: {
  viewMode: AlbumViewMode
  onSelect: (mode: AlbumViewMode) => void
  /** 外观尺寸（圆角/宽度/外边距由调用方给；胶囊与滑块内部自适应） */
  className?: string
}) {
  const reduceMotion = useReducedMotion()

  const itemClass = (active: boolean) =>
    cn(
      'relative isolate inline-flex h-10 flex-1 items-center justify-center gap-1 rounded-full px-2 text-[11px] font-bold transition-colors active:scale-[0.97]',
      active ? 'text-[var(--m-accent-strong)]' : 'text-[var(--m-muted)]',
    )

  const pill = (
    <motion.span
      aria-hidden="true"
      layoutId="album-mode-pill"
      className="absolute inset-0 z-0 rounded-full"
      style={{
        background: 'color-mix(in srgb, var(--m-tone-accent-bg) 90%, transparent)',
        boxShadow: '0 2px 10px -5px color-mix(in srgb, var(--m-accent) 60%, transparent)',
      }}
      transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 480, damping: 38 }}
    />
  )

  return (
    <LiquidGlass
      radius={999}
      bevelDepth={9}
      scale={20}
      aberration={2}
      frost={0.32}
      tint={0.2}
      idleOnly
      className={cn('ring-1 ring-[var(--m-line)]', className)}
      contentClassName="relative flex w-full items-center gap-0.5 p-1"
    >
      {ALBUM_MODES.map((mode) => {
        const active = viewMode === mode.key
        return (
          <button
            key={mode.key}
            type="button"
            onClick={() => onSelect(mode.key)}
            className={itemClass(active)}
            title={mode.title}
            aria-label={mode.title}
            aria-current={active ? 'true' : undefined}
          >
            {active && pill}
            <Icon icon={albumModeOf(mode.key).icon} size="sm" />
            <span className="relative z-[1] hidden min-[360px]:inline">{mode.label}</span>
          </button>
        )
      })}
    </LiquidGlass>
  )
}
