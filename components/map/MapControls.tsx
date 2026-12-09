'use client'

import { Icon } from '@/components/mobile/Icon'
import { LocateFixed, Maximize2, Minus, Plus } from '@/lib/mobile/icon-system'
import { cn } from '@/lib/utils'

const BUTTON_CLASS =
  'flex h-10 w-10 items-center justify-center rounded-full border border-[var(--m-line)] ' +
  'bg-[var(--m-surface-solid)]/95 text-[var(--m-text)] shadow-[var(--m-shadow-sm)] backdrop-blur ' +
  'transition-transform active:scale-95 disabled:opacity-40'

/**
 * 地图控件（P0）
 * ============================================================================
 * 参考圆周旅迹的克制控件：只有「放大 / 缩小 / 适配 / 回到区域」四个 40px 圆钮，
 * 竖排在地图右侧，不叠加高德默认控件，也不遮挡左下角 Logo / 审图号。
 *
 * 为什么不用 AMap.Control：原生控件会带自己的皮肤，和主题 token 打架；
 * 用 React 浮层可以统一走 --m-* token、参与焦点管理与读屏。
 */
export default function MapControls({
  onZoomIn,
  onZoomOut,
  onFit,
  onLocate,
  showFit = true,
  showLocate = false,
  disabled = false,
  className,
}: {
  onZoomIn: () => void
  onZoomOut: () => void
  onFit?: () => void
  onLocate?: () => void
  showFit?: boolean
  showLocate?: boolean
  disabled?: boolean
  className?: string
}) {
  return (
    <div className={cn('absolute right-3 z-20 flex flex-col gap-1.5', className)} data-testid="map-controls">
      <button type="button" onClick={onZoomIn} disabled={disabled} aria-label="放大地图" className={BUTTON_CLASS}>
        <Icon icon={Plus} size="sm" />
      </button>
      <button type="button" onClick={onZoomOut} disabled={disabled} aria-label="缩小地图" className={BUTTON_CLASS}>
        <Icon icon={Minus} size="sm" />
      </button>
      {showFit && onFit && (
        <button type="button" onClick={onFit} disabled={disabled} aria-label="适配全部点位" className={BUTTON_CLASS}>
          <Icon icon={Maximize2} size="sm" />
        </button>
      )}
      {showLocate && onLocate && (
        <button type="button" onClick={onLocate} disabled={disabled} aria-label="回到当前区域" className={BUTTON_CLASS}>
          <Icon icon={LocateFixed} size="sm" />
        </button>
      )}
    </div>
  )
}
