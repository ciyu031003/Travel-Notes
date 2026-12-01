'use client'

import Link from 'next/link'
import { Icon } from '@/components/mobile/Icon'
import RemoteImage from '@/components/mobile/RemoteImage'
import { ArrowRight, Camera, MapPin, Sparkles } from '@/lib/mobile/icon-system'
import { travelDetailHref } from '@/lib/routes'
import {
  timelineCoverOf,
  timelineDateLabel,
  timelineDayLabel,
  timelinePhotoLabel,
  timelinePosterDate,
  type Timeline3DEntry,
} from './timeline-3d-data'

/**
 * 移动端时间线 3D 卡片（M2）
 * ===========================================================================
 * 视觉语言移植自 Web 端「旅行的丝线」卡片（components/web/timeline/WebTimeline.tsx）：
 *   封面 / 日期 / 衬线标题 / 地点·天数·照片数元信息 / #序号；
 * 但移动端是**竖向轨道**上的一张张纸片，所以：
 *   · 卡片是 solid 纸面（不带玻璃糊），只靠 1px 描边 + 低饱和投影浮起来；
 *   · 序号从卡片右下角的"页码"挪到封面右上角，避免在小屏上被卡片裁掉；
 *   · 无封面时用 4 档暖色海报（data-art）+ 大字水印，而不是灰块（同 Web 的「旅」占位思路）。
 *
 * 交互：整卡可点（旅行 → /travel/[slug]；回忆没有详情页，保持不可点）。
 * 视图层只渲染结构，3D 深度由父组件按滚动位置写 transform / opacity。
 */
export function Timeline3DCard({
  entry,
  serial,
  art,
}: {
  entry: Timeline3DEntry
  /** 全局流水号（1 起），显示 #01 */
  serial: number
  /** 无封面海报的 4 档配色（0..3） */
  art: number
}) {
  const isTravel = entry.type === 'travel'
  const cover = timelineCoverOf(entry)
  const href = isTravel && entry.slug ? travelDetailHref(entry.slug) : null
  const date = timelineDateLabel(entry)
  const day = timelineDayLabel(entry)
  const photo = timelinePhotoLabel(entry)
  // 海报文字：主体用起始日（短、唯一），副行是地点 / 所属旅行
  const posterDate = timelinePosterDate(entry)
  const posterSub = entry.albumTitle || entry.location || entry.travelTitle || ''

  const inner = (
    <>
      <div className="tl3d-poster" data-art={art}>
        {cover ? (
          <RemoteImage
            src={cover}
            alt={entry.title}
            variant="thumbnail"
            fill
            priority={serial <= 2}
            className="tl3d-cover"
          />
        ) : (
          // 无封面海报：大字日期做版面主体（每张卡都有唯一日期），下面是地点/所属旅行。
          // 4 档暖色由 data-art 决定（见 timeline-3d.css），不依赖图片也有"海报感"。
          <div className="tl3d-art" aria-hidden="true">
            <span className="tl3d-art-date">{posterDate}</span>
            <span className="tl3d-art-rule" />
            {posterSub ? <span className="tl3d-art-sub">{posterSub}</span> : null}
          </div>
        )}

        <span className="tl3d-tag" data-type={entry.type}>
          <Icon icon={isTravel ? MapPin : Sparkles} size="sm" />
          {isTravel ? '旅行' : '回忆'}
        </span>
        <span className="tl3d-serial" aria-hidden="true">
          #{serial < 10 ? '0' + serial : serial}
        </span>
      </div>

      <div className="tl3d-body">
        <p className="tl3d-date">
          <span>{date}</span>
          {day ? <i aria-hidden="true" /> : null}
          {day ? <span>{day}</span> : null}
        </p>

        <h3 className="tl3d-title">{entry.title}</h3>

        {entry.description ? <p className="tl3d-desc">{entry.description}</p> : null}

        <p className="tl3d-meta">
          {entry.location ? (
            <span>
              <Icon icon={MapPin} size="sm" tone="faint" />
              {entry.location}
            </span>
          ) : null}
          {photo ? (
            <span>
              <Icon icon={Camera} size="sm" tone="faint" />
              {photo}
            </span>
          ) : null}
          {!isTravel && entry.travelTitle ? <span className="tl3d-meta-soft">{entry.travelTitle}</span> : null}
          {href ? (
            <span className="tl3d-meta-go" aria-hidden="true">
              <Icon icon={ArrowRight} size="sm" />
            </span>
          ) : null}
        </p>
      </div>
    </>
  )

  if (href) {
    return (
      <Link
        href={href}
        className="tl3d-card tl3d-card-link"
        data-tl3d-card
        aria-label={'走进：' + entry.title}
      >
        {inner}
      </Link>
    )
  }

  return (
    <div className="tl3d-card" data-tl3d-card>
      {inner}
    </div>
  )
}

export default Timeline3DCard
