'use client'

import { useState } from 'react'
import { AlertCircle, Plane, Plus, RefreshCw } from '@/lib/mobile/icon-system'
import { Icon } from '@/components/mobile/Icon'
import { SpaceSection, SpaceSectionLink } from '../SpaceSection'
import { SpaceStagger, SpaceStaggerItem } from '../SpaceReveal'
import type { SpaceMemberPreview } from '../SpaceAvatarStack'
import { SpacePlanCard } from './SpacePlanCard'
import { SpacePlanSkeleton } from './SpacePlanSkeleton'
import { SpacePlanComposer } from './SpacePlanComposer'
import { spacePlansHref } from './plan-types'
// 计划卡的外壳（底色/圆角/描边/内距）在 M3 的详情页样式层里；
// 计划列表页（/space/plans）也复用同一个区块，所以从这里 import 一次，
// 两个入口都拿到同一份样式（Next 会去重）。
import '@/app/space/space-detail.css'
import { useSpacePlans } from './use-space-plans'

/**
 * 空间详情里的「旅行计划」区块（M3 重构：接入共享取数层 + 新卡片）。
 *
 * 契约：`<SpacePlanSection spaceId spaceSlug canEdit members? />`
 *   · spaceId / spaceSlug：空间主键与 slug（详情页链接要用 slug 走 query 路由）；
 *   · canEdit：OWNER/MEMBER 为 true（可发起计划）；VIEWER 为 false（只读）；
 *   · members：空间成员（卡片上的「一起规划」头像）。列表页没有成员数据时不传。
 *
 * 它是**自取数**的独立区块：不依赖 SpaceDetail 的任何 state，这样详情页可以
 * 直接插一行。M3 起取数走 `useSpacePlans`：与页面顶部 Bento 总览共享同一个
 * 模块级快照与同一次请求（Bento 也要显示计划数/天数/进度，不能各 fetch 一遍）。
 *
 * 视觉沿用 S2 重构后的区块骨架（SpaceSection / SpaceEmpty）：M3 补了眉标与
 * 「查看全部 →」，空态 CTA 改成「一起计划」（就地打开发起面板，不跳走）。
 */
export function SpacePlanSection({
  spaceId,
  spaceSlug,
  canEdit,
  members,
  limit,
  headless = false,
}: {
  spaceId: number
  spaceSlug: string
  canEdit: boolean
  members?: SpaceMemberPreview[]
  /** 只展示前 N 个（空间详情页用 3）；不传 = 全部（计划列表页用） */
  limit?: number
  /** 页面级标题已有（/space/plans 的 LargeTitle），区块不再重复标题 */
  headless?: boolean
}) {
  const { plans, loading, error, reload } = useSpacePlans(spaceId)
  const [composerOpen, setComposerOpen] = useState(false)
  const visible = limit != null ? plans.slice(0, limit) : plans

  const openComposer = () => setComposerOpen(true)

  return (
    <SpaceSection
      eyebrow="下一步去哪儿"
      title="旅行计划"
      headless={headless}
      meta={!loading && plans.length > 0 ? `${plans.length} 个` : undefined}
      action={
        <div className="flex flex-none items-center gap-3">
          {canEdit && !loading && plans.length > 0 ? (
            <button
              type="button"
              onClick={openComposer}
              className="m-pressable inline-flex items-center gap-0.5 text-[13px] font-medium text-[var(--ui-space-accent-strong)]"
            >
              <Icon icon={Plus} size="sm" />
              发起
            </button>
          ) : null}
          {!loading && plans.length > 0 ? <SpaceSectionLink href={spacePlansHref(spaceSlug)} /> : null}
        </div>
      }
    >
      {loading ? (
        <SpacePlanSkeleton rows={2} />
      ) : error ? (
        <div className="space-empty">
          <span className="flex-none text-[var(--ui-social-faint)]">
            <Icon icon={AlertCircle} size="sm" />
          </span>
          <p className="min-w-0 flex-1 text-[13px] leading-5 text-[var(--ui-social-muted)]">{error}</p>
          <button
            type="button"
            onClick={() => void reload()}
            className="m-pressable inline-flex flex-none items-center gap-1 text-[13px] font-medium text-[var(--ui-space-accent-strong)]"
          >
            <Icon icon={RefreshCw} size="sm" />
            重试
          </button>
        </div>
      ) : plans.length === 0 ? (
        <div className="space-empty">
          <span className="flex-none text-[var(--ui-social-faint)]">
            <Icon icon={Plane} size="sm" />
          </span>
          <p className="min-w-0 flex-1 text-[13px] leading-5 text-[var(--ui-social-muted)]">
            还没有一起计划的旅行
          </p>
          {canEdit ? (
            <button
              type="button"
              onClick={openComposer}
              className="m-pressable flex-none text-[13px] font-medium text-[var(--ui-space-accent-strong)]"
            >
              一起计划
            </button>
          ) : null}
        </div>
      ) : (
        <SpaceStagger className="space-y-2">
          {visible.map((plan) => (
            <SpaceStaggerItem key={plan.id}>
              <SpacePlanCard plan={plan} spaceSlug={spaceSlug} members={members} />
            </SpaceStaggerItem>
          ))}
          {limit != null && plans.length > limit ? (
            <SpaceStaggerItem>
              <SpaceSectionLink href={spacePlansHref(spaceSlug)}>还有 {plans.length - limit} 个计划</SpaceSectionLink>
            </SpaceStaggerItem>
          ) : null}
          {canEdit ? (
            <button
              type="button"
              onClick={openComposer}
              className="m-pressable flex w-full items-center justify-center gap-1.5 rounded-[12px] border border-dashed border-[var(--ui-social-line)] py-3 text-[13px] text-[var(--ui-social-muted)]"
            >
              <Icon icon={Plus} size="sm" />
              再发起一个计划
            </button>
          ) : null}
        </SpaceStagger>
      )}

      {canEdit && (
        <SpacePlanComposer
          open={composerOpen}
          onClose={() => setComposerOpen(false)}
          spaceId={spaceId}
          onSaved={() => void reload()}
        />
      )}
    </SpaceSection>
  )
}

export default SpacePlanSection
