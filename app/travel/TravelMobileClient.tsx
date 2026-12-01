'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { MapPin, Image as ImageIcon, WifiOff, Plus, Search } from 'lucide-react'
import { Button } from '@/components/mobile/Button'
import { openNewTravel } from '@/lib/mobile/new-travel'
import { findProvinceByLocation } from '@/lib/province-map'
import { findCityByName, type City } from '@/data/cities'
import MobileProvinceDrawer from '@/components/china-map/MobileProvinceDrawer'
import { PullToRefresh } from '@/components/mobile/PullToRefresh'
import { Skeleton, SkeletonCard } from '@/components/mobile/Skeleton'
import { EmptyState } from '@/components/mobile/EmptyState'
import { Icon } from '@/components/mobile/Icon'
import { SegmentedControl } from '@/components/mobile/SegmentedControl'
import TravelJourneyPoster, {
  TravelJourneyEmpty,
  TravelJourneyMoreEntry,
  TravelJourneyRestList,
} from '@/components/travel/TravelJourneyPoster'
// E2：地图懒挂载壳（首帧只出等高骨架，正文画完后的空闲/触达才下载 geo chunk）
import TravelMapLazy from '@/components/travel/TravelMapLazy'

/** 海报区只展示最近几段；其余收进「更多旅途」入口（取数不变，只限量展示） */
const POSTER_LIMIT = 3

interface PostMeta {
  slug: string
  title: string
  date: string
  /** 返程日 / 共几天（O1：/api/travels 新增，海报据此显示「地点 · 日期 · N 天」） */
  endDate?: string
  dayCount?: number | null
  description?: string
  cover?: string
  images?: string[]
  tags?: string[]
  location?: string
  confirmed?: boolean
  /**
   * 只在本地 SQLite 里、还没同步上云（合并逻辑见 lib/modules/offline/travel-read.ts）。
   * 此前这个字段被合并进来却没人渲染，用户看不出"刚建的那本还在队列里"。
   */
  localOnly?: boolean
}

export default function TravelMobileClient({
  posts,
  offline = false,
  onRefresh = async () => {},
}: {
  posts: PostMeta[]
  offline?: boolean
  onRefresh?: () => Promise<unknown> | void
}) {
  const router = useRouter()
  const [selectedProvinceId, setSelectedProvinceId] = useState<string | null>(null)
  const [selectedCity, setSelectedCity] = useState<City | null>(null)
  const [drawerExpanded, setDrawerExpanded] = useState(false)
  const [resetToken, setResetToken] = useState(0)
  /**
   * 旅程分类（对齐最新 Demo 的三段筛选）。
   * 归类口径沿用卡片上原本就在用的状态标：confirmed === false → 进行中，其余 → 已归档。
   */
  const [journeyFilter, setJourneyFilter] = useState<'all' | 'active' | 'done'>('all')
  /** 「更多旅途」是否展开（其余旅程收在入口里，默认收起） */
  const [expanded, setExpanded] = useState(false)

  const postsByProvince = useMemo(() => {
    const map = new Map<string, PostMeta[]>()
    for (const post of posts) {
      const province = post.location ? findProvinceByLocation(post.location) : null
      if (province) {
        if (!map.has(province.id)) map.set(province.id, [])
        map.get(province.id)!.push(post)
      }
    }
    return map
  }, [posts])

  const citiesWithPosts = useMemo(() => {
    const map = new Map<string, PostMeta[]>()
    for (const post of posts) {
      const city = post.location ? findCityByName(post.location) : null
      const province = post.location ? findProvinceByLocation(post.location) : null
      if (city) {
        const key = `${city.name}-${province?.id || ''}`
        if (!map.has(key)) map.set(key, [])
        map.get(key)!.push(post)
      }
    }
    return map
  }, [posts])

  const provincesVisited = useMemo(() => {
    const set = new Set<string>()
    for (const post of posts) {
      const province = post.location ? findProvinceByLocation(post.location) : null
      if (province) set.add(province.id)
    }
    return set.size
  }, [posts])

  const cityCount = useMemo(() => {
    const set = new Set<string>()
    for (const post of posts) {
      const city = post.location ? findCityByName(post.location) : null
      if (city) set.add(city.name)
    }
    return set.size
  }, [posts])

  const activeCount = useMemo(() => posts.filter((p) => p.confirmed === false).length, [posts])
  const doneCount = posts.length - activeCount

  /** 当前分类下的旅程；『全部』保持服务端返回顺序 */
  const visiblePosts = useMemo(() => {
    if (journeyFilter === 'all') return posts
    return posts.filter((p) => (journeyFilter === 'active' ? p.confirmed === false : p.confirmed !== false))
  }, [posts, journeyFilter])

  const handleRecord = () => openNewTravel(router)

  const handleProvinceSelect = (provinceId: string) => {
    setSelectedProvinceId(provinceId)
    setSelectedCity(null)
    setDrawerExpanded(false)
  }

  const handleCitySelect = (city: City) => {
    setSelectedCity(city)
  }

  return (
    <div className="relative m-mobile-page m-bottom-nav-safe bg-[var(--m-bg)] text-[var(--m-text)]">
      <PullToRefresh onRefresh={onRefresh}>
        <div className="relative z-10">
        {offline && (
          <div className="m-chip mx-4 mt-3 flex h-auto items-center gap-2 rounded-2xl bg-[var(--m-accent-soft)] px-4 py-3 text-xs text-[var(--m-accent-strong)]">
            <Icon icon={WifiOff} size="sm" className="shrink-0" />
            离线模式：显示本地缓存旅行记录，联网后自动同步
          </div>
        )}

        {/*
          顶部移动标题。
          ⚠️ 「＋ 新建旅行」按钮是**必须的**：此前新建入口只有底部 Dock 中央那个
          无文字加号（且列表页原有的右上角按钮在 96ed895 被删除），真机反馈
          「找不到新建旅行在哪个地方」。这里给出与"旅行记录"标题同屏的可见入口。
        */}
        <header className="m2-gutter m-safe-top flex items-start gap-3 pb-4">
          <div className="min-w-0 flex-1">
            <p className="m2-eyebrow">甜途 · 旅程手帖</p>
            <h1 className="m2-page-title">我的旅程</h1>
            <p className="m2-page-sub">
              <b className="font-semibold text-[var(--m-accent-strong)]">{posts.length}</b> 段旅程 ·{' '}
              <b className="font-semibold text-[var(--m-tone-sun-fg)]">{provincesVisited}</b> 省 ·{' '}
              <b className="font-semibold text-[var(--m-tone-mint-fg)]">{cityCount}</b> 城
            </p>
          </div>
          <Link
            href="/search"
            aria-label="搜索旅程"
            className="m-pressable flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--m-surface-solid)] text-[var(--m-muted)] ring-1 ring-[var(--m-line)]"
          >
            <Icon icon={Search} size="md" />
          </Link>
          <Button
            icon={Plus}
            size="sm"
            onClick={handleRecord}
            className="shrink-0"
            aria-label="新建旅程"
          >
            新建
          </Button>
        </header>

        {/* 移动地图：独立迷你卡片，不携带侧栏 */}
        <section className="px-4">
          <div className="m-enter m-card overflow-hidden">
            <div className="relative h-[310px] bg-[linear-gradient(165deg,#FFF8EF,#EAF2F4)]">
              <TravelMapLazy
                posts={posts}
                externalPanel
                onProvinceSelect={handleProvinceSelect}
                onCitySelect={handleCitySelect}
                resetToken={resetToken}
              />
            </div>
            <div className="flex items-center justify-between border-t border-[var(--m-line)] px-4 py-3">
              <div className="flex items-center gap-2">
                <Icon icon={ImageIcon} size="sm" tone="accent" />
                <span className="text-xs font-medium text-[var(--m-muted)]">足迹地图</span>
              </div>
              <span className="rounded-full bg-[var(--m-accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--m-accent-strong)]">
                {provincesVisited} / 34 省
              </span>
            </div>
          </div>
        </section>

        {/* 分类筛选：全部 / 进行中 / 已归档（与 Demo 的分段控件一致，地图保持原样不动） */}
        <section className="px-4 pt-6">
          <SegmentedControl
            value={journeyFilter}
            onChange={(v) => {
              setJourneyFilter(v)
              setExpanded(false)
            }}
            options={[
              { value: 'all', label: `全部 ${posts.length}` },
              { value: 'active', label: `进行中 ${activeCount}` },
              { value: 'done', label: `已归档 ${doneCount}` },
            ]}
          />
        </section>

        {/*
          最近旅途 · 电影沉浸海报（C · 2026-12-01）。
          旧版是 18 张「左图右文」横条卡一路排下去：标题被 96px 缩略图挤成一行，
          整页读起来像报表。现在只放最近 3 段，做成影院海报（首张 4:5 竖版 +
          其后 16:9 剧照，封面全幅、底部渐变、衬线大标题、视差/悬停 tilt），
          其余收进「更多旅途 →」入口，按需展开成紧凑行 —— 取数逻辑一行没动。
        */}
        <section className="px-4 pt-7 tjp-section" data-testid="travel-journey-section">
          <div className="tjp-section-head">
            <div className="min-w-0">
              <p className="tjp-section-kicker">Journeys</p>
              <h2 className="tjp-section-title">最近旅途</h2>
            </div>
            <span className="tjp-section-count">共 {visiblePosts.length} 段</span>
          </div>

          {posts.length === 0 ? (
            <TravelJourneyEmpty
              title="还没有旅行记录"
              description="把第一次出发写下来，它会成为这本旅程手帖的第一页。"
              actionLabel="记录第一次旅行"
              onAction={handleRecord}
              showCreateIcon
            />
          ) : visiblePosts.length === 0 ? (
            <TravelJourneyEmpty
              title={journeyFilter === 'active' ? '还没有进行中的旅程' : '还没有已归档的旅程'}
              description={
                journeyFilter === 'active'
                  ? '下一段旅程，从「新建」开始。'
                  : '完成一段旅程并归档后，它会出现在这里。'
              }
              actionLabel={journeyFilter === 'active' ? '开始一段新旅程' : '查看全部旅程'}
              onAction={() => (journeyFilter === 'active' ? handleRecord() : setJourneyFilter('all'))}
              showCreateIcon={journeyFilter === 'active'}
            />
          ) : (
            <>
              <div className="tjp-stack">
                {visiblePosts.slice(0, POSTER_LIMIT).map((post, i) => (
                  <TravelJourneyPoster
                    key={post.slug}
                    post={post}
                    index={i}
                    featured={i === 0}
                  />
                ))}
              </div>

              {visiblePosts.length > POSTER_LIMIT && (
                <TravelJourneyMoreEntry
                  expanded={expanded}
                  hiddenCount={visiblePosts.length - POSTER_LIMIT}
                  onToggle={() => setExpanded((v) => !v)}
                />
              )}

              {expanded && (
                <TravelJourneyRestList
                  posts={visiblePosts.slice(POSTER_LIMIT)}
                  className="tjp-rest--after"
                />
              )}
            </>
          )}
        </section>

        <footer className="px-5 pb-3 pt-10 text-center text-xs text-[var(--m-faint)]">
          甜途 · 用足迹丈量中国
        </footer>

        <MobileProvinceDrawer
          postsByProvince={postsByProvince}
          citiesWithPosts={citiesWithPosts}
          provinceId={selectedProvinceId}
          city={selectedCity}
          expanded={drawerExpanded}
          onToggleExpand={() => setDrawerExpanded((v) => !v)}
          onClose={() => {
            setSelectedProvinceId(null)
            setSelectedCity(null)
            setDrawerExpanded(false)
            setResetToken((t) => t + 1)
          }}
          onCityClick={handleCitySelect}
          onBack={() => setSelectedCity(null)}
        />
        </div>
      </PullToRefresh>
    </div>
  )
}

/** 旅行页移动端加载骨架 / 错误态（替代 AsyncState 整页转圈） */
export function TravelMobileLoading({ message }: { message?: string }) {
  if (message) {
    return (
      <div className="m-safe-top-48 flex min-h-dvh flex-col bg-[var(--m-bg)] text-[var(--m-text)]">
        <EmptyState
          icon={MapPin}
          title="旅行记录加载失败"
          description={message}
          action={<Button onClick={() => window.location.reload()}>重新加载</Button>}
        />
      </div>
    )
  }
  return (
    <div className="min-h-dvh bg-[var(--m-bg)] text-[var(--m-text)]">
      <div className="m-safe-top-40 space-y-5 px-5 pb-10">
        <div>
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="mt-3 h-9 w-44" />
          <SkeletonLines2 />
        </div>
        <div className="m-card overflow-hidden">
          {/* 地图容器本身是方角卡内嵌，骨架用 rounded-none 精确复刻（无需 !important） */}
          <Skeleton className="m-0 h-[310px] w-full rounded-none" />
        </div>
        <SkeletonCard />
        <SkeletonCard />
      </div>
    </div>
  )
}

function SkeletonLines2() {
  return (
    <div className="mt-2.5 flex flex-col gap-2" aria-hidden="true">
      <Skeleton className="h-3 w-40" />
      <Skeleton className="h-3 w-28" />
    </div>
  )
}