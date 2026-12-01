'use client'

import { useMemo, useRef, type PointerEvent } from 'react'
import Link from 'next/link'
import { motion, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform } from 'motion/react'
import { Icon } from '@/components/mobile/Icon'
import RemoteImage from '@/components/mobile/RemoteImage'
import { travelDetailHref } from '@/lib/routes'
import { cn, formatDate } from '@/lib/utils'
import { CalendarDays, ChevronDown, ChevronRight, Images, MapPin, Plus } from '@/lib/mobile/icon-system'
import '@/components/travel/travel-journey-poster.css'

/**
 * 旅程页「电影沉浸海报」（C · 2026-12-01）
 * ----------------------------------------------------------------------------
 * 旧版是「左图右文」的横条卡 —— 18 段旅程排下来像一张 Excel，标题被 96px 缩略图挤成一行。
 * 现在改成影院海报式大卡：整块封面 + 底部渐变 + 衬线大标题 + 克制的元信息，
 * 首张 4:5（竖版海报），其后 16:9（横版剧照），只放最近 3 段，其余收进「更多旅途」。
 *
 * 三条体验细节：
 *   1. 视差：封面层随滚动 ±5% 位移（scale 1.12 兜住边缘），滚动时海报"活"起来；
 *   2. tilt：桌面指针悬停时轻微 3D 倾斜（触屏 / reduce-motion 不启用）；
 *   3. 无封面：不是灰块，而是按 slug 稳定取一个「文字海报」色调 + 标题首字水印。
 *
 * 只做展示层：不改取数，也不改详情路由（travelDetailHref 与旧卡一致）。
 */

export interface TravelPosterPost {
  slug: string
  title: string
  date?: string
  /** 返程日（O1：/api/travels 新增；空 = 一日游或没填） */
  endDate?: string
  /** 共几天（O1：含首尾，同日=1；空 = 旧接口/旧文章，不显示天数） */
  dayCount?: number | null
  description?: string
  cover?: string
  images?: string[]
  location?: string
  confirmed?: boolean
  localOnly?: boolean
}

const TONES = 4

/** 无封面时的文字海报色调：由 slug 稳定散列，刷新/换设备都不跳色 */
function posterTone(slug: string): number {
  let hash = 0
  for (let i = 0; i < slug.length; i += 1) {
    hash = (hash * 31 + slug.charCodeAt(i)) % 9973
  }
  return hash % TONES
}

/** 首字水印（跳过标点/空白，取第一个"有画面"的字） */
function posterMonogram(title: string): string {
  const clean = title.replace(/[\s·、，。,.!?！？：:；;（）()\[\]「」“”"']/g, '')
  return clean.slice(0, 1) || '旅'
}

/** 元信息里的一段（带自己的图标，避免"有没有地点"影响图标落位） */
interface PosterMetaPart {
  key: string
  text: string
  icon?: typeof MapPin
}

/**
 * 海报元信息：地点 · 日期 · N 天 · 照片数。
 * 「N 天」来自 /api/travels 的 dayCount（O1）；旧数据没有这个字段时整段不出现，
 * 不显示"未知天数"这种噪音。
 */
function metaParts(post: TravelPosterPost): PosterMetaPart[] {
  const parts: PosterMetaPart[] = []
  if (post.location) parts.push({ key: 'location', text: post.location, icon: MapPin })
  if (post.date) parts.push({ key: 'date', text: formatDate(post.date), icon: CalendarDays })
  if (typeof post.dayCount === 'number' && Number.isFinite(post.dayCount) && post.dayCount > 0) {
    parts.push({ key: 'days', text: post.dayCount + ' 天' })
  }
  const photoCount = post.images?.length ?? 0
  if (photoCount > 0) parts.push({ key: 'photos', text: photoCount + ' 张照片' })
  return parts
}

export interface TravelJourneyPosterProps {
  post: TravelPosterPost
  /** 0 = 首张竖版海报；≥1 = 横版剧照 */
  index?: number
  featured?: boolean
  className?: string
}

export default function TravelJourneyPoster({
  post,
  index = 0,
  featured = false,
  className,
}: TravelJourneyPosterProps) {
  const reduceMotion = useReducedMotion()
  const ref = useRef<HTMLDivElement | null>(null)
  const cover = post.cover || post.images?.[0] || ''

  // 视差：封面层在卡片进入/离开视口的过程中做 ±5% 位移
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] })
  const parallax = useTransform(scrollYProgress, [0, 1], reduceMotion ? ['0%', '0%'] : ['-5%', '5%'])

  // tilt：只对鼠标生效，触屏/降低动态时保持平面
  const tiltX = useMotionValue(0)
  const tiltY = useMotionValue(0)
  const springX = useSpring(tiltX, { stiffness: 210, damping: 22, mass: 0.6 })
  const springY = useSpring(tiltY, { stiffness: 210, damping: 22, mass: 0.6 })

  const handlePointerMove = (event: PointerEvent<HTMLElement>) => {
    if (reduceMotion || event.pointerType !== 'mouse') return
    const box = event.currentTarget.getBoundingClientRect()
    if (!box.width || !box.height) return
    const px = (event.clientX - box.left) / box.width - 0.5
    const py = (event.clientY - box.top) / box.height - 0.5
    tiltY.set(px * 7)
    tiltX.set(py * -5)
  }

  const resetTilt = () => {
    tiltX.set(0)
    tiltY.set(0)
  }

  const tone = useMemo(() => posterTone(post.slug), [post.slug])
  const monogram = useMemo(() => posterMonogram(post.title), [post.title])
  const meta = metaParts(post)
  const statusLabel = post.confirmed === false ? '进行中' : '已归档'

  return (
    <motion.article
      ref={ref}
      className={cn('tjp-poster', featured ? 'tjp-poster--hero' : 'tjp-poster--wide', className)}
      data-testid="travel-journey-poster"
      data-featured={featured ? '1' : '0'}
      data-tone={tone}
      initial={reduceMotion ? false : { opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: reduceMotion ? 0 : 0.42,
        delay: reduceMotion ? 0 : Math.min(index, 3) * 0.07,
        ease: [0.22, 1, 0.36, 1],
      }}
      style={{ rotateX: springX, rotateY: springY, transformPerspective: 1000 }}
      onPointerMove={handlePointerMove}
      onPointerLeave={resetTilt}
      onPointerCancel={resetTilt}
    >
      <Link href={travelDetailHref(post.slug)} className="tjp-link" aria-label={'打开旅行档案：' + post.title}>
        {/* 封面层：图 / 文字海报（无封面）+ 底部渐变 */}
        <motion.div className="tjp-media" aria-hidden="true" style={{ y: parallax }}>
          {cover ? (
            <RemoteImage
              src={cover}
              alt=""
              variant="preview"
              fill
              priority={featured}
              className="tjp-img"
            />
          ) : (
            <div className="tjp-plate">
              <span className="tjp-plate-glow" />
              <span className="tjp-plate-ring" />
              <span className="tjp-plate-mark">{monogram}</span>
            </div>
          )}
        </motion.div>
        <span className="tjp-scrim" aria-hidden="true" />
        <span className="tjp-frame" aria-hidden="true" />

        {/* 角标：玻璃票根（状态 + 待同步） */}
        <div className="tjp-top">
          <span className="tjp-status">
            <span className="tjp-status-dot" aria-hidden="true" />
            {statusLabel}
          </span>
          {post.localOnly && <span className="tjp-status tjp-status--muted">待同步</span>}
        </div>

        {/* 正文：衬线大标题 + 克制元信息 */}
        <div className="tjp-body">
          <p className="tjp-kicker">
            {'旅程 · '}
            {String(index + 1).padStart(2, '0')}
          </p>
          <h2 className="tjp-title">{post.title}</h2>
          {meta.length > 0 && (
            <p className="tjp-meta">
              {meta.map((part, i) => (
                <span key={part.key} className="tjp-meta-item">
                  {i > 0 && <span className="tjp-dot" aria-hidden="true" />}
                  {part.icon ? <Icon icon={part.icon} size="sm" /> : null}
                  <span>{part.text}</span>
                </span>
              ))}
            </p>
          )}
          <span className="tjp-cta">
            {'打开旅行档案'}
            <Icon icon={ChevronRight} size="sm" />
          </span>
        </div>
      </Link>
    </motion.article>
  )
}

/** 「更多旅途」入口：把第 4 段之后收进入口，点开才展开（不再是无限长的列表墙） */
export function TravelJourneyMoreEntry({
  expanded,
  hiddenCount,
  onToggle,
}: {
  expanded: boolean
  hiddenCount: number
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      className={cn('tjp-more', expanded && 'is-expanded')}
      aria-expanded={expanded}
      onClick={onToggle}
    >
      <span className="tjp-more-icon" aria-hidden="true">
        <Icon icon={Images} size="sm" />
      </span>
      <span className="tjp-more-copy">
        <span className="tjp-more-title">{expanded ? '收起旅途' : '更多旅途'}</span>
        <span className="tjp-more-sub">
          {hiddenCount > 0 ? '还有 ' + hiddenCount + ' 段旅程' : '全部旅程已展开'}
        </span>
      </span>
      <span className="tjp-more-arrow" aria-hidden="true">
        <Icon icon={ChevronDown} size="sm" />
      </span>
    </button>
  )
}

/** 展开后的「其余旅途」：紧凑玻璃行，只为找得到，不抢海报的戏 */
export function TravelJourneyRestList({
  posts,
  className,
}: {
  posts: TravelPosterPost[]
  className?: string
}) {
  if (posts.length === 0) return null
  return (
    <ul className={cn('tjp-rest', className)}>
      {posts.map((post) => {
        const cover = post.cover || post.images?.[0] || ''
        return (
          <li key={post.slug} className="tjp-rest-item">
            <Link href={travelDetailHref(post.slug)} className="tjp-rest-link">
              <span className="tjp-rest-thumb" aria-hidden="true">
                {cover ? (
                  <RemoteImage src={cover} alt="" variant="thumbnail" fill className="tjp-img" />
                ) : (
                  <span className="tjp-rest-blank" data-tone={posterTone(post.slug)}>
                    {posterMonogram(post.title)}
                  </span>
                )}
              </span>
              <span className="tjp-rest-copy">
                <span className="tjp-rest-title">{post.title}</span>
                <span className="tjp-rest-meta">
                  {post.location ? <>{post.location} · </> : null}
                  {formatDate(post.date || '')}
                  {typeof post.dayCount === 'number' && post.dayCount > 0
                    ? ' · ' + post.dayCount + ' 天'
                    : null}
                </span>
              </span>
              <Icon icon={ChevronRight} size="sm" className="tjp-rest-arrow" />
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

/** 优雅空态：仍然是一张「海报」，只是没有内容 —— 避免一片空白卡片 */
export function TravelJourneyEmpty({
  title,
  description,
  actionLabel,
  onAction,
  showCreateIcon = false,
}: {
  title: string
  description?: string
  actionLabel: string
  onAction: () => void
  showCreateIcon?: boolean
}) {
  return (
    <div className="tjp-empty" data-testid="travel-journey-empty">
      <div className="tjp-empty-plate" aria-hidden="true">
        <span className="tjp-plate-glow" />
        <span className="tjp-plate-ring" />
        <span className="tjp-empty-mark">{showCreateIcon ? '+' : '旅'}</span>
      </div>
      <div className="tjp-empty-copy">
        <p className="tjp-empty-kicker">旅程手帖</p>
        <h3 className="tjp-empty-title">{title}</h3>
        {description && <p className="tjp-empty-desc">{description}</p>}
        <button type="button" className="tjp-empty-action" onClick={onAction}>
          {showCreateIcon && <Icon icon={Plus} size="sm" />}
          {actionLabel}
          <Icon icon={ChevronRight} size="sm" />
        </button>
      </div>
    </div>
  )
}
