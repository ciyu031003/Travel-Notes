'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ShieldAlert } from '@/lib/mobile/icon-system'
import { Icon } from '@/components/mobile/Icon'
import { LargeTitle } from '@/components/mobile/LargeTitle'
import { Button } from '@/components/mobile/Button'
import { LoaderBlock } from '@/components/mobile/Loader'
import { apiUrl } from '@/lib/api-base'
import { spaceDetailHref } from '@/lib/routes'
import type { SpaceOverview } from '@/lib/modules/space/space-overview.types'
import { SpaceThemeScope } from '@/components/space/SpaceThemeScope'
import { SpacePlanSection } from '@/components/space/plans/SpacePlanSection'
import { SpacePlanDetail } from '@/components/space/plans/SpacePlanDetail'
import { SpacePlanSkeleton } from '@/components/space/plans/SpacePlanSkeleton'
import { parsePlanRoute, useLocationSearch } from '@/components/space/plans/use-plan-location'
// 空间模块视觉层：计划页不在 /space/[slug] 的 layout 下，需要自己引入才拿到
// .space-plan-progress / .plan-task-label 这些动效类（Next 会去重，不会重复注入）
import '../space.css'
// 计划详情（P2）：天切换 / 时间轴 / 块编辑器 / 底部转换卡 的样式层
import '../plan-collab.css'

type LoadState = 'loading' | 'ready' | 'denied' | 'notfound' | 'unauthenticated' | 'error'

/**
 * 空间旅行计划页（列表 + 详情共用一个**静态**入口）。
 *
 * 为什么是 query 参数而不是动态路由：移动端 Capacitor 壳是 `output: 'export'`
 * 静态站点，只为构建期可枚举的路径产出 HTML；`/space/plans/<id>` 这种数据驱动
 * 的路径在静态站里不存在。因此沿用 `/space/detail?slug=` 的既有做法：
 *   · 列表：`/space/plans?slug=<spaceSlug>`
 *   · 详情：`/space/plans?slug=<spaceSlug>&plan=<planId>`
 * Web 与 App 共用同一份实现，不会出现「网页有、App 没有」的漂移。
 *
 * ⚠️ 地址栏是**唯一真相**（2026-11 修复「二次进入进不去」）：
 * 列表与详情是同一条路由，App Router 在 query 变化时**不会重新挂载**页面组件。
 * 旧实现把 query 读进 useState 且只在 `useEffect(..., [])` 里读一次，于是
 * 「打开计划 → 返回 → 再点计划」时 URL 变了、state 不变：点进去没反应，
 * 返回也退不出来（只能刷新 / 等一段时间）。现在改为订阅地址栏（use-plan-location），
 * slug/planId 每帧从 URL 派生 —— 不存在「只初始化一次」的第二份状态。
 *
 * 权限仍由服务端裁决：这里只根据 myRole 决定「是否显示创建/编辑入口」，
 * 越权调用会被 API 403。
 */
export default function SpacePlansPage() {
  // null = 还没水合（服务端/静态 HTML 阶段）；之后是当前 location.search
  const search = useLocationSearch()
  const { slug, planId } = useMemo(() => parsePlanRoute(search), [search])
  const hydrated = search !== null

  const [state, setState] = useState<LoadState>('loading')
  const [data, setData] = useState<SpaceOverview | null>(null)
  const [message, setMessage] = useState('')

  const load = useCallback(async () => {
    if (!slug) {
      setState('notfound')
      return
    }
    setState('loading')
    try {
      const res = await fetch(apiUrl(`/api/spaces/by-slug/${encodeURIComponent(slug)}`), {
        credentials: 'include',
      })
      if (res.status === 401) {
        setState('unauthenticated')
        return
      }
      if (res.status === 403) {
        setState('denied')
        return
      }
      if (res.status === 404) {
        setState('notfound')
        return
      }
      if (!res.ok) {
        const json = await res.json().catch(() => ({}))
        setMessage(json.error || '获取空间失败')
        setState('error')
        return
      }
      setData((await res.json()) as SpaceOverview)
      setState('ready')
    } catch {
      setMessage('网络错误，请重试')
      setState('error')
    }
  }, [slug])

  // 只在拿到地址栏后、或 slug 变了时取空间数据；列表↔详情切换沿用同一份空间数据，
  // 不会因为换计划而整页闪一次骨架。
  useEffect(() => {
    if (!hydrated) return
    void load()
  }, [hydrated, load])

  // 进入/切换计划时回到页面顶部：同路由 query 变化不会触发浏览器的滚动复位，
  // 从列表中部点进去会停在半截位置（旧实现靠"整页重新挂载"偶然对）。
  useEffect(() => {
    if (planId == null) return
    if (typeof window === 'undefined') return
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [planId])

  if (!hydrated) {
    return (
      <div className="m-gutter pt-2">
        <LargeTitle title="旅行计划" eyebrow="甜途 · 旅行计划" back="/space" />
        <LoaderBlock label="正在打开…" />
      </div>
    )
  }

  if (!slug) {
    return (
      <MessageState
        title="缺少空间信息"
        description="请从空间详情页进入旅行计划。"
        action={<Button href="/space">回空间列表</Button>}
      />
    )
  }

  if (state === 'loading') {
    // 用与真实卡片同构的骨架，避免「转圈 → 整块内容」的高度跳变（详情页同款处理）
    return (
      <div className="m-gutter pb-24 pt-2">
        <LargeTitle title="旅行计划" eyebrow="甜途 · 旅行计划" back={spaceDetailHref(slug)} />
        <div className="mt-6">
          <SpacePlanSkeleton rows={3} />
        </div>
      </div>
    )
  }

  if (state === 'unauthenticated') {
    return (
      <MessageState
        title="需要登录"
        description="旅行计划只对空间成员开放。"
        action={
          <Button
            href={`/login?redirect=${encodeURIComponent(`/space/plans?slug=${slug}`)}`}
          >
            去登录
          </Button>
        }
      />
    )
  }

  if (state === 'denied') {
    return (
      <MessageState
        title="你还不是这个空间的成员"
        description="用邀请码加入空间后就能一起规划旅行。"
        action={<Button href="/space">回空间列表</Button>}
      />
    )
  }

  if (state === 'notfound') {
    return (
      <MessageState
        title="没有找到这个空间"
        description="链接可能已失效，或者空间已被解散。"
        action={<Button href="/space">回空间列表</Button>}
      />
    )
  }

  if (state === 'error' || !data) {
    return (
      <MessageState
        title="加载失败"
        description={message || '请稍后重试。'}
        action={<Button onClick={() => void load()}>重试</Button>}
      />
    )
  }

  const space = data.space
  const canEdit = space.myRole === 'OWNER' || space.myRole === 'MEMBER'

  return (
    <SpaceThemeScope type={space.spaceType}>
      {planId != null ? (
        // key=planId：换计划/重进必须整块重建（详情 state、协同 store、Y.Doc 连接都在里面），
        // 否则会复用上一个计划的 detail 与 WS 连接（旧实现在同路由 query 变化时正是这样）。
        <SpacePlanDetail
          key={planId}
          spaceId={space.id}
          spaceSlug={space.slug}
          planId={planId}
          canEdit={canEdit}
          members={data.members}
        />
      ) : (
        <div className="pb-24">
          {/* m-safe-top：本路由不在 /space/[slug] 的 .space-route 壳里，必须自己让开系统状态栏 */}
          <div className="m-gutter m-safe-top">
            <LargeTitle
              title="旅行计划"
              eyebrow="甜途 · 旅行计划"
              subtitle={`${space.name} · 一起规划下一次出发`}
              back={spaceDetailHref(space.slug)}
            />
          </div>
          <div className="m-gutter mt-4">
            {/* headless：本页已有 LargeTitle「旅行计划」，区块不再重复一遍标题（M3） */}
            <SpacePlanSection
              spaceId={space.id}
              spaceSlug={space.slug}
              canEdit={canEdit}
              members={space.members}
              headless
            />
          </div>
        </div>
      )}
    </SpaceThemeScope>
  )
}

function MessageState({
  title,
  description,
  action,
}: {
  title: string
  description: string
  action: React.ReactNode
}) {
  return (
    <div className="m-gutter m-safe-top pb-24">
      <LargeTitle title={title} back="/space" />
      <div className="mt-10 flex flex-col items-center text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-[var(--m-radius-card)] bg-[var(--ui-social-surface2)] text-[var(--ui-social-faint)]">
          <Icon icon={ShieldAlert} size="lg" />
        </span>
        <p className="mt-3 max-w-[280px] text-[13px] leading-5 text-[var(--ui-social-muted)]">{description}</p>
        <div className="mt-5">{action}</div>
      </div>
    </div>
  )
}
