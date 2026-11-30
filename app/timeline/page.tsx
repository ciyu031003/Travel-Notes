'use client'

import Link from 'next/link'
import { MapPin, Sparkles } from '@/lib/mobile/icon-system'
import { Icon } from '@/components/mobile/Icon'
import TimelineCover from '@/components/timeline/TimelineCover'
import AsyncState from '@/components/AsyncState'
import { formatDate } from '@/lib/utils'
import { useApi } from '@/lib/client/use-api'
import { apiUrl } from '@/lib/api-base'
import { travelDetailHref } from '@/lib/routes'
import { LargeTitle } from '@/components/mobile/LargeTitle'
import { PullToRefresh } from '@/components/mobile/PullToRefresh'
import { Skeleton, SkeletonCard } from '@/components/mobile/Skeleton'
import { Stagger } from '@/components/mobile/Stagger'
import WebTimeline from '@/components/web/timeline/WebTimeline'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'

interface TimelineEntry {
  id: number
  type: 'travel' | 'memory'
  title: string
  date: string
  description?: string
  location?: string | null
  slug?: string
  cover?: string | null
  travelTitle?: string
  mood?: string | null
}

interface TimelineYear {
  year: number
  entries: TimelineEntry[]
}

interface TimelineApiData {
  years: TimelineYear[]
}

export default function TimelinePage() {
  // 阶段 A · A2：统一取数层
  const { data, error, loading, reload } = useApi<TimelineApiData>(apiUrl('/api/timeline'))
  const years = data?.years ?? []

  /**
   * Web 端是**独立设计**（2026-11-30）：≥1024px 走「旅行的丝线」悬吊卡片时间线
   * （components/web/timeline/WebTimeline.tsx），移动端保持原有卡片列表。
   *
   * 断点未知的首帧（SSR / hydration 前）渲染中性骨架，既不赌桌面也不赌移动：
   * 赌错会出现「桌面先画一遍移动列表再被替换」的闪屏（use-desktop-viewport 的设计约定）。
   */
  const isDesktop = useDesktopViewport()

  if (isDesktop === null) {
    return (
      <div className="min-h-dvh" aria-busy="true">
        <div className="mx-auto max-w-3xl px-6 pt-24">
          <div className="h-10 w-56 rounded-lg bg-travel-sakura/40 motion-safe:animate-pulse dark:bg-white/10" />
          <div className="mt-6 h-4 w-72 rounded bg-travel-mist/50 motion-safe:animate-pulse dark:bg-white/5" />
        </div>
      </div>
    )
  }

  if (isDesktop) {
    return <WebTimeline years={years} loading={loading} error={error} />
  }

  if (error) {
    return <AsyncState variant="error" message={error} title="时间线加载失败" />
  }

  const allEntries = years.flatMap((y) => y.entries)
  const travelCount = allEntries.filter((e) => e.type === 'travel').length
  const memoryCount = allEntries.length - travelCount

  return (
    <div className="relative min-h-dvh overflow-x-hidden">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-[radial-gradient(60%_60%_at_50%_0%,rgba(231,111,145,0.14),transparent_72%)]" />

      <div className="relative container-custom py-10 md:py-14">
        <PullToRefresh onRefresh={reload}>
        <header className="mb-12 hidden text-center md:block">
          <h1 className="text-3xl font-bold tracking-tight text-travel-inkStrong dark:text-shell-text md:text-5xl">走过的时光</h1>
          <div className="mx-auto mt-4 flex items-center justify-center gap-3">
            <span className="h-px w-10 bg-travel-bloom/60" />
            <span className="text-sm text-travel-ink/80 dark:text-shell-muted">按年份回顾每一段旅行与回忆</span>
            <span className="h-px w-10 bg-travel-bloom/60" />
          </div>
          <p className="mt-3 text-xs tracking-[0.28em] text-travel-accent/80 dark:text-travel-bloom/80">
            {loading ? (
              <span className="inline-block h-3 w-28 rounded bg-travel-sakura/40 motion-safe:animate-pulse dark:bg-white/10" />
            ) : (
              <>{travelCount} 段旅程 · {memoryCount} 段回忆</>
            )}
          </p>
        </header>

        {/* 移动端：iOS 大标题 */}
        <div className="md:hidden">
          <LargeTitle
            title="走过的时光"
            eyebrow="甜途 · 时光"
            subtitle={loading ? '正在翻阅…' : `${travelCount} 段旅程 · ${memoryCount} 段回忆`}
            back="/me"
          />
        </div>

        {loading ? (
          <>
            <div className="hidden md:block">
              <TimelineSkeleton />
            </div>
            <div className="md:hidden">
              <TimelineMobileSkeleton />
            </div>
          </>
        ) : years.length === 0 ? (
          <>
          <div className="relative mx-auto hidden max-w-xl rounded-2xl border border-travel-line/70 bg-white/90 px-6 py-14 text-center shadow-[0_18px_40px_-28px_rgba(90,102,112,0.4)] dark:bg-shell-surface/90 md:block">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-travel-sakura/60 text-travel-accent">
              <Icon icon={Sparkles} size="lg" />
            </div>
            <p className="mt-4 text-base font-medium text-travel-inkStrong dark:text-shell-text">时间线还是空的</p>
            <p className="mt-1 text-sm text-travel-ink/80 dark:text-shell-muted">从第一段旅行开始，慢慢收藏路上的光</p>
          </div>
          <div className="m-card mx-0 p-6 md:hidden">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--m-accent-soft)] text-[var(--m-accent-strong)]">
              <Icon icon={Sparkles} size="lg" />
            </div>
            <p className="mt-4 text-center text-base font-semibold text-[var(--m-text)]">时间线还是空的</p>
            <p className="mt-1 text-center text-sm text-[var(--m-muted)]">从第一段旅行开始，慢慢收藏路上的光</p>
          </div>
          </>
        ) : (
          <div className="relative mx-auto max-w-3xl">
            {years.map(({ year, entries }) => (
              <section key={year} className="relative mb-12 pl-8 md:pl-12">
                <div className="absolute bottom-0 left-0 top-0 w-px bg-[var(--m-line-strong)]" />
                <h2 className="relative mb-6 flex items-center gap-3">
                  <span className="absolute -left-8 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full bg-[var(--m-accent)] shadow-[0_0_0_4px_var(--m-bg)] md:-left-12" />
                  <span className="text-2xl font-bold tracking-tight text-[var(--m-text)] md:text-3xl">{year}</span>
                  <span className="h-px flex-1 bg-[var(--m-line)]" />
                </h2>

                <Stagger className="space-y-5" delayBase={60} step={30}>
                  {entries.map((entry, entryIndex) => (
                    <div key={`${entry.type}-${entry.id}-${entry.date}-${entryIndex}`} className="group relative">
                      <span className="absolute -left-8 top-7 h-3 w-3 -translate-x-1/2 rounded-full bg-[var(--m-bg)] ring-2 ring-[var(--m-accent)]/40 md:-left-12" />
                      {entry.type === 'travel' && entry.slug ? (
                        <Link
                          href={travelDetailHref(entry.slug)}
                          className="m2-card block p-4 transition-all duration-300 hover:-translate-y-0.5 active:scale-[0.98] md:p-5"
                        >
                          <TimelineItem entry={entry} />
                        </Link>
                      ) : (
                        <div className="m2-card p-4 transition-all duration-300 hover:-translate-y-0.5 active:scale-[0.98] md:p-5">
                          <TimelineItem entry={entry} />
                        </div>
                      )}
                    </div>
                  ))}
                </Stagger>
              </section>
            ))}
          </div>
        )}
        </PullToRefresh>
      </div>
    </div>
  )
}

/** 移动端时间线骨架：年份块 + 卡片（m-* 设计系统占位） */
function TimelineMobileSkeleton() {
  return (
    <div className="mx-auto max-w-3xl" aria-hidden="true">
      {[0, 1].map((block) => (
        <div key={block} className="mb-10">
          <Skeleton className="h-8 w-24" />
          <div className="mt-5 space-y-4">
            {[0, 1, 2].map((card) => (
              <SkeletonCard key={card} />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function TimelineSkeleton() {
  // 分块骨架：与最终布局同构（年份块 + 条目卡），motion-safe 下才做脉冲动画
  return (
    <div className="relative mx-auto max-w-3xl" aria-hidden="true">
      {[0, 1].map((s) => (
        <section key={s} className="relative mb-12 pl-8 md:pl-12">
          <div className="absolute bottom-0 left-0 top-0 w-px bg-[var(--m-line)]" />
          <div className="relative mb-6 flex items-center gap-3">
            <span className="absolute -left-8 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full bg-[var(--m-line-strong)] ring-4 ring-[var(--m-bg)] md:-left-12" />
            <span className="h-8 w-20 rounded-lg bg-travel-sakura/50 motion-safe:animate-pulse dark:bg-white/10" />
            <span className="h-px flex-1 bg-[var(--m-line)]" />
          </div>
          <div className="space-y-5">
            {(s === 0 ? [0, 1, 2] : [0, 1]).map((i) => (
              <div key={i} className="rounded-2xl border border-travel-line/70 bg-white/90 p-5 dark:bg-shell-surface/90">
                <div className="flex items-center gap-2">
                  <span className="h-5 w-14 rounded-full bg-travel-sakura/40 motion-safe:animate-pulse dark:bg-white/10" />
                  <span className="h-3.5 w-20 rounded bg-travel-mist/60 motion-safe:animate-pulse dark:bg-white/5" />
                </div>
                <div className="mt-3 h-4 w-2/3 rounded bg-travel-sakura/40 motion-safe:animate-pulse dark:bg-white/10" />
                <div className="mt-2 h-3 w-full rounded bg-travel-mist/50 motion-safe:animate-pulse dark:bg-white/5" />
                <div className="mt-1.5 h-3 w-4/5 rounded bg-travel-mist/50 motion-safe:animate-pulse dark:bg-white/5" />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

function TimelineItem({ entry }: { entry: TimelineEntry }) {
  const isTravel = entry.type === 'travel'
  return (
    <div className="flex gap-4">
      {isTravel && entry.cover && (
        <div className="relative hidden h-20 w-24 shrink-0 overflow-hidden rounded-xl sm:block">
          <TimelineCover src={entry.cover} alt={entry.title} />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 mb-2">
          <span className={'m2-pill ' + (isTravel ? 'm2-pill-pink' : 'm2-pill-sky')}>
            {isTravel ? <Icon icon={MapPin} size="sm" /> : <Icon icon={Sparkles} size="sm" />}
            {isTravel ? '旅行' : '回忆'}
          </span>
          <span className="text-[11px] text-[var(--m-faint)]">{formatDate(entry.date)}</span>
          {!isTravel && entry.travelTitle && <span className="text-[11px] text-[var(--m-faint)]">· {entry.travelTitle}</span>}
        </div>
        <h3 className="text-[15px] font-semibold text-[var(--m-text)] transition-colors group-hover:text-[var(--m-accent-strong)]">{entry.title}</h3>
        {entry.description && <p className="mt-1 line-clamp-2 text-[13px] leading-5 text-[var(--m-muted)]">{entry.description}</p>}
        {(entry.location || entry.mood) && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {entry.location && (
              <span className="m2-pill bg-[var(--m-surface-2)] text-[var(--m-muted)]">
                <Icon icon={MapPin} size="sm" />
                {entry.location}
              </span>
            )}
            {entry.mood && <span className="m2-pill bg-[var(--m-surface-2)] text-[var(--m-muted)]">{entry.mood}</span>}
          </div>
        )}
      </div>
    </div>
  )
}
