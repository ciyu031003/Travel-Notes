'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import styles from './dashboard.module.css'
import { LargeTitle } from '@/components/mobile/LargeTitle'
import { Icon } from '@/components/mobile/Icon'
import { IconBadge } from '@/components/mobile/IconBadge'
import { CountUp } from '@/components/mobile/CountUp'
import { Stagger } from '@/components/mobile/Stagger'
import { EmptyState } from '@/components/mobile/EmptyState'
import { Button } from '@/components/mobile/Button'
import RemoteImage from '@/components/mobile/RemoteImage'
import {
  NAV_ICON,
  ChevronRight,
  travelTypeIconOf,
  travelTypeLabelOf,
  travelTypeToneOf,
} from '@/lib/mobile/icon-system'
import { useApi } from '@/lib/client/use-api'
import { apiUrl } from '@/lib/api-base'
import {
  buildMonthSeries,
  cityShares,
  countByMonth,
  datedTravelCount,
  deltaOf,
  formatAmount,
  formatDayCn,
  formatMoney,
  heatRows,
  latestMonthKey,
  monthKeyFromMs,
  shiftMonthKey,
} from './dashboard-data'
import type { HeatRow } from './dashboard-data'
import type { DashboardData, DashboardSummary, DashboardTravelPost, TravelsResponse } from './types'

/**
 * 数据看板（D · 全面重做）
 *
 * 版式：概览玻璃卡（旅行/城市/天数/照片/花费）→ 出发节奏（旅行 / 花费双口径）
 *      → 年度热力 → 城市分布 → 旅行类型 → 最近动态。
 *
 * 取形参考（详见 dashboard.module.css 文件头）：
 *   BoardUI stat-cards / revenue-chart-card / contributions-card / bar-list-card，
 *   shadcn registry chart 系列。全部「取形不用库」：没有新增依赖，
 *   图表是纯 CSS（柱状/热力）与手写 SVG（环形），动效只走 --motion-* token。
 *
 * 数据来源：/api/dashboard（概览数字 + O1 服务端聚合的花费/预算/天数/按月）、
 * /api/me（summary，与「我的」同源）、/api/travels（城市与最近动态的地理原文）。
 * ⚠️ 2026-12-01 起花费不再逐本拉 /api/travels/:id/expenses（N+1 已删），
 *    改为读 /api/dashboard 的 totalExpenseCents / budgetCents / monthly。
 */

const SHARE_FGS = [
  'var(--m-tone-sun-fg)',
  'var(--m-tone-accent-fg)',
  'var(--m-tone-mint-fg)',
  'var(--m-tone-sky-fg)',
  'var(--m-tone-lavender-fg)',
  'var(--m-tone-peach-fg)',
]

const TYPE_COLORS = [
  'var(--m-tone-accent-fg)',
  'var(--m-tone-sun-fg)',
  'var(--m-tone-mint-fg)',
  'var(--m-tone-sky-fg)',
  'var(--m-tone-lavender-fg)',
  'var(--m-tone-peach-fg)',
]

const HEAT_LEVELS = [0, 1, 2, 3, 4]

type TrendMode = 'trips' | 'spend'

/** 卡片小节标题：图标胶囊 + 标题 + 右侧附加信息 */
function SectionHead({
  icon,
  title,
  aside,
}: {
  icon: LucideIcon
  title: string
  aside?: ReactNode
}) {
  return (
    <div className="m2-section-head mb-3">
      <div className="flex min-w-0 items-center gap-2">
        <span className="flex h-8 w-8 flex-none items-center justify-center rounded-[10px] bg-[var(--m-tone-accent-bg)] text-[var(--m-tone-accent-fg)]">
          <Icon icon={icon} size="sm" />
        </span>
        <h2 className="m2-section-title truncate">{title}</h2>
      </div>
      {aside}
    </div>
  )
}

/** 涨跌胶囊：向上=蜜黄（好），向下=天蓝（克制），持平/首次=粉/薄荷 */
function DeltaPill({ label, tone }: { label: string; tone: 'up' | 'down' | 'flat' | 'new' }) {
  const toneClass =
    tone === 'up'
      ? 'm2-pill-honey'
      : tone === 'down'
        ? 'm2-pill-sky'
        : tone === 'new'
          ? 'm2-pill-mint'
          : 'm2-pill-pink'
  return <span className={cn('m2-pill shrink-0', toneClass)}>{label}</span>
}

function HeroStat({ value, label }: { value: number | string; label: string }) {
  return (
    <div className="min-w-0">
      <p className={styles.kpiValue}>
        {typeof value === 'number' ? <CountUp value={value} /> : value}
      </p>
      <p className="mt-1 text-[11px] leading-[14px] text-[var(--m-muted)]">{label}</p>
    </div>
  )
}

/** 没有 id 的旧文章：用 slug/title 生成稳定 key */
function fallbackKey(post: DashboardTravelPost): string {
  const base = (post.slug ?? '') + (post.title ?? '')
  let hash = 0
  for (let i = 0; i < base.length; i += 1) hash = (hash * 31 + base.charCodeAt(i)) % 1_000_000
  return String(hash)
}

/** 热力格的一行（年份 + 12 个月）；用 Fragment 让格子直接排进父级 grid */
function HeatRowCells({ row }: { row: HeatRow }) {
  return (
    <>
      <span className={styles.heatYear} aria-hidden="true">
        {row.year}
      </span>
      {row.cells.map((cell) => (
        <span
          key={row.year + '-' + cell.month}
          className={styles.heatCell}
          data-level={cell.level}
          aria-hidden="true"
          title={row.year + ' 年 ' + cell.month + ' 月 · ' + cell.count + ' 次'}
        />
      ))}
    </>
  )
}

export default function DashboardClient({
  data,
  summary,
}: {
  data: DashboardData
  summary?: DashboardSummary | null
}) {
  const travelsState = useApi<TravelsResponse>(apiUrl('/api/travels'))
  const posts = useMemo<DashboardTravelPost[]>(
    () => travelsState.data?.posts ?? [],
    [travelsState.data],
  )
  const sortedPosts = useMemo(
    () => posts.slice().sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')),
    [posts],
  )

  /**
   * 花费口径（O1）：直接读 /api/dashboard 的服务端聚合字段。
   *
   * 旧实现在这里逐本旅行拉 /api/travels/:id/expenses 再自己相加 —— 17 段旅程就是
   * 17 个请求（Network 里能数到），旅行越多首页越慢。现在聚合在服务端由
   * lib/modules/dashboard/aggregate.ts 用 2 条 SQL 算完，前端只读字段。
   *
   * 字段缺失（老服务端 / 聚合失败）= spendReady false：花费格子显示「—」，
   * 其余块照常展示 —— 不因为缺一块把整页打成错误态。
   */
  const spendReady = typeof data.totalExpenseCents === 'number'
  const spendTotalYuan = (data.totalExpenseCents ?? 0) / 100
  const spendCount = data.expenseCount ?? 0
  const budgetTotalYuan = (data.budgetCents ?? 0) / 100
  /** 'YYYY-MM' → 已记账金额（元）；服务端已补满 12 个月（含 0 月） */
  const spendByMonth = useMemo(() => {
    const map: Record<string, number> = {}
    for (const point of data.monthly ?? []) {
      if (!point || typeof point.month !== 'string') continue
      map[point.month] = (point.expenseCents ?? 0) / 100
    }
    return map
  }, [data.monthly])
  /**
   * 真正「有账目」的月份：服务端把没有账目的月份补成了 0，
   * 趋势窗口的回退判断不能把它们当成「有记录」，否则永远锚在本月、空图不回落。
   */
  const spendMonthKeys = useMemo(
    () => Object.entries(spendByMonth).filter(([, value]) => value > 0).map(([key]) => key),
    [spendByMonth],
  )
  /** 再往前 12 个月的已记账合计（元）；仅当窗口锚在本月时与服务端 previous 对得上 */
  const previousSpendTotal = (data.previous?.expenseCents ?? 0) / 100

  const travelCount = summary?.travelCount ?? data.travelCount ?? 0
  const cities = useMemo(() => cityShares(sortedPosts), [sortedPosts])
  const cityCount = summary?.placeCount ?? data.placeCount ?? cities.total
  const dayCount =
    typeof data.travelDays === 'number' ? data.travelDays : (summary?.travelDays ?? null)
  const photoCount = summary?.photoCount ?? data.totalPhotos ?? 0
  const provinceCount = summary?.provinceCount ?? data.provincesVisitedCount ?? 0
  const momentCount = summary?.momentCount ?? data.momentCount ?? 0
  const likeCount = summary?.likeCount ?? data.totalLikes ?? 0

  const monthlyTrips = useMemo(() => countByMonth(sortedPosts), [sortedPosts])
  /**
   * 趋势窗口默认以「本月」为末月（"近 12 个月" 就是字面意思：未来行程与更早的行程
   * 分别归「旅行热力」与「最近动态」，不会把上一年的花费挤出窗口）。
   * 若近 12 个月一条记录都没有（长期没出发的老用户），回退到"最近有记录的 12 个月"，
   * 避免整卡空柱子；此时读数标题会改成具体月份区间，不谎称"近 12 个月"。
   */
  const dataAnchorKey = useMemo(
    () => latestMonthKey([...Object.keys(monthlyTrips), ...spendMonthKeys]) ?? null,
    [monthlyTrips, spendMonthKeys],
  )
  const nowKey = useMemo(() => monthKeyFromMs(Date.now()), [])
  const sumWindow = (values: Record<string, number>, anchor: string): number => {
    let sum = 0
    for (let i = 0; i < 12; i += 1) sum += values[shiftMonthKey(anchor, -i)] ?? 0
    return sum
  }
  const nowHasData = sumWindow(monthlyTrips, nowKey) > 0 || sumWindow(spendByMonth, nowKey) > 0
  const anchorKey = nowHasData ? nowKey : (dataAnchorKey ?? nowKey)
  const windowIsNow = anchorKey === nowKey
  const tripSeries = useMemo(
    () => buildMonthSeries(monthlyTrips, anchorKey, 12),
    [monthlyTrips, anchorKey],
  )
  const spendSeries = useMemo(
    () => buildMonthSeries(spendByMonth, anchorKey, 12),
    [spendByMonth, anchorKey],
  )

  const [mode, setMode] = useState<TrendMode>('trips')
  const [activeIndex, setActiveIndex] = useState(-1)
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    const raf = requestAnimationFrame(() => setMounted(true))
    return () => cancelAnimationFrame(raf)
  }, [])

  const series = mode === 'trips' ? tripSeries : spendSeries
  const activePoint = activeIndex >= 0 && activeIndex < series.length ? series[activeIndex] : null
  const windowTotal = useMemo(
    () => series.reduce((sum, point) => sum + point.value, 0),
    [series],
  )
  const previousTotal = useMemo(() => {
    if (!anchorKey) return 0
    /**
     * 花费的上期合计由服务端 previous 给出（按月明细只回传近 12 个月）。
     * 只有锚点就是本月时才可比；窗口回退到历史月份时没有对应上期数据，按 0 处理。
     */
    if (mode === 'spend') return anchorKey === nowKey ? previousSpendTotal : 0
    let sum = 0
    for (let i = 12; i < 24; i += 1) sum += monthlyTrips[shiftMonthKey(anchorKey, -i)] ?? 0
    return sum
  }, [anchorKey, mode, monthlyTrips, nowKey, previousSpendTotal])
  const delta = activePoint ? null : deltaOf(windowTotal, previousTotal)
  const headlineValue = activePoint ? activePoint.value : windowTotal
  const barMax = Math.max(1, ...series.map((point) => point.value))

  const heat = useMemo(() => heatRows(sortedPosts), [sortedPosts])

  const typeStats = useMemo(() => data.travelTypeStats ?? [], [data.travelTypeStats])
  const typeTotal = useMemo(
    () => typeStats.reduce((sum, item) => sum + item.count, 0),
    [typeStats],
  )
  const donut = useMemo(() => {
    const radius = 38
    const circumference = 2 * Math.PI * radius
    let offset = 0
    const segments = typeStats.map((item, index) => {
      const length = typeTotal > 0 ? (item.count / typeTotal) * circumference : 0
      const segment = {
        type: item.type,
        count: item.count,
        percent: typeTotal > 0 ? Math.round((item.count / typeTotal) * 100) : 0,
        color: TYPE_COLORS[index % TYPE_COLORS.length],
        length,
        offset,
      }
      offset += length
      return segment
    })
    return { radius, circumference, segments }
  }, [typeStats, typeTotal])

  const recent = sortedPosts.slice(0, 4)
  const isEmpty = travelCount === 0 && sortedPosts.length === 0
  const latest = sortedPosts.find((post) => formatDayCn(post.date) !== '')
  const spendLabel = spendReady ? formatAmount(spendTotalYuan) : '—'
  const spendCaption = spendReady
    ? spendCount > 0
      ? '已记账 ' + spendCount + ' 笔'
      : '还没记过账'
    : '花费汇总暂不可用'

  const windowTrips = tripSeries.reduce((sum, point) => sum + point.value, 0)
  const trendCaption =
    mode === 'trips'
      ? windowTrips + ' 次出发在这 12 个月里 · 全部 ' + datedTravelCount(sortedPosts) + ' 次有日期'
      : budgetTotalYuan > 0
        ? '已记账 ' + spendCount + ' 笔 · 预算合计 ' + formatMoney(budgetTotalYuan)
        : spendCount > 0
          ? '已记账 ' + spendCount + ' 笔 · 按记账月份归月'
          : '还没记过账'

  const firstPoint = series[0]
  const lastPoint = series[series.length - 1]
  const windowLabel =
    windowIsNow || !firstPoint || !lastPoint
      ? '近 12 个月'
      : firstPoint.year + '年' + firstPoint.month + '月–' + lastPoint.year + '年' + lastPoint.month + '月'
  const readoutLabel = activePoint
    ? activePoint.year + ' 年 ' + activePoint.month + ' 月'
    : windowLabel

  return (
    <div className="m2-screen min-h-dvh pb-[calc(96px+env(safe-area-inset-bottom))] text-[var(--m-text)]">
      <div className="relative mx-auto max-w-3xl pb-6">
        <div className="m-safe-top px-[18px] pb-2 pt-1">
          <LargeTitle
            title="数据看板"
            eyebrow="甜途 · 足迹档案"
            subtitle="旅行、城市、照片与花销的全景"
            back="/me"
          />
        </div>

        <div className="space-y-4 px-[18px]">
          <Stagger step={48}>
            {/* ── 概览 ─────────────────────────────────────────────── */}
            <section className={styles.hero} aria-labelledby="db-hero-title">
              <div className={styles.heroSun} aria-hidden="true" />
              <div className="p-[18px]">
                <div className="flex items-center justify-between gap-2">
                  <p className="m2-eyebrow">MY TRAVEL ARCHIVE</p>
                  <span className="m2-pill m2-pill-honey">
                    <Icon icon={NAV_ICON.place} size="sm" />
                    已点亮 {provinceCount} 省
                  </span>
                </div>

                <h2
                  id="db-hero-title"
                  className="mt-2 text-[24px] font-medium leading-[30px] tracking-[-0.01em] text-[var(--m-text)]"
                  style={{ fontFamily: 'var(--ui-art-serif)' }}
                >
                  把走过的路，晒成一张亮堂堂的图
                </h2>
                <p className="mt-1 text-[13px] leading-[19px] text-[var(--m-muted)]">
                  {isEmpty
                    ? '还没有出发记录，从下一次旅行开始累积。'
                    : travelCount +
                      ' 次出发 · ' +
                      cityCount +
                      ' 座城市 · ' +
                      (dayCount ?? '—') +
                      ' 天在路上'}
                </p>

                <div className="mt-4 grid grid-cols-3 gap-2">
                  <HeroStat value={travelCount} label="旅行次数" />
                  <HeroStat value={cityCount} label="城市" />
                  <HeroStat value={dayCount ?? '—'} label="天数" />
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div className={cn(styles.tile, 'flex items-center gap-2.5 px-3 py-2.5')}>
                    <IconBadge icon={NAV_ICON.photo} tone="sun" size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-[16px] font-semibold leading-tight tabular-nums text-[var(--m-text)]">
                        {photoCount.toLocaleString('zh-CN')}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-[14px] text-[var(--m-muted)]">照片</p>
                    </div>
                  </div>
                  <div className={cn(styles.tile, 'flex items-center gap-2.5 px-3 py-2.5')}>
                    <span className="flex h-8 w-8 flex-none items-center justify-center rounded-[10px] bg-[var(--m-tone-honey-bg)] text-[15px] font-semibold text-[var(--m-tone-honey-fg)]">
                      ¥
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[16px] font-semibold leading-tight tabular-nums text-[var(--m-text)]">
                        {spendLabel}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] leading-[14px] text-[var(--m-muted)]">
                        {spendCaption}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-3 border-t border-[var(--m-line)] pt-2">
                  <p className="text-[11px] leading-[16px] text-[var(--m-faint)]">
                    碎碎念 {momentCount} · 获赞 {likeCount.toLocaleString('zh-CN')}
                    {cities.total > 0 ? ' · ' + cities.total + ' 个旅行地点' : ''}
                  </p>
                </div>
              </div>
            </section>

            {/* ── 出发节奏 ─────────────────────────────────────────── */}
            <section className="m2-card p-4" aria-labelledby="db-trend-title">
              <div className="m2-section-head mb-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-8 w-8 flex-none items-center justify-center rounded-[10px] bg-[var(--m-tone-accent-bg)] text-[var(--m-tone-accent-fg)]">
                    <Icon icon={NAV_ICON.stats} size="sm" />
                  </span>
                  <h2 id="db-trend-title" className="m2-section-title truncate">
                    出发节奏
                  </h2>
                </div>
                <div className="m2-seg w-[168px]" role="group" aria-label="趋势指标">
                  <button
                    type="button"
                    className={cn('m2-seg-btn', mode === 'trips' && 'is-active')}
                    aria-pressed={mode === 'trips'}
                    onClick={() => setMode('trips')}
                  >
                    旅行
                  </button>
                  <button
                    type="button"
                    className={cn('m2-seg-btn', mode === 'spend' && 'is-active')}
                    aria-pressed={mode === 'spend'}
                    onClick={() => setMode('spend')}
                  >
                    花费
                  </button>
                </div>
              </div>

              {series.length === 0 ? (
                <p className="py-6 text-center text-[13px] leading-[19px] text-[var(--m-muted)]">
                  给旅行补上出发日期，就能看到按月节奏。
                </p>
              ) : (
                <>
                  <div className="flex items-end justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] leading-[14px] text-[var(--m-faint)]">{readoutLabel}</p>
                      <p className="mt-0.5 flex items-baseline gap-1">
                        {mode === 'trips' ? (
                          <>
                            <span className={styles.kpiValue}>
                              <CountUp value={Math.round(headlineValue)} />
                            </span>
                            <span className={styles.kpiUnit}>次</span>
                          </>
                        ) : (
                          <span className={styles.kpiValue}>{formatMoney(headlineValue)}</span>
                        )}
                      </p>
                    </div>
                    {delta ? (
                      <DeltaPill
                        label={
                          delta.tone === 'up' || delta.tone === 'down'
                            ? '较上期 ' + delta.label
                            : delta.label
                        }
                        tone={delta.tone}
                      />
                    ) : null}
                  </div>

                  <div
                    className={cn(styles.chart, 'mt-3', mounted && styles.isIn)}
                    role="group"
                    aria-label={mode === 'trips' ? '每月旅行次数' : '每月花费'}
                  >
                    {series.map((point, index) => {
                      const height = point.value > 0 ? Math.max(6, (point.value / barMax) * 100) : 0
                      const barStyle = {
                        '--bar-height': height + '%',
                        '--bar-delay': index * 22 + 'ms',
                        '--bar-color': mode === 'trips' ? 'var(--m-accent)' : 'var(--m-sun)',
                      } as CSSProperties
                      const showLabel =
                        index % 2 === 0 || index === activeIndex || index === series.length - 1
                      const ariaValue =
                        mode === 'trips'
                          ? point.year + '年' + point.month + '月，' + point.value + ' 次旅行'
                          : point.year + '年' + point.month + '月，花费 ' + formatMoney(point.value)
                      return (
                        <button
                          key={point.key}
                          type="button"
                          className={styles.col}
                          data-active={activeIndex === index}
                          aria-pressed={activeIndex === index}
                          aria-label={ariaValue}
                          onClick={() => setActiveIndex(activeIndex === index ? -1 : index)}
                        >
                          <span className={styles.colTrack}>
                            {height > 0 ? (
                              <span className={styles.bar} style={barStyle} />
                            ) : (
                              <span className={styles.barEmpty} />
                            )}
                          </span>
                          <span
                            className={cn(
                              styles.colLabel,
                              activeIndex === index && styles.colLabelActive,
                            )}
                          >
                            {showLabel ? point.label : '\u00A0'}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                  <p className="mt-2 text-[11px] leading-[16px] text-[var(--m-faint)]">
                    {trendCaption}
                  </p>
                </>
              )}
            </section>

            {/* ── 年度热力 ─────────────────────────────────────────── */}
            {heat.length > 0 ? (
              <section className="m2-card p-4" aria-labelledby="db-heat-title">
                <SectionHead
                  icon={NAV_ICON.timeline}
                  title="旅行热力"
                  aside={<span className="text-[11px] text-[var(--m-faint)]">按月份</span>}
                />
                <div className={styles.heat} role="img" aria-label="按月查看每年出发密度">
                  <span aria-hidden="true" />
                  {Array.from({ length: 12 }, (_, index) => (
                    <span key={'hm-' + index} className={styles.heatMonth} aria-hidden="true">
                      {index % 3 === 0 ? index + 1 : ''}
                    </span>
                  ))}
                  {heat.map((row) => (
                    <HeatRowCells key={'hy-' + row.year} row={row} />
                  ))}
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <p className="text-[11px] leading-[16px] text-[var(--m-faint)]">
                    {(heat.length > 1
                      ? heat[0].year + '–' + heat[heat.length - 1].year
                      : heat[0].year + ' 年') + ' · 每月出发次数'}
                  </p>
                  <div className="flex items-center gap-1">
                    <span className="text-[11px] text-[var(--m-faint)]">少</span>
                    {HEAT_LEVELS.map((level) => (
                      <span
                        key={'hl-' + level}
                        className={styles.heatLegendCell}
                        data-level={level}
                        aria-hidden="true"
                      />
                    ))}
                    <span className="text-[11px] text-[var(--m-faint)]">多</span>
                  </div>
                </div>
              </section>
            ) : null}

            {/* ── 城市分布 ─────────────────────────────────────────── */}
            <section className="m2-card p-4" aria-labelledby="db-city-title">
              <SectionHead
                icon={NAV_ICON.place}
                title="城市分布"
                aside={
                  <span className="text-[11px] text-[var(--m-faint)]">
                    {cityCount} 座 · {provinceCount} 省
                  </span>
                }
              />
              {cities.rows.length === 0 ? (
                <p className="py-4 text-center text-[13px] leading-[19px] text-[var(--m-muted)]">
                  还没有带地点的旅行，写下「福建 · 泉州」这样的地点就会出现在这里。
                </p>
              ) : (
                <>
                  <ul className={cn(mounted && styles.isIn, 'space-y-1.5')}>
                    {cities.rows.map((city, index) => {
                      const fillStyle = {
                        width: Math.max(8, city.percent) + '%',
                        '--share-fg': SHARE_FGS[index % SHARE_FGS.length],
                      } as CSSProperties
                      return (
                        <li key={city.name} className={styles.shareRow}>
                          <span className={styles.shareFill} style={fillStyle} aria-hidden="true" />
                          <div className="relative flex items-center justify-between gap-2 px-3 py-2">
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span className="text-[11px] tabular-nums text-[var(--m-faint)]">
                                {index + 1}
                              </span>
                              <span className="truncate text-[15px] font-medium text-[var(--m-text)]">
                                {city.name}
                              </span>
                            </span>
                            <span className="shrink-0 text-[11px] tabular-nums text-[var(--m-muted)]">
                              {city.count} 次 · {city.percent}%
                            </span>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                  {cities.rest > 0 ? (
                    <p className="mt-2 text-[11px] leading-[16px] text-[var(--m-faint)]">
                      另有 {cities.rest} 座城市没排进来
                    </p>
                  ) : null}
                </>
              )}
            </section>

            {/* ── 旅行类型 ─────────────────────────────────────────── */}
            {typeTotal > 0 ? (
              <section className="m2-card p-4" aria-labelledby="db-type-title">
                <SectionHead
                  icon={NAV_ICON.sparkle}
                  title="旅行类型"
                  aside={<span className="text-[11px] text-[var(--m-faint)]">占比</span>}
                />
                <div className="flex items-center gap-3">
                  <svg
                    viewBox="0 0 100 100"
                    width="112"
                    height="112"
                    role="img"
                    aria-label={'旅行类型分布，共 ' + typeTotal + ' 次'}
                    className={cn(styles.donutWrap, 'flex-none')}
                  >
                    <circle
                      cx="50"
                      cy="50"
                      r={donut.radius}
                      fill="none"
                      stroke="var(--m-surface-2)"
                      strokeWidth="12"
                    />
                    {donut.segments.map((segment) => (
                      <circle
                        key={segment.type}
                        cx="50"
                        cy="50"
                        r={donut.radius}
                        fill="none"
                        stroke={segment.color}
                        strokeWidth="12"
                        strokeDasharray={
                          segment.length + ' ' + (donut.circumference - segment.length)
                        }
                        strokeDashoffset={-segment.offset}
                        transform="rotate(-90 50 50)"
                      />
                    ))}
                    <text
                      x="50"
                      y="47"
                      textAnchor="middle"
                      fontSize="18"
                      fontWeight="600"
                      fill="var(--m-text)"
                      style={{ fontFamily: 'var(--ui-art-serif)' }}
                    >
                      {typeTotal}
                    </text>
                    <text x="50" y="62" textAnchor="middle" fontSize="11" fill="var(--m-faint)">
                      次
                    </text>
                  </svg>
                  <ul className="min-w-0 flex-1 space-y-1.5">
                    {donut.segments.map((segment) => (
                      <li key={segment.type} className="flex items-center gap-2">
                        <IconBadge
                          icon={travelTypeIconOf(segment.type)}
                          tone={travelTypeToneOf(segment.type)}
                          size="sm"
                        />
                        <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--m-text)]">
                          {travelTypeLabelOf(segment.type)}
                        </span>
                        <span className="shrink-0 text-[11px] tabular-nums text-[var(--m-muted)]">
                          {segment.count} 次 · {segment.percent}%
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
            ) : null}

            {/* ── 最近动态 ─────────────────────────────────────────── */}
            <section className="m2-card p-4" aria-labelledby="db-recent-title">
              <SectionHead
                icon={NAV_ICON.travel}
                title="最近动态"
                aside={
                  <Link href="/travel" className="m2-section-link">
                    全部
                    <Icon icon={ChevronRight} size="sm" />
                  </Link>
                }
              />
              {recent.length === 0 ? (
                <p className="py-4 text-center text-[13px] leading-[19px] text-[var(--m-muted)]">
                  还没有旅行记录。
                </p>
              ) : (
                <ul className="divide-y divide-[var(--m-line)]">
                  {recent.map((post) => {
                    const title = post.title || '未命名旅行'
                    const dateText = formatDayCn(post.date)
                    const href = post.slug ? '/travel/' + encodeURIComponent(post.slug) : '/travel'
                    return (
                      <li key={(post.id ?? fallbackKey(post)) + '-' + title}>
                        <Link href={href} className="m-pressable flex items-center gap-3 py-2.5">
                          <span className="relative flex h-11 w-11 flex-none items-center justify-center overflow-hidden rounded-[12px] bg-[var(--m-surface-2)] text-[var(--m-faint)]">
                            {post.cover ? (
                              <RemoteImage
                                src={post.cover}
                                alt=""
                                variant="thumbnail"
                                width={44}
                                height={44}
                                fill
                                className="object-cover"
                              />
                            ) : (
                              <Icon icon={NAV_ICON.place} size="md" />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[15px] font-medium text-[var(--m-text)]">
                              {title}
                            </span>
                            <span className="mt-0.5 block truncate text-[11px] leading-[14px] text-[var(--m-faint)]">
                              {[dateText, post.location].filter(Boolean).join(' · ') || '未填写日期'}
                            </span>
                          </span>
                          {post.confirmed === false ? (
                            <span className="m2-pill m2-pill-honey shrink-0">进行中</span>
                          ) : null}
                          <Icon icon={ChevronRight} size="sm" tone="faint" />
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>

            {isEmpty ? (
              <section className="m2-card px-2 py-2">
                <EmptyState
                  icon={NAV_ICON.map}
                  title="足迹还是一片空白"
                  description="记录一次旅行，看板会自动长出来。"
                  action={
                    <Button href="/travel" variant="primary" size="md">
                      去旅行记录
                    </Button>
                  }
                />
              </section>
            ) : null}
          </Stagger>

          <p className="px-1 pb-2 text-center text-[11px] leading-[16px] text-[var(--m-faint)]">
            数据与「我的」页同源 · 花费取已记账金额
            {latest ? ' · 最近一次记录 ' + formatDayCn(latest.date) : ''}
          </p>
        </div>
      </div>
    </div>
  )
}
