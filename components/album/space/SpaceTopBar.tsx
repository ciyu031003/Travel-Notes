'use client'

import Link from 'next/link'
import { ArrowLeft, BookOpen, Settings2 } from 'lucide-react'
import ManageEntry from '@/components/layout/ManageEntry'
import { Icon } from '@/components/mobile/Icon'
import type { AlbumModeKey } from '@/lib/album-modes'
import SpaceModeSwitch from './SpaceModeSwitch'

interface SpaceTopBarProps {
  cityCount: number
  photoCount: number
  onSelectMode: (mode: AlbumModeKey) => void
  /** 进场动画类（spaceHud.module.css 的 enterTop）；空态不传则不播 */
  enterClassName?: string
}

/**
 * 银河模式顶栏 —— 场景就绪态与空态共用。
 *
 * 安全区：真机状态栏会盖住 absolute top-0 的顶栏（按钮点不到）。这里不用固定
 * px，而是 padding-top: var(--m-safe-top-8)
 * （= max(env(safe-area-inset-top), --m-status-bar-height) + 8px），
 * 桌面/无状态栏环境自动退化为 8px，不改变原布局。
 */
export default function SpaceTopBar({ cityCount, photoCount, onSelectMode, enterClassName = '' }: SpaceTopBarProps) {
  return (
    <header
      className={'absolute inset-x-0 top-0 z-40 space-glass rounded-none border-x-0 border-t-0 ' + enterClassName}
      style={{ paddingTop: 'var(--m-safe-top-8)' }}
    >
      <div className="flex h-14 items-center justify-between gap-2 px-3 md:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/"
            aria-label="返回首页"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full space-glass-btn px-3 py-1.5 text-xs text-album-text1"
          >
            <Icon icon={ArrowLeft} size="sm" />
            返回
          </Link>
          <div className="flex min-w-0 items-center gap-2">
            <Icon icon={BookOpen} size="sm" className="shrink-0 text-album-accent" />
            <h1 className="truncate text-sm font-semibold tracking-widest text-album-text1">银河相册</h1>
            <span className="hidden shrink-0 select-none text-[11px] text-album-text2 md:inline">
              {cityCount} 座城市 · {photoCount} 张照片
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {/* 管理入口低频，移动端收起（与像素模式「管理在更多菜单」一致） */}
          <div className="hidden sm:block">
            <ManageEntry
              href="/admin/albums"
              label="管理相册"
              icon={<Icon icon={Settings2} size="sm" />}
              className="rounded-full space-glass-btn px-3.5 py-1.5 text-xs font-bold text-album-text1"
            />
          </div>
          <SpaceModeSwitch onSelect={onSelectMode} />
        </div>
      </div>
    </header>
  )
}
