'use client'

import Link from 'next/link'
import { ArrowRight, Images, MapPin } from '@/lib/mobile/icon-system'
import { travelTypeIconOf } from '@/lib/mobile/icon-system'
import { Icon } from '@/components/mobile/Icon'
import CountUp from '@/components/motion/CountUp'
import RevealOnScroll from '@/components/motion/RevealOnScroll'
import SpotlightCard from '@/components/motion/SpotlightCard'
import TiltCard from '@/components/motion/TiltCard'
import { spacePlansHref, type SpacePlan } from './plans/plan-types'
import { planHeadlineOf } from './plans/plan-summary'
import type { SpaceOverviewAlbum, SpaceOverviewTravel } from '@/lib/modules/space/space-overview.types'

/**
 * 空间详情顶部 · Bento 总览（M3）。
 *
 * 为什么把原来的四格统计条换成 Bento：统计条只回答"有多少"，
 * 而用户打开空间想知道的其实是"这三块各自到哪一步了"——
 * 记录有没有新封面、下一趟计划排到第几天、相册里攒了多少张。
 * Bento 用**不等宽**的三格把"内容体量"和"入口"合成同一块：
 *   · 记录（大格，占满宽度）：段数 + 最近 3 张封面 —— 空间的门面；
 *   · 计划（中格 3/5）：计划数 + 主计划" N 天 · 已填 x/y 项" + 进度条；
 *   · 相册（小格 2/5）：照片总数 + 相册本数。
 *
 * 动效（M1 原语，按 motion-picks #6/#1/#7/#8）：
 *   · RevealOnScroll 逐格错峰（60ms 递增）：滚到就位，一次性；
 *   · TiltCard：桌面精确指针才倾斜（≤5°），触屏完全不接管；
 *   · SpotlightCard：指针光斑，触屏长按才亮，低端机/reduce 关闭；
 *   · CountUp：三个数字各自从 0 滚到终值（SSR 首帧就是终值，不闪）。
 *   动画对象：3 个 reveal + 3 个 countUp = 6 个，刚好卡在"每屏 ≤6"的线上；
 *   tilt / spotlight 只由指针驱动，静止时不产生任何逐帧任务。
 *
 * 数据：全部来自既有 SpaceOverview（stats + travels + albums），
 * 计划数据走 useSpacePlans 的共享快照（与下方计划区块**同一次请求**）。
 */
export function SpaceBentoOverview({
  spaceSlug,
  stats,
  travels,
  albums,
  plans,
  plansLoading,
}: {
  spaceSlug: string
  stats: { travelCount: number; albumCount: number; memoryCount: number; mediaCount: number }
  travels: SpaceOverviewTravel[]
  albums: SpaceOverviewAlbum[]
  plans: SpacePlan[]
  plansLoading: boolean
}) {
  const headline = planHeadlineOf(plans)
  const latestTravel = travels[0] ?? null
  const recentCovers = travels.slice(0, 3)
  const leadAlbum = albums[0] ?? null
  const progressPercent = headline.plan && headline.total > 0 ? headline.progress : null

  return (
    <section className="space-bento" aria-label="空间总览">
      {/* ① 记录：大格 */}
      <RevealOnScroll className="space-bento-cell space-bento-cell--record" y={14}>
        <TiltCard maxTilt={5} className="space-bento-tilt">
          <SpotlightCard radius={260} className="space-bento-spot">
            <Link href="/travel" className="space-bento-tile space-bento-tile--record">
              <span className="space-bento-top">
                <span className="space-bento-eyebrow">旅行记录</span>
                <span className="space-bento-go" aria-hidden="true">
                  全部
                  <Icon icon={ArrowRight} size="sm" />
                </span>
              </span>
              <span className="space-bento-body">
                <span className="space-bento-num">
                  <CountUp value={stats.travelCount} />
                  <em>段</em>
                </span>
                <span className="space-bento-covers" aria-hidden="true">
                  {recentCovers.length > 0 ? (
                    recentCovers.map((t, i) => (
                      <span key={t.id} className="space-bento-cover space-cover" data-pos={i}>
                        <Icon icon={travelTypeIconOf(t.travelType)} size="sm" />
                      </span>
                    ))
                  ) : (
                    <span className="space-bento-cover space-bento-cover--empty">
                      <Icon icon={MapPin} size="sm" />
                    </span>
                  )}
                </span>
              </span>
              <span className="space-bento-sub truncate">
                {latestTravel ? `最近：${latestTravel.title}` : '还没有一起记录过'}
              </span>
            </Link>
          </SpotlightCard>
        </TiltCard>
      </RevealOnScroll>

      {/* ② 计划：中格 */}
      <RevealOnScroll className="space-bento-cell space-bento-cell--plan" y={14} delay={60}>
        <TiltCard maxTilt={5} className="space-bento-tilt">
          <SpotlightCard radius={200} className="space-bento-spot">
            <Link href={spacePlansHref(spaceSlug)} className="space-bento-tile space-bento-tile--plan">
              <span className="space-bento-top">
                <span className="space-bento-eyebrow">旅行计划</span>
                <span className="space-bento-go" aria-hidden="true">
                  <Icon icon={ArrowRight} size="sm" />
                </span>
              </span>
              <span className="space-bento-num space-bento-num--sm">
                {plansLoading ? (
                  <span className="space-bento-dash" aria-label="加载中">
                    –
                  </span>
                ) : (
                  <>
                    <CountUp value={headline.count} />
                    <em>个</em>
                  </>
                )}
              </span>
              <span className="space-bento-sub truncate">
                {plansLoading
                  ? '读取中'
                  : headline.plan
                    ? `${headline.days != null ? `${headline.days} 天 · ` : ''}已填 ${headline.done}/${headline.total} 项`
                    : '一起计划下一次出发'}
              </span>
              <span
                className="space-bento-bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPercent ?? 0}
                aria-label={progressPercent != null ? `清单已填 ${progressPercent}%` : '还没有清单'}
              >
                <span
                  className="space-bento-bar-fill"
                  style={{ transform: `scaleX(${progressPercent != null && progressPercent > 0 ? progressPercent / 100 : 0})` }}
                />
              </span>
            </Link>
          </SpotlightCard>
        </TiltCard>
      </RevealOnScroll>

      {/* ③ 相册：小格 */}
      <RevealOnScroll className="space-bento-cell space-bento-cell--album" y={14} delay={120}>
        <TiltCard maxTilt={5} className="space-bento-tilt">
          <SpotlightCard radius={180} className="space-bento-spot">
            <Link href="/album" className="space-bento-tile space-bento-tile--album">
              <span className="space-bento-top">
                <span className="space-bento-eyebrow">相册</span>
                <span className="space-bento-go" aria-hidden="true">
                  <Icon icon={ArrowRight} size="sm" />
                </span>
              </span>
              <span className="space-bento-body">
                <span className="space-bento-num space-bento-num--sm">
                  <CountUp value={stats.mediaCount} />
                  <em>张</em>
                </span>
                <span className="space-bento-album-thumb" aria-hidden="true">
                  {leadAlbum?.coverUrl ? (
                    // 相册封面是已经上传到 /uploads 的动态地址，尺寸由 CSS 固定为 28px，
                    // 走 next/image 只会多一层配置依赖，这里用原生 img（同本页其它封面做法）
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={leadAlbum.coverUrl} alt="" loading="lazy" decoding="async" />
                  ) : (
                    <Icon icon={Images} size="sm" />
                  )}
                </span>
              </span>
              <span className="space-bento-sub truncate">
                {stats.albumCount > 0
                  ? `${stats.albumCount} 本相册`
                  : stats.mediaCount > 0
                    ? '还没归档'
                    : '还没有共享相册'}
              </span>
            </Link>
          </SpotlightCard>
        </TiltCard>
      </RevealOnScroll>
    </section>
  )
}

export default SpaceBentoOverview
