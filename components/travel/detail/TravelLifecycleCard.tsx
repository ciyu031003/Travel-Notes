'use client'

import { useState } from 'react'
import { BottomSheet } from '@/components/mobile/BottomSheet'
import { Button } from '@/components/mobile/Button'
import { Icon } from '@/components/mobile/Icon'
import { Wallet } from 'lucide-react'
import { Check, Images, MapPin, Plane, Sparkles } from '@/lib/mobile/icon-system'
import { toast } from '@/lib/mobile/toast-store'
import { apiUrl } from '@/lib/api-base'
import { tripPhaseOf, toYmd, ymdDiff, ymdInTimeZone } from '@/lib/modules/trips/trip-phase'
import type { TravelInfoForDetail } from './types'

/**
 * 旅行记录的「生命周期卡」（V3 P0）：
 * 进行中 → 快捷记录 / 结束旅程；待收尾 → 完成度 + 归档；已归档 → 公开设置。
 * 只负责展示与调用既有接口，不重复实现照片/花销/回忆的业务。
 */
export default function TravelLifecycleCard({
  travel,
  itineraryCount,
  memoryCount,
  photoCount,
  expenseCount,
  onGoTab,
  onReload,
}: {
  travel: TravelInfoForDetail
  itineraryCount: number
  memoryCount: number
  photoCount: number
  expenseCount: number
  onGoTab: (tab: 'itinerary' | 'album' | 'expense') => void
  onReload: () => void
}) {
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [publishOpen, setPublishOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [publishTravel, setPublishTravel] = useState(travel.visibility === 'PUBLIC')
  const [publishPlan, setPublishPlan] = useState(travel.sourcePlanVisibility === 'PUBLIC')
  const [companionsConfirmed, setCompanionsConfirmed] = useState(false)
  const companions = Array.isArray(travel.companions) ? travel.companions : []

  const start = toYmd(travel.startDate)
  const end = toYmd(travel.endDate) || start
  if (!start || !end) return null

  const phase = tripPhaseOf(
    {
      startDate: travel.startDate,
      endDate: travel.endDate,
      travelStatus: travel.status,
      confirmedAt: travel.confirmedAt,
      timezone: 'Asia/Shanghai',
    },
    new Date(),
  )
  const today = ymdInTimeZone(new Date(), 'Asia/Shanghai')
  const dayIndex = Math.max(1, ymdDiff(start, today) + 1)

  const score =
    (itineraryCount > 0 ? 40 : 0) +
    (photoCount > 0 ? 25 : 0) +
    (memoryCount > 0 ? 20 : 0) +
    (expenseCount > 0 ? 15 : 0)

  const archive = async () => {
    setBusy(true)
    try {
      const res = await fetch(apiUrl('/api/travels/' + travel.id + '/confirm'), {
        method: 'POST',
        credentials: 'include',
      })
      if (!res.ok) throw new Error('归档失败')
      toast.success('已归档，接下来可以公开分享')
      setArchiveOpen(false)
      setPublishOpen(true)
      onReload()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '归档失败，请重试')
    } finally {
      setBusy(false)
    }
  }

  const publish = async () => {
    setBusy(true)
    try {
      if (travel.sourcePlanId && travel.sourcePlanSpaceId) {
        const planRes = await fetch(
          apiUrl('/api/spaces/' + travel.sourcePlanSpaceId + '/plans/' + travel.sourcePlanId),
          {
            method: 'PATCH',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ visibility: publishPlan ? 'PUBLIC' : 'SPACE' }),
          },
        )
        if (!planRes.ok) throw new Error('行程规划公开失败')
      }
      const res = await fetch(apiUrl('/api/travels/' + travel.id + '/publish'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visibility: publishTravel ? 'PUBLIC' : 'SPACE',
          ...(companions.length > 0 ? { companionsConfirmed } : {}),
        }),
      })
      const json = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(json.error || '发布失败')
      toast.success(publishTravel ? '已公开到旅行圈' : '已设为空间可见')
      setPublishOpen(false)
      onReload()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '发布失败，请重试')
    } finally {
      setBusy(false)
    }
  }

  if (phase === 'ONGOING') {
    return (
      <>
        <section className="rounded-[var(--m-radius-card)] border border-[var(--ui-space-accent)] bg-[var(--ui-space-accent-soft)] px-4 py-3">
          <div className="flex items-center gap-2">
            <Icon icon={Plane} size="sm" className="text-[var(--ui-space-accent-strong)]" />
            <p className="min-w-0 flex-1 text-[13px] font-semibold text-[var(--ui-space-accent-text)]">
              旅程进行中 · 第 {dayIndex} 天
            </p>
            <span className="text-[11px] text-[var(--ui-space-accent-text)]">随手记下这一刻</span>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" icon={Images} onClick={() => onGoTab('album')}>
              传照片
            </Button>
            <Button size="sm" variant="secondary" icon={Wallet} onClick={() => onGoTab('expense')}>
              记一笔
            </Button>
            <Button size="sm" variant="secondary" icon={MapPin} onClick={() => onGoTab('itinerary')}>
              今日行程
            </Button>
            <button
              type="button"
              onClick={() => setArchiveOpen(true)}
              className="ml-auto text-[12px] font-medium text-[var(--ui-space-accent-strong)]"
            >
              结束旅程
            </button>
          </div>
        </section>

        <BottomSheet open={archiveOpen} onClose={() => setArchiveOpen(false)} title="结束这趟旅程？">
          <div className="space-y-4 pb-4">
            <p className="text-[13px] leading-5 text-[var(--m-muted)]">
              归档后会进入旅行画册；现在还可以继续补照片、感受和花销，也可以在下一步选择是否公开。
            </p>
            <Button onClick={() => void archive()} loading={busy} className="w-full">
              完成并归档
            </Button>
          </div>
        </BottomSheet>
      </>
    )
  }

  if (phase === 'WRAP_UP' || (phase === 'COMPLETED' && !travel.confirmedAt)) {
    const missing: string[] = []
    if (photoCount === 0) missing.push('照片')
    if (memoryCount === 0) missing.push('感受')
    if (expenseCount === 0) missing.push('花销')
    if (itineraryCount === 0) missing.push('行程')
    return (
      <>
        <section className="rounded-[var(--m-radius-card)] border border-[var(--m-line)] bg-[var(--m-surface-solid)] px-4 py-3">
          <div className="flex items-center gap-2">
            <Icon icon={Sparkles} size="sm" className="text-[var(--ui-space-accent-strong)]" />
            <p className="min-w-0 flex-1 text-[13px] font-semibold text-[var(--m-text)]">旅程结束，来收个尾</p>
            <span className="text-[12px] font-semibold tabular-nums text-[var(--ui-space-accent-strong)]">{score}%</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--m-surface-2)]">
            <span className="block h-full rounded-full bg-[var(--ui-space-accent)]" style={{ width: score + '%' }} />
          </div>
          <p className="mt-2 text-[12px] leading-[17px] text-[var(--m-muted)]">
            {missing.length === 0 ? '内容已经很完整了，可以归档并公开。' : '还差：' + missing.join('、') + '。补齐后再归档。'}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {photoCount === 0 && (
              <Button size="sm" variant="secondary" icon={Images} onClick={() => onGoTab('album')}>补照片</Button>
            )}
            {memoryCount === 0 && (
              <Button size="sm" variant="secondary" icon={Sparkles} onClick={() => onGoTab('album')}>写感受</Button>
            )}
            {expenseCount === 0 && (
              <Button size="sm" variant="secondary" icon={Wallet} onClick={() => onGoTab('expense')}>记花销</Button>
            )}
            <Button size="sm" variant="secondary" icon={MapPin} onClick={() => onGoTab('itinerary')}>看行程</Button>
            <button
              type="button"
              onClick={() => setArchiveOpen(true)}
              className="ml-auto text-[12px] font-semibold text-[var(--ui-space-accent-strong)]"
            >
              完成并归档
            </button>
          </div>
        </section>

        <BottomSheet open={archiveOpen} onClose={() => setArchiveOpen(false)} title="完成并归档">
          <div className="space-y-4 pb-4">
            <p className="text-[13px] leading-5 text-[var(--m-muted)]">
              归档后这趟旅行会进入画册；接下来你可以选择是否公开行程规划和旅行记录。
            </p>
            <Button onClick={() => void archive()} loading={busy} className="w-full">确认归档</Button>
          </div>
        </BottomSheet>
      </>
    )
  }

  if (phase === 'COMPLETED') {
    return (
      <>
        <section className="flex items-center gap-2 rounded-[var(--m-radius-card)] border border-[var(--m-line)] bg-[var(--m-surface-solid)] px-4 py-2.5">
          <Icon icon={Check} size="sm" className="text-[var(--m-success)]" />
          <p className="min-w-0 flex-1 text-[12px] text-[var(--m-muted)]">
            已归档 · {travel.visibility === 'PUBLIC' ? '已公开到旅行圈' : '仅空间/自己可见'}
          </p>
          {travel.canEdit !== false && (
            <button
              type="button"
              onClick={() => setPublishOpen(true)}
              className="text-[12px] font-semibold text-[var(--ui-space-accent-strong)]"
            >
              公开设置
            </button>
          )}
        </section>
        <PublishSheet
          open={publishOpen}
          onClose={() => setPublishOpen(false)}
          travel={travel}
          busy={busy}
          publishTravel={publishTravel}
          setPublishTravel={setPublishTravel}
          publishPlan={publishPlan}
          setPublishPlan={setPublishPlan}
          companionsCount={companions.length}
          companionsConfirmed={companionsConfirmed}
          setCompanionsConfirmed={setCompanionsConfirmed}
          onSubmit={() => void publish()}
        />
      </>
    )
  }

  return null
}

function PublishSheet({
  open,
  onClose,
  travel,
  busy,
  publishTravel,
  setPublishTravel,
  publishPlan,
  setPublishPlan,
  companionsCount,
  companionsConfirmed,
  setCompanionsConfirmed,
  onSubmit,
}: {
  open: boolean
  onClose: () => void
  travel: TravelInfoForDetail
  busy: boolean
  publishTravel: boolean
  setPublishTravel: (value: boolean) => void
  publishPlan: boolean
  setPublishPlan: (value: boolean) => void
  companionsCount: number
  companionsConfirmed: boolean
  setCompanionsConfirmed: (value: boolean) => void
  onSubmit: () => void
}) {
  return (
    <BottomSheet open={open} onClose={onClose} title="公开这段旅程">
      <div className="space-y-4 pb-4">
        <p className="text-[12px] leading-[17px] text-[var(--m-muted)]">
          行程规划公开后，别人可以一键导入；旅行记录公开后会出现在旅行圈，照片按每条回忆的可见性展示。
        </p>
        <label className="flex items-start gap-3 rounded-[12px] bg-[var(--m-surface-2)] px-3 py-3">
          <input
            type="checkbox"
            checked={publishPlan}
            onChange={(event) => setPublishPlan(event.target.checked)}
            disabled={!travel.sourcePlanId}
            className="mt-0.5 h-4 w-4"
          />
          <span className="min-w-0">
            <span className="block text-[13px] font-semibold text-[var(--m-text)]">公开行程规划</span>
            <span className="block text-[11px] leading-4 text-[var(--m-muted)]">
              {travel.sourcePlanId ? '其他人可以复制这趟行程，一键导入为他们的计划' : '这条记录不是从计划生成的，没有可公开的行程规划'}
            </span>
          </span>
        </label>
        <label className="flex items-start gap-3 rounded-[12px] bg-[var(--m-surface-2)] px-3 py-3">
          <input
            type="checkbox"
            checked={publishTravel}
            onChange={(event) => setPublishTravel(event.target.checked)}
            className="mt-0.5 h-4 w-4"
          />
          <span className="min-w-0">
            <span className="block text-[13px] font-semibold text-[var(--m-text)]">公开旅行记录</span>
            <span className="block text-[11px] leading-4 text-[var(--m-muted)]">照片、感受会按各自可见性出现在旅行圈</span>
          </span>
        </label>
        {companionsCount > 0 && (
          <label className="flex items-start gap-3 rounded-[12px] bg-[var(--m-tone-sun-bg)] px-3 py-3">
            <input
              type="checkbox"
              checked={companionsConfirmed}
              onChange={(event) => setCompanionsConfirmed(event.target.checked)}
              className="mt-0.5 h-4 w-4"
            />
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-[var(--m-text)]">已征得同行者同意</span>
              <span className="block text-[11px] leading-4 text-[var(--m-muted)]">
                共有 {companionsCount} 位同行者。公开照片和行程前，请确认他们同意展示。
              </span>
            </span>
          </label>
        )}
        <Button
          onClick={onSubmit}
          loading={busy}
          disabled={publishTravel && companionsCount > 0 && !companionsConfirmed}
          className="w-full"
        >
          保存公开设置
        </Button>
      </div>
    </BottomSheet>
  )
}
