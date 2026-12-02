'use client'

import { useMemo, useState } from 'react'
import { ArrowLeft, MapPin } from '@/lib/mobile/icon-system'
import { Icon } from '@/components/mobile/Icon'
import AlbumPhoto from './AlbumPhoto'
import AlbumDayDivider from './AlbumDayDivider'
import PhotoViewer, { type PhotoViewerItem } from './PhotoViewer'
import PixelBadge from './PixelBadge'
import TravelFilmCard from './TravelFilmCard'
import TravelLocationBadge from './TravelLocationBadge'
import TravelTimeline from './TravelTimeline'
import ArchiveOverlayShell from './archive/ArchiveOverlayShell'

export interface TravelArchiveDay {
  date: string
  title: string
  images: string[]
}

export interface TravelArchiveCity {
  name: string
  province: string
  images: string[]
  date: string
  days?: TravelArchiveDay[]
}

interface TravelArchiveViewProps {
  city: TravelArchiveCity
  onClose: () => void
}

/**
 * 旅行档案视图：封面 = TravelFilmCard hero，档案信息 + 按 city.days 分天的 DAY 分隔
 * + 照片网格 + 全屏查看器。
 *
 * 2026-12-02 真机三阻塞问题修复（详见 archive/ArchiveOverlayShell.tsx 文件头）
 * ----------------------------------------------------------------------------
 * · 浮层改 createPortal 到 body（z-145）：此前被困在像素页 z-10 堆叠上下文里、
 *   且祖先动画残留 transform 成为 fixed 包含块 → 顶栏被页头盖住点不到。
 * · 结构改 fixed inset-0 flex flex-col：顶栏 flex-none + 安全区内边距；
 *   内容区 flex-1 overflow-y-auto overscroll-contain。此前是整块面板自己纵向滚动、
 *   面板高度 1268 > 视口 844，底部内容在视口外，手指滑不动/滑不到。
 * · 内容按 city.days 分组：此前只渲染一个 DAY 01 就平铺全部照片，完全忽略 days
 *   （大理种子数据 3 天 11 张会显示成「DAY 01 · 全部 11 张」）。无 days 时回退单天。
 * · PhotoViewer 的索引按「分日累计偏移」映射（文档既有约定），点第 N 天第 M 张
 *   打开的是 flatten 后的第 (offset[N] + M) 张，左右切换顺序与视觉顺序一致。
 */
export default function TravelArchiveView({ city, onClose }: TravelArchiveViewProps) {
  const [viewerIndex, setViewerIndex] = useState<number | null>(null)

  /**
   * 分天列表：优先 city.days；没有 days（旧数据/离线兜底）时回退成单天，
   * 且单天的照片用 city.images（days[].images 与 city.images 同源，但兜底不能取空）。
   */
  const dayList = useMemo<TravelArchiveDay[]>(() => {
    if (city.days && city.days.length > 0) return city.days
    return [{ date: city.date, title: city.name, images: city.images }]
  }, [city.days, city.date, city.name, city.images])

  /**
   * 网格 → 查看器索引映射。
   * dayOffsets[i] = 第 i 天第一张在 flatten 后的下标；PhotoViewer 的左右切换
   * 在 flatten 后的序列上工作，所以视觉顺序（DAY 01 → DAY 03）与切换顺序一致。
   */
  const { viewerImages, dayOffsets } = useMemo(() => {
    const offsets: number[] = []
    const images: PhotoViewerItem[] = []
    for (let di = 0; di < dayList.length; di += 1) {
      offsets.push(images.length)
      dayList[di].images.forEach((src, si) => {
        images.push({ src, alt: `${city.name} DAY ${di + 1} · ${si + 1}` })
      })
    }
    return { viewerImages: images, dayOffsets: offsets }
  }, [dayList, city.name])

  const dayCount = dayList.length
  const photoCount = viewerImages.length
  const timelineSubtitle = `${city.province ? `${city.province} · ` : ''}${dayCount > 1 ? `${dayCount} 天 · ` : ''}${photoCount} 张照片`

  return (
    <ArchiveOverlayShell
      ariaLabel={`${city.name} 旅行档案`}
      dataLayer="travel-archive"
      onClose={onClose}
      /* 查看器打开时忽略外层关闭请求：否则 ESC 会同时命中两层（各自 window 监听），
         两层一起关。返回键逐层关闭由 use-close-on-back 的栈保证，不受影响。 */
      canClose={() => viewerIndex === null}
      renderBar={(requestClose) => (
        <>
          {/* 44px 命中区（min-h-11）：此前 py-1.5 只有 30px，真机顶栏被状态栏压住后更难点 */}
          <button
            type="button"
            onClick={requestClose}
            aria-label="返回相册"
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 text-xs text-album-text1 transition-colors hover:bg-white/20 active:scale-95"
          >
            <Icon icon={ArrowLeft} size="sm" />
            返回相册
          </button>
          <span className="min-w-0 truncate font-zpix text-sm font-bold tracking-widest text-album-accent">
            {city.name} · 旅行档案
          </span>
        </>
      )}
      overlay={
        viewerIndex !== null && viewerImages.length > 0 ? (
          <PhotoViewer
            images={viewerImages}
            index={viewerIndex}
            onClose={() => setViewerIndex(null)}
            onIndexChange={setViewerIndex}
          />
        ) : null
      }
    >
      <main className="mx-auto w-full max-w-3xl px-4 py-5">
        <TravelFilmCard
          variant="hero"
          coverUrl={city.images[0]}
          cityName={city.name}
          title={`${city.name} 旅行档案`}
          dateRange={city.date}
          photoCount={photoCount}
        />

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <TravelLocationBadge location={city.province ? `${city.province} · ${city.name}` : city.name} />
          <PixelBadge className="gap-1.5">
            <Icon icon={MapPin} size="sm" />
            {city.date}
          </PixelBadge>
          <PixelBadge>{photoCount} 张</PixelBadge>
          {dayCount > 1 && <PixelBadge>{dayCount} 天</PixelBadge>}
        </div>

        <div className="mt-4 rounded-2xl border border-white/10 bg-album-surface p-4">
          <TravelTimeline
            items={[
              {
                label: city.date,
                title: city.name,
                subtitle: timelineSubtitle,
              },
            ]}
          />
        </div>

        {dayList.map((day, di) => (
          <section key={`${day.date}-${di}`} className="mt-5" aria-label={`DAY ${di + 1}${day.title ? ` · ${day.title}` : ''}`}>
            <AlbumDayDivider day={di + 1} label={day.title || city.name} />
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {day.images.map((src, si) => (
                <AlbumPhoto
                  key={`${src}-${si}`}
                  src={src}
                  alt={`${city.name} DAY ${di + 1} · ${si + 1}`}
                  aspect="square"
                  onClick={() => setViewerIndex(dayOffsets[di] + si)}
                />
              ))}
            </div>
          </section>
        ))}
      </main>
    </ArchiveOverlayShell>
  )
}