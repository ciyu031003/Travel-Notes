'use client'

import dynamicImport from 'next/dynamic'
import ErrorBoundary from '@/components/ErrorBoundary'
import type { StarCity } from '@/hooks/use-album-data'
import ArchiveOverlayShell from './archive/ArchiveOverlayShell'

const TravelStarMap = dynamicImport(() => import('@/components/album/TravelStarMap'), { ssr: false })

/**
 * 旅行星图全屏浮层（P2-32 拆分自 album 页）。城市点数据与统计由页面传入。
 *
 * 2026-12-02 与旅行档案同源修复（详见 archive/ArchiveOverlayShell.tsx 文件头）：
 * 此前 `fixed inset-0 z-[110]` 渲染在像素页 z-10 堆叠上下文内 → 被 sticky z-40
 * 页头盖住（星图右上「关闭」点不到，只能按安卓返回键）；面板高度也超出视口
 * （fixed 被祖先 transform 当成包含块）。现在统一走 ArchiveOverlayShell：
 *   · createPortal 到 body + z-145（高于页头 40、低于 Toast 150）；
 *   · 顶栏 m-safe-top-8 让开系统状态栏；
 *   · 内容区独立滚动（flex-1 overflow-y-auto overscroll-contain），
 *     72vh 的星图在矮屏上也能滚动查看统计行，且滚到头不会带着整页反弹；
 *   · useModalLayer 仍由基座提供：返回键 / ESC / 焦点圈定 / 背景 inert / 滚动锁。
 */
export default function AlbumStarMapOverlay({
  cities,
  stats,
  onSelectCity,
  onClose,
}: {
  cities: StarCity[]
  stats: { cities: number; days: number; photos: number }
  onSelectCity: (city: { name: string }) => void
  onClose: () => void
}) {
  return (
    <ArchiveOverlayShell
      ariaLabel="旅行星图"
      dataLayer="travel-starmap"
      onClose={onClose}
      renderBar={(requestClose) => (
        <>
          <span className="min-w-0 truncate font-zpix text-sm font-bold tracking-widest text-album-accent">
            旅行星图
          </span>
          <button
            type="button"
            onClick={requestClose}
            aria-label="关闭旅行星图"
            className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-white/15 bg-white/10 px-3 text-xs text-album-text1 transition-colors hover:bg-white/20 active:scale-95"
          >
            关闭
          </button>
        </>
      )}
    >
      <main className="mx-auto w-full max-w-3xl px-4 py-5">
        <ErrorBoundary label="TravelStarMap">
          <TravelStarMap cities={cities} stats={stats} onSelectCity={onSelectCity} />
        </ErrorBoundary>
      </main>
    </ArchiveOverlayShell>
  )
}
