'use client'

import Link from 'next/link'
import { MapPin, travelTypeIconOf, travelTypeLabelOf } from '@/lib/mobile/icon-system'
import { Icon } from '@/components/mobile/Icon'
import { travelDetailHref } from '@/lib/routes'
import { cn } from '@/lib/utils'
import { SpaceEmpty } from './SpaceSection'
import type { SpaceOverviewTravel } from '@/lib/modules/space/space-overview.types'

/**
 * 旅行记录 · 4:5 海报横向条（M3）。
 *
 * 形态：竖版 4:5 海报（票根式类型渐变 + 年份大字 + 标题压在海报底部），
 * 海报下方一行元信息。比原来的 158×142 小卡更像"一张张挂出来的照片"，
 * 也更适合横滑 —— 竖版卡片在 390 宽里正好露出 2.2 张，第三张的半边就是"可以滑"的暗示。
 *
 * 滚动规则（任务书：≥3 条才滚动）：<3 条时排成两列静态网格，
 * 避免"两张卡也能滑"这种无意义的横滑手势。滚动用原生 scroll-snap，
 * 不用 MarqueeStrip：卡片是可点目标，自动位移会让手指点错（marquee 留给展示型胶片带）。
 *
 * 数据限制（如实说明）：SpaceOverview.travels 只有 title/slug/status/startDate/
 * travelType/visibility —— 没有封面图、地点、天数、照片数。写域不含 lib/modules/**，
 * 因此海报用空间类型渐变（与列表卡同一块颜色）代替照片，元信息用接口已有的
 * 日期 / 类型 / 状态。接口补齐字段后只需在这里加一行即可显示。
 */
export function SpaceTravelStrip({
  travels,
  canEdit,
}: {
  travels: SpaceOverviewTravel[]
  canEdit: boolean
}) {
  if (travels.length === 0) {
    return (
      <SpaceEmpty
        icon={MapPin}
        text="还没有一起记录过的旅行"
        cta={canEdit ? { href: '/travel/new', label: '开始记录' } : undefined}
      />
    )
  }

  const scrolls = travels.length >= 3

  return (
    <div
      className={cn(
        'space-strip',
        scrolls ? 'is-scroll' : 'is-static',
        // 横滑条要出血到屏幕边缘：负 margin 抵消页面的 px-5 / md:px-8
        scrolls && '-mx-5 px-5 md:-mx-8 md:px-8',
      )}
    >
      {travels.map((t) => (
        <Link
          key={t.id}
          href={travelDetailHref(t.slug)}
          className={cn('space-poster m-card-pressable', scrolls && 'snap-start')}
          aria-label={`查看旅行：${t.title}`}
        >
          <span className="space-poster-frame space-cover">
            {/* 有封面就真图铺满（后端已把 coverMediaId 换成 URL），否则回退类型渐变海报 */}
            {t.coverUrl ? (
              <img
                src={t.coverUrl}
                alt=""
                aria-hidden="true"
                loading="lazy"
                decoding="async"
                className="space-poster-photo"
              />
            ) : null}
            <span className="space-poster-year" aria-hidden="true">
              {yearOf(t.startDate)}
            </span>
            <span className="space-poster-chip">
              <Icon icon={travelTypeIconOf(t.travelType)} size="sm" />
              <span>{travelTypeLabelOf(t.travelType)}</span>
            </span>
            {/* 海报中段的"水印字形"：一张没有照片的海报需要一个版面锚点，
                否则上半截会空掉。纯装饰（aria-hidden），只做静态 transform。 */}
            <span className="space-poster-glyph" aria-hidden="true">
              <Icon icon={travelTypeIconOf(t.travelType)} size="lg" />
            </span>
            <span className="space-poster-title">{t.title}</span>
          </span>
          <span className="space-poster-meta">
            <span className="truncate">
              {fmtPosterDate(t.startDate)}
              {t.dayCount && t.dayCount > 0 ? ' · ' + t.dayCount + ' 天' : ''}
            </span>
            {statusLabelOf(t.status) ? (
              <span className="space-poster-tag">{statusLabelOf(t.status)}</span>
            ) : null}
          </span>
        </Link>
      ))}
    </div>
  )
}

/** 「2026」：海报上的年份大字（没有日期就写 --，不编造年份） */
function yearOf(iso?: string | null): string {
  if (!iso) return '——'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '——' : String(d.getFullYear())
}

/** 「3.12」：海报下方的那行日期；没有日期就写"日期待定" */
function fmtPosterDate(iso?: string | null): string {
  if (!iso) return '日期待定'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '日期待定'
  return `${d.getMonth() + 1}.${d.getDate()}`
}

/** 状态标签：只给"计划中"，已完成不加噪（记录区里大多数本来就是已完成） */
function statusLabelOf(status: string): string {
  if (status === 'PLANNED') return '计划中'
  if (status === 'ONGOING') return '进行中'
  return ''
}

export default SpaceTravelStrip