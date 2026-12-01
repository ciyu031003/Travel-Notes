'use client'

import Link from 'next/link'
import { Images } from '@/lib/mobile/icon-system'
import { Icon } from '@/components/mobile/Icon'
import { cn } from '@/lib/utils'
import { SpaceEmpty } from './SpaceSection'
import type { SpaceOverviewAlbum } from '@/lib/modules/space/space-overview.types'

/**
 * 相册 · 三列 Bento 网格（M3）。
 *
 * 形态：3 列网格 + **首图大格**（2×2 跨格）。其余相册按"整列"排进右侧一列，
 * 于是 3 本相册 = 一个 2×2 大格 + 右侧一列两小格，四四方方不留空洞。
 * 1 本时大格独占整行；2 本时右侧那本纵向拉满 —— 三种数量都成立，
 * 不会出现"网格右下角缺一块"的视觉残破。
 *
 * 计数：大格与每张小格都带自己的张数（接口的 mediaCount），
 * 区块标题右侧给"总照片数"，扫一眼就知道这个相册攒了多少。
 *
 * 交互：整格可点，统一进 /album（相册页内再选具体画册 —— 与既有入口保持一致，
 * 不新造路由）。图片用原生 img + lazy + onError 兜底（同本页其它封面做法）。
 */
export function SpaceAlbumBento({
  albums,
  mediaCount,
}: {
  albums: SpaceOverviewAlbum[]
  mediaCount: number
}) {
  if (albums.length === 0) {
    return (
      <SpaceEmpty
        icon={Images}
        text={mediaCount > 0 ? `${mediaCount} 张照片还没有归进相册` : '还没有共享相册'}
        cta={{ href: '/album', label: '上传照片' }}
      />
    )
  }

  // 只展示前 3 本：这是"预览"，不是相册列表（右上角「查看全部 →」去全量）
  const visible = albums.slice(0, 3)
  const [lead, ...rest] = visible

  return (
    <div className="space-album-bento" data-count={String(visible.length)}>
      <AlbumTile album={lead} lead />
      {rest.map((a) => (
        <AlbumTile key={a.id} album={a} />
      ))}
    </div>
  )
}

function AlbumTile({ album, lead = false }: { album: SpaceOverviewAlbum; lead?: boolean }) {
  return (
    <Link
      href="/album"
      className={cn('space-album-tile m-card-pressable', lead && 'is-lead')}
      aria-label={`打开相册：${album.title}，${album.mediaCount} 张`}
    >
      <span className="space-album-frame">
        {/* 占位图标常驻最底层：封面缺失 / 加载失败 / 懒加载未完成都不会留空洞 */}
        <span className="space-album-fallback" aria-hidden="true">
          <Icon icon={Images} size={lead ? 'lg' : 'md'} />
        </span>
        {album.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={album.coverUrl}
            alt=""
            loading="lazy"
            decoding="async"
            className="space-album-img"
            onError={(e) => {
              e.currentTarget.style.display = 'none'
            }}
          />
        ) : null}
        <span className="space-album-count tabular-nums">{album.mediaCount}</span>
        {lead ? (
          <span className="space-album-caption">
            <span className="truncate text-[13px] font-semibold leading-4">{album.title}</span>
            <span className="space-album-caption-meta tabular-nums">
              {album.mediaCount} 张照片
            </span>
          </span>
        ) : null}
      </span>
    </Link>
  )
}

export default SpaceAlbumBento
