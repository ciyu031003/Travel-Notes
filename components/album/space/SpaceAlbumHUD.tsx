'use client'

import { ChevronLeft, ChevronRight, Minus, Plus, RotateCcw, Sparkles } from 'lucide-react'
import type { CityData } from './particlePhoto'
import type { AlbumModeKey } from '@/lib/album-modes'
import { Icon } from '@/components/mobile/Icon'
import { cn } from '@/lib/utils'
import SpaceTopBar from './SpaceTopBar'
import s from './spaceHud.module.css'

interface SpaceAlbumHUDProps {
  cities: CityData[]
  index: number
  hovered: number | null
  closeup: boolean
  /** 三模式切换（画册 / 像素 / 银河），由场景按 onSelectMode 解析后传入 */
  onSelectMode: (mode: AlbumModeKey) => void
  onPrev: () => void
  onNext: () => void
  onZoomIn: () => void
  onZoomOut: () => void
  onExitCloseup: () => void
}

function formatDate(dateStr: string) {
  try {
    const d = new Date(dateStr)
    return d.getFullYear() + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + String(d.getDate()).padStart(2, '0')
  } catch {
    return dateStr
  }
}

/**
 * 银河模式 HUD（M2 重构）：
 * - 顶栏：安全区 + 三模式切换（画册 / 像素 / 银河，取 lib/album-modes）
 * - 底部胶囊：安全区 + 上一张/下一张 + 当前唱片信息（城市/日期/张数/序号）+ 缩放 + 提示
 * - 进场分层：顶栏自上、胶囊自下（spaceHud.module.css，只动 transform/opacity）
 */
export default function SpaceAlbumHUD({
  cities,
  index,
  hovered,
  closeup,
  onSelectMode,
  onPrev,
  onNext,
  onZoomIn,
  onZoomOut,
  onExitCloseup,
}: SpaceAlbumHUDProps) {
  const city = cities[index]
  const hoverCity = hovered !== null ? cities[hovered] : null
  const totalPhotos = cities.reduce((sum, c) => sum + c.images.length, 0)
  const totalCities = cities.length

  const roundBtn =
    'space-glass-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-album-text1 sm:h-9 sm:w-9'

  return (
    <>
      <SpaceTopBar
        cityCount={totalCities}
        photoCount={totalPhotos}
        onSelectMode={onSelectMode}
        enterClassName={s.enterTop}
      />

      {/* 底部胶囊栏：bottom-0 + padding-bottom 安全区（手势条不压控件） */}
      <div
        className={cn('absolute inset-x-0 bottom-0 z-30 flex flex-col items-center gap-2 px-3', s.enterBottom)}
        style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}
      >
        <p className={cn('select-none text-[10px] tracking-[0.2em] text-album-text3', s.enterFade)}>
          {closeup ? '点照片 · 查看照片留言' : '轻点唱片 · 查看照片留言'}
        </p>

        <div className="space-glass mc-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto rounded-full px-2 py-2 sm:gap-3 sm:px-3">
          <button type="button" onClick={onPrev} className={roundBtn} aria-label="上一张唱片">
            <Icon icon={ChevronLeft} size="sm" />
          </button>

          <div className="min-w-0 select-none px-1 text-center">
            <p className="max-w-[132px] truncate text-[13px] font-bold text-album-text1 sm:max-w-[220px] sm:text-sm">
              {hoverCity ? hoverCity.name + ' · 预览' : city ? city.name : '银河加载中'}
            </p>
            <p className="mt-0.5 flex items-center justify-center gap-1 text-[11px] text-album-text2">
              <span className="tabular-nums text-album-accentStrong">
                {String(index + 1).padStart(2, '0') + '/' + String(totalCities).padStart(2, '0')}
              </span>
              <span className="text-album-text3">·</span>
              <span className="max-w-[120px] truncate tabular-nums sm:max-w-[180px]">
                {city ? formatDate(city.date) + ' · ' + city.images.length + ' 张' : ''}
              </span>
            </p>
          </div>

          <button type="button" onClick={onNext} className={roundBtn} aria-label="下一张唱片">
            <Icon icon={ChevronRight} size="sm" />
          </button>

          {/* 特写态在手机上收起缩放（双指可缩放），把宽度留给「返回银河」 */}
          <button
            type="button"
            onClick={onZoomOut}
            className={cn(roundBtn, closeup && 'hidden sm:flex')}
            aria-label="缩小"
          >
            <Icon icon={Minus} size="sm" />
          </button>
          <button
            type="button"
            onClick={onZoomIn}
            className={cn(roundBtn, closeup && 'hidden sm:flex')}
            aria-label="放大"
          >
            <Icon icon={Plus} size="sm" />
          </button>

          {closeup && (
            <button
              type="button"
              onClick={onExitCloseup}
              className="space-glass-btn flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-bold text-album-accentStrong sm:h-9"
            >
              <Icon icon={RotateCcw} size="sm" />
              返回银河
            </button>
          )}

          <span className="hidden shrink-0 items-center gap-1 pl-1 text-[10px] text-album-text3 lg:flex">
            <Icon icon={Sparkles} size="sm" className="text-album-accent" />
            拖动环视
          </span>
        </div>
      </div>
    </>
  )
}
