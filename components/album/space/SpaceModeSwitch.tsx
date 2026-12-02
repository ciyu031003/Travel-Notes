'use client'

import type { CSSProperties } from 'react'
import { Icon } from '@/components/mobile/Icon'
import { ALBUM_MODES, type AlbumModeKey } from '@/lib/album-modes'
import { cn } from '@/lib/utils'
import s from './spaceHud.module.css'

interface SpaceModeSwitchProps {
  /** 当前模式；银河 HUD 里恒为 space */
  current?: AlbumModeKey
  onSelect: (mode: AlbumModeKey) => void
}

/**
 * 银河模式内的三模式切换（画册 / 像素 / 银河）。
 *
 * 为什么要有：此前银河 HUD 只有一枚「像素」按钮 —— 用户看得到当前在哪，却
 * 没有回「画册」的直接入口（只能靠浏览器返回/安卓返回键），切换语义不完整。
 * 三模式的名称、顺序、图标一律取 lib/album-modes.ts 这个唯一事实源。
 *
 * 实现刻意不引 AlbumModeSwitch（它的液态玻璃是 WebGL/高开销版本，three 场景里
 * 再叠一层会抢帧）：这里用银河自己的 .space-glass 皮肤 + 一枚滑动选中片，
 * 选中片只做 transform 过渡；reduce-motion / html.low-end 由 spaceHud.module.css
 * 统一降级为无动画。
 */
export default function SpaceModeSwitch({ current = 'space', onSelect }: SpaceModeSwitchProps) {
  const activeIndex = Math.max(0, ALBUM_MODES.findIndex((m) => m.key === current))

  return (
    <div
      role="group"
      aria-label="相册模式切换"
      className={cn('space-glass rounded-full p-1', s.modeSwitch)}
      style={{ '--sm-idx': activeIndex } as CSSProperties}
    >
      {/* 滑动选中片：位置由 --sm-idx 决定，只动 transform */}
      <span aria-hidden="true" className={s.modeSwitchPill} />
      {ALBUM_MODES.map((mode) => {
        const active = mode.key === current
        return (
          <button
            key={mode.key}
            type="button"
            onClick={() => onSelect(mode.key)}
            title={mode.title}
            aria-label={mode.label}
            aria-current={active ? 'true' : undefined}
            className={cn(
              'relative z-[1] inline-flex h-8 items-center justify-center gap-1 rounded-full px-2 text-[11px] font-bold transition-colors active:scale-95',
              active ? 'text-album-accentStrong' : 'text-album-text2',
            )}
          >
            <Icon icon={mode.icon} size="sm" />
            {/* 320 宽放不下三枚带字的按钮：<360 只留图标（与 AlbumModeSwitch 同一断点） */}
            <span className="hidden min-[360px]:inline">{mode.label}</span>
          </button>
        )
      })}
    </div>
  )
}
