'use client'

import { useEffect, useState } from 'react'
import { ChevronDown, MapPin, Save, Sparkles } from '@/lib/mobile/icon-system'
import { Icon } from '@/components/mobile/Icon'
import { Button } from '@/components/mobile/Button'
import { BottomSheet } from '@/components/mobile/BottomSheet'
import { Field, FieldTextarea, FieldSelect } from '@/components/mobile/Field'
import PlacePickerSheet from '@/components/map/PlacePickerSheet'
import TripRouteMap from '@/components/map/TripRouteMap'
import CityHighlightsMap from '@/components/map/CityHighlightsMap'
import { resolvePlaceFromLocationText } from '@/lib/map/city-coords'
import type { PlaceRef } from '@/lib/map/types'
import { toast } from '@/lib/mobile/toast-store'
import { apiUrl } from '@/lib/api-base'
import { cn } from '@/lib/utils'
import { usePlanRecommend } from '@/lib/plan/use-plan-recommend'
import {
  buildImportSpots,
  isHotRecommendedPlan,
  groupImportByDay,
  importDateRange,
  previewDays,
  type RecommendedPlan,
} from '@/lib/modules/space/plan-recommend'
import { SpaceSheetGroup, SpaceSheetGroups } from '../SpaceSheetGroup'
import {
  PLAN_BUDGET_SPLIT_PARTS,
  PLAN_STATUSES,
  PLAN_VISIBILITIES,
  PLAN_TRANSPORT_MODE_LABEL,
  PLAN_TRANSPORT_MODES,
  budgetSplitTotal,
  errorMessageOf,
  planBudgetSplitOf,
  planDepartureCityOf,
  planStatusLabelOf,
  planTransportModeOf,
  type PlanBudgetSplit,
  type PlanStatus,
  type SpacePlan,
} from './plan-types'

/** ISO → <input type="date"> 需要的 YYYY-MM-DD（按 UTC 取，和创建时一致，避免时区偏移一天） */
function toDateInput(iso?: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toISOString().slice(0, 10)
}

function toNumberOrNull(value: string): number | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const n = Number(trimmed)
  return Number.isFinite(n) ? n : null
}

/**
 * 发起 / 编辑旅行计划表单（底部抽屉）。
 *
 * 只收「基本信息」：标题、目的地、起止日期、预算、备注（编辑时加状态）。
 * 共享清单不在这里编辑 —— 它在计划详情页按「待办/打包/想去的地方」分组勾选，
 * 那是多人协作的主场景，塞进弹窗会变成一屏表单。
 */
export function SpacePlanComposer({
  open,
  onClose,
  spaceId,
  plan,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  spaceId: number
  /** 传入 = 编辑；不传 = 新建 */
  plan?: SpacePlan | null
  onSaved?: (plan: SpacePlan) => void
}) {
  const editing = Boolean(plan)
  const [title, setTitle] = useState('')
  const [destination, setDestination] = useState('')
  /** 目的地地图选点（新建计划时按地图挑一座城） */
  const [destPickerOpen, setDestPickerOpen] = useState(false)
  /** 地图标记的城市/景点（新建计划时收集，保存后落成计划块） */
  const [spots, setSpots] = useState<PlaceRef[]>([])
  /** 一键导入的「逐日结构」：保存时按原计划第几天落块（比平均分配更贴近推荐行程） */
  const [importedGroups, setImportedGroups] = useState<ReturnType<typeof groupImportByDay> | null>(null)
  /** 展开查看某条推荐行程的逐日安排（key = source-sourceId） */
  const [previewKey, setPreviewKey] = useState<string | null>(null)
  /** 本次计划是从哪个公开计划导入的（创建成功后服务端给源计划 importedCount +1） */
  const [importedFromPlanId, setImportedFromPlanId] = useState<number | null>(null)
  /** 来源若是「旅行圈公开旅行」，记下 id + 标题（来源追溯 + 旅行作者计数） */
  const [importedFromTravelId, setImportedFromTravelId] = useState<number | null>(null)
  const [importedFromTitle, setImportedFromTitle] = useState<string | null>(null)
  /** 地图标记的「按天聚焦」（null = 全部） */
  const [focusDay, setFocusDay] = useState<number | null>(null)
  const [spotPickerOpen, setSpotPickerOpen] = useState(false)
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  /** 其他人的同地行程推荐（仅新建、填了目的地时请求） */
  const recommendDays = (() => {
    const s = startDate ? new Date(startDate) : null
    const e = endDate ? new Date(endDate) : null
    if (!s || !e || Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return null
    const diff = Math.round((e.getTime() - s.getTime()) / 86_400_000) + 1
    return diff > 0 && diff <= 60 ? diff : null
  })()
  const recommend = usePlanRecommend(destination, !editing && open, recommendDays)
  const [budget, setBudget] = useState('')
  // A · 补齐「没法填预算 / 没法计划旅程 / 没法填高铁还是火车票」：
  // 出发地 + 交通方式（计划级）+ 四个可选预算分项，和计划详情里的票务字段是同一套口径。
  const [departureCity, setDepartureCity] = useState('')
  const [transportMode, setTransportMode] = useState('')
  const [split, setSplit] = useState<Record<string, string>>({ transport: '', hotel: '', food: '', ticket: '' })
  const [note, setNote] = useState('')
  const [status, setStatus] = useState<PlanStatus>('PLANNING')
  /** 可见性：默认空间成员（与老计划行为一致）；公开后会进「其他人这样玩」推荐库 */
  const [visibility, setVisibility] = useState<'PRIVATE' | 'SPACE' | 'PUBLIC'>('SPACE')
  /** 出发提醒：默认开；关掉后不再生成/发送 T-2/T-1/出发提醒（站内+本地+邮件） */
  const [remindersEnabled, setRemindersEnabled] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  /**
   * 「预算与备注」默认收起（新建时）：发起计划的必填信息只有标题，
   * 一上来摊开 6 个字段会让抽屉看起来像一张长表单。编辑已有计划时，
   * 只要填过预算或备注就自动展开，不藏用户已经写过的东西。
   */
  const [advanced, setAdvanced] = useState(false)

  // 每次打开都重置为当前 plan（避免上一次的草稿串到另一个计划里）
  useEffect(() => {
    if (!open) return
    setTitle(plan?.title || '')
    setDestination(plan?.destination || '')
    setStartDate(toDateInput(plan?.startDate))
    setEndDate(toDateInput(plan?.endDate))
    setBudget(plan?.budget != null ? String(plan.budget) : '')
    setNote(plan?.note || '')
    setStatus(plan?.status || 'PLANNING')
    setVisibility((plan?.visibility || 'SPACE') as 'PRIVATE' | 'SPACE' | 'PUBLIC')
    setRemindersEnabled(plan?.remindersEnabled !== false)
    const meta = (plan?.planMeta ?? null) as Record<string, unknown> | null
    setDepartureCity(planDepartureCityOf(meta))
    setTransportMode(planTransportModeOf(meta?.transportMode) ?? '')
    const existingSplit = planBudgetSplitOf(meta)
    setSplit({
      transport: existingSplit.transport != null ? String(existingSplit.transport) : '',
      hotel: existingSplit.hotel != null ? String(existingSplit.hotel) : '',
      food: existingSplit.food != null ? String(existingSplit.food) : '',
      ticket: existingSplit.ticket != null ? String(existingSplit.ticket) : '',
    })
    const hasSplit = Object.values(existingSplit).some((value) => value != null)
    setAdvanced(
      Boolean(plan?.budget != null || (plan?.note && plan.note.length > 0) || planDepartureCityOf(meta) || meta?.transportMode || hasSplit),
    )
    setError('')
  }, [open, plan])

  /** 一键导入推荐行程：填目的地/天数 + 把点位加进「地图标记」，之后用户随意改 */
  const importRecommended = (plan: RecommendedPlan) => {
    /**
     * 目的地城市中心：导入时用它拦截「离城市 500km 以上」的异常坐标（0,0 / 脏数据）。
     * 以前只是在地图上隐藏，列表里仍留着重导出的脏点位；现在源头就不加进来。
     */
    const destinationText = destination.trim() || plan.location || ''
    const anchorPlace = destinationText ? resolvePlaceFromLocationText(destinationText) : null
    const anchor = anchorPlace ? { lat: anchorPlace.lat, lng: anchorPlace.lng } : null
    const rawSpots = buildImportSpots(plan)
    const importedSpots = anchor ? buildImportSpots(plan, { anchor }) : rawSpots
    const blockedFar = rawSpots.length - importedSpots.length
    /** 真正加入地图的点（已存在同坐标的跳过）——toast 必须报实际数量，不能报「推荐里有几个」 */
    const toAdd = importedSpots.filter(
      (spot) => !spots.some((item) => item.lat === spot.lat && item.lng === spot.lng),
    )
    if (toAdd.length > 0) {
      setSpots((prev) => [
        ...prev,
        ...toAdd.map((spot) => ({
          name: spot.name,
          lat: spot.lat,
          lng: spot.lng,
          coordSys: 'gcj02' as const,
          source: 'amap' as const,
        })),
      ])
    }
    const groups = groupImportByDay(plan, anchor ? { anchor } : {})
    setImportedFromPlanId(plan.source === 'plan' ? plan.sourceId : null)
    setImportedFromTravelId(plan.source === 'travel' ? plan.sourceId : null)
    setImportedFromTitle(plan.title)
    setFocusDay(null)
    setImportedGroups(groups.length > 0 ? groups : null)
    if (!destination.trim() && plan.location) setDestination(plan.location)
    if (!startDate || !endDate) {
      const range = importDateRange(plan.days)
      if (!startDate) setStartDate(range.startDate)
      if (!endDate) setEndDate(range.endDate)
    }
    if (!title.trim()) setTitle((plan.location || plan.title) + ' ' + plan.days + ' 天')
    const skipped = Math.max(0, plan.itemCount - rawSpots.length)
    const notes: string[] = []
    if (blockedFar > 0) notes.push(blockedFar + ' 个点位置异常已忽略')
    if (skipped > 0) notes.push(skipped + ' 项只有文字、缺坐标')
    toast.success(
      '已导入「' + plan.title + '」的 ' + toAdd.length + ' 处地点' +
        (notes.length > 0 ? '（' + notes.join('；') + '）' : '') +
        '，可继续修改',
    )
  }

  /** 导入行程的逐日分组 → 每个点属于第几天（key = 坐标）；用于地图「按天聚焦」 */
  const spotDayMap = (() => {
    const map = new Map<string, number>()
    for (const group of importedGroups ?? []) {
      for (const item of group.items) {
        map.set(item.lat.toFixed(4) + ',' + item.lng.toFixed(4), group.dayIndex)
      }
    }
    return map
  })()
  const importDays = (importedGroups ?? []).map((group) => group.dayIndex).sort((a, b) => a - b)
  /** 地图上显示的点：按天聚焦时只显示那天的导入点；「全部」时显示所有标记 */
  const visibleSpots =
    focusDay == null
      ? spots
      : spots.filter((spot) => spotDayMap.get(spot.lat.toFixed(4) + ',' + spot.lng.toFixed(4)) === focusDay)

  const submit = async () => {
    const trimmedTitle = title.trim()
    if (!trimmedTitle) {
      setError('给这次旅行起个名字吧')
      return
    }
    if (startDate && endDate && endDate < startDate) {
      setError('结束日期不能早于开始日期')
      return
    }
    setSaving(true)
    setError('')
    const splitValue: PlanBudgetSplit = {
      transport: toNumberOrNull(split.transport),
      hotel: toNumberOrNull(split.hotel),
      food: toNumberOrNull(split.food),
      ticket: toNumberOrNull(split.ticket),
    }
    const hasSplit = Object.values(splitValue).some((value) => value != null)
    const baseMeta = (plan?.planMeta && typeof plan.planMeta === 'object' ? plan.planMeta : {}) as Record<string, unknown>
    const mergedMeta: Record<string, unknown> = {
      ...baseMeta,
      departureCity: departureCity.trim() || null,
      transportMode: planTransportModeOf(transportMode),
      // 编辑时允许清空分项（写 null，避免「明明删了却还在」）；新建时没填就不写
      ...(editing ? { budgetSplit: hasSplit ? splitValue : null } : hasSplit ? { budgetSplit: splitValue } : {}),
    }
    const payload = {
      title: trimmedTitle,
      destination: destination.trim() || null,
      startDate: startDate || null,
      endDate: endDate || null,
      budget: toNumberOrNull(budget),
      note: note.trim() || null,
      // 计划级引擎输入：新建时直接参与骨架生成（交通方式决定第一天的交通块文案/时长）
      departureCity: departureCity.trim() || null,
      transportMode: planTransportModeOf(transportMode) ?? undefined,
      // 可见性：新建与编辑都写（公开后计划会进入同城推荐库）
      visibility,
      remindersEnabled,
      // 来自公开计划的一键导入：服务端据此给源计划 importedCount +1（作者正反馈）
      ...(importedFromPlanId != null ? { importedFromPlanId } : {}),
      ...(importedFromTravelId != null ? { importedFromTravelId } : {}),
      ...(importedFromTitle ? { importedFromTitle } : {}),
      ...(editing ? { status, planMeta: mergedMeta } : {}),
    }
    try {
      const res = await fetch(
        apiUrl(editing ? `/api/spaces/${spaceId}/plans/${plan!.id}` : `/api/spaces/${spaceId}/plans`),
        {
          method: editing ? 'PATCH' : 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      )
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || '保存失败')
      let saved = (json.plan || null) as SpacePlan | null
      // 新建时 planMeta 不是 POST 的入参（schema 只在 PATCH 上）；填了分项预算就补一次 PATCH，
      // 把「交通/住宿/餐饮/门票」和引擎生成的 planMeta 合并保存（不覆盖 engineVersion 等字段）。
      if (!editing && saved && hasSplit) {
        const patchRes = await fetch(apiUrl(`/api/spaces/${spaceId}/plans/${saved.id}`), {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            planMeta: {
              ...((saved.planMeta ?? {}) as Record<string, unknown>),
              ...mergedMeta,
              budgetSplit: splitValue,
            },
          }),
        })
        const patchJson = await patchRes.json().catch(() => ({}))
        if (patchRes.ok && patchJson.plan) saved = patchJson.plan as SpacePlan
      }
      // 新建时把「地图标记 / 导入行程」落成计划块：
      //  · 有一键导入的逐日结构 → 按原来的第几天落块（更贴近推荐行程）；
      //  · 否则按「地图标记」轮转分配（老行为）。
      if (!editing && saved && (spots.length > 0 || (importedGroups && importedGroups.length > 0))) {
        try {
          const detailRes = await fetch(apiUrl('/api/spaces/' + spaceId + '/plans/' + saved.id), { credentials: 'include' })
          const detail = (await detailRes.json().catch(() => null)) as { days?: Array<{ id: number }> } | null
          const days = Array.isArray(detail?.days) ? detail.days : []
          if (days.length > 0) {
            /** 用户可能在界面上删掉了某些标记：只保留还在 spots 里的坐标 */
            const keptKeys = new Set(spots.map((spot) => spot.lat.toFixed(4) + ',' + spot.lng.toFixed(4)))
            const groups = (importedGroups ?? []).filter((group) =>
              group.items.some((item) => keptKeys.has(item.lat.toFixed(4) + ',' + item.lng.toFixed(4))),
            )
            /** 目标天的日期（引擎按日期生成天；缺日期时只落地点不落时间） */
            const dayDateOf = (index: number): string | null => {
              const raw = (days[index] as { date?: string | null } | undefined)?.date
              if (!raw) return null
              return String(raw).slice(0, 10)
            }
            /** 把源计划的时间（HH:mm）落到目标天的同一天：墙上时间语义，用 UTC 构造与后端一致 */
            const atTargetDay = (dayIndex: number, iso?: string): string | undefined => {
              if (!iso) return undefined
              const source = new Date(iso)
              if (Number.isNaN(source.getTime())) return undefined
              const dayDate = dayDateOf(Math.min(dayIndex, days.length - 1))
              if (!dayDate) return undefined
              const [y, m, d] = dayDate.split('-').map(Number)
              if (!y || !m || !d) return undefined
              return new Date(Date.UTC(y, m - 1, d, source.getUTCHours(), source.getUTCMinutes())).toISOString()
            }
            const planned: Array<{
              dayId: number
              kind: string
              title: string
              place: string
              lat: number
              lng: number
              startAt?: string
              endAt?: string
            }> = []
            if (groups.length > 0) {
              for (const group of groups) {
                const day = days[Math.min(group.dayIndex, days.length - 1)]
                for (const item of group.items) {
                  if (!keptKeys.has(item.lat.toFixed(4) + ',' + item.lng.toFixed(4))) continue
                  planned.push({
                    dayId: day.id,
                    kind: item.kind,
                    title: item.name,
                    place: item.name,
                    lat: item.lat,
                    lng: item.lng,
                    startAt: atTargetDay(group.dayIndex, item.startAt),
                    endAt: atTargetDay(group.dayIndex, item.endAt),
                  })
                }
              }
            } else {
              spots.forEach((spot, index) => {
                planned.push({
                  dayId: days[index % days.length].id,
                  kind: 'SPOT',
                  title: spot.name,
                  place: spot.name,
                  lat: spot.lat,
                  lng: spot.lng,
                })
              })
            }
            let created = 0
            for (const item of planned) {
              const itemRes = await fetch(apiUrl('/api/spaces/' + spaceId + '/plans/' + saved.id + '/items'), {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(item),
              })
              if (itemRes.ok) created += 1
            }
            if (created > 0) {
              toast.success(
                groups.length > 0
                  ? '已按原计划放进 ' + created + ' 个地点（逐日结构已保留）'
                  : '已把 ' + created + ' 处地图标记放进计划',
              )
            }
          }
        } catch {
          // 落块失败不影响计划本身保存
        }
      }
      if (saved) onSaved?.(saved)
      toast.success(editing ? '计划已更新' : '计划已发起，叫上伙伴一起填清单吧')
      onClose()
    } catch (e) {
      setError(errorMessageOf(e, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  // 分项合计提示：让用户自己看到「分项加起来和总预算对不对」
  const splitDraft: PlanBudgetSplit = {
    transport: toNumberOrNull(split.transport),
    hotel: toNumberOrNull(split.hotel),
    food: toNumberOrNull(split.food),
    ticket: toNumberOrNull(split.ticket),
  }
  const splitSum = budgetSplitTotal(splitDraft)
  const budgetTotal = toNumberOrNull(budget)
  const splitHint =
    splitSum == null
      ? '只填总额也可以；分项用来区分交通 / 住宿 / 餐饮 / 门票，会一起存进计划'
      : budgetTotal == null
        ? `分项合计 ¥${splitSum}`
        : splitSum === budgetTotal
          ? `分项合计 ¥${splitSum}，与总预算一致`
          : `分项合计 ¥${splitSum}，总预算 ¥${budgetTotal}`

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={editing ? '编辑计划信息' : '发起旅行计划'}
    >
      <div className="pb-2">
        {/* 提示条：先说"这一步只要 3 个字段"，用户可以放心地不填其余项 */}
        <div className="flex items-start gap-2.5 rounded-[var(--m-radius-control)] bg-[var(--ui-space-accent-soft)] px-3.5 py-2.5">
          <span className="mt-0.5 flex-none text-[var(--ui-space-accent-strong)]">
            <Icon icon={Sparkles} size="sm" />
          </span>
          <p className="text-[13px] leading-5 text-[var(--ui-space-accent-text)]">
            {editing
              ? '改完点保存；共享清单在计划详情里勾选。'
              : '先定下大概的时间与预算，清单可以等大家一起补。'}
          </p>
        </div>

        {/* 字段分组：去哪 → 什么时候 → 预算与备注（可选）。
            抽屉打开时三组按 60ms 依次淡入上浮（SpaceSheetGroup），
            键盘避让由 BottomSheet 基座统一处理（useKeyboardInset），这里不重复接。 */}
        <SpaceSheetGroups className="mt-4">
          <SpaceSheetGroup title="这次去哪">
            <Field
              label="计划标题"
              name="plan-title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：去大理看洱海"
              maxLength={200}
            />
            <Field
              label="目的地"
              name="plan-destination"
              leadingIcon={MapPin}
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder="例如：云南 · 大理"
              maxLength={200}
            />
            {/* 地图标记：选城市/景点 → 地图上带编号标记 → 保存计划时落成块 */}
          <div className="mt-2 rounded-[14px] border border-[var(--m-line)] bg-[var(--m-surface-2)] p-2.5">
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-semibold text-[var(--m-text)]">地图标记</span>
              <span className="text-[11px] text-[var(--m-muted)]">
                {spots.length > 0 ? '已标记 ' + spots.length + ' 处' : '把想去的城市/景点标在地图上'}
              </span>
              <button
                type="button"
                onClick={() => setSpotPickerOpen(true)}
                className="ml-auto inline-flex h-8 items-center gap-1 rounded-full bg-[var(--m-surface-solid)] px-3 text-[13px] font-semibold text-[var(--m-accent-strong)]"
              >
                <Icon icon={MapPin} size="sm" />
                {spots.length > 0 ? '继续添加' : '开始标记'}
              </button>
            </div>
            {spots.length > 0 && (
              <>
                {importDays.length > 1 && (
                  <div className="mt-2 flex flex-wrap gap-1.5" role="tablist" aria-label="按天查看地图">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={focusDay == null}
                      onClick={() => setFocusDay(null)}
                      className={cn(
                        'inline-flex h-7 items-center rounded-full px-2.5 text-[13px] font-medium',
                        focusDay == null
                          ? 'bg-[var(--m-accent-strong)] text-[var(--m-on-accent)]'
                          : 'border border-[var(--m-line)] text-[var(--m-text)]',
                      )}
                    >
                      全部
                    </button>
                    {importDays.map((dayIndex) => (
                      <button
                        key={dayIndex}
                        type="button"
                        role="tab"
                        aria-selected={focusDay === dayIndex}
                        data-testid={'plan-map-day-' + (dayIndex + 1)}
                        onClick={() => setFocusDay(dayIndex)}
                        className={cn(
                          'inline-flex h-7 items-center rounded-full px-2.5 text-[13px] font-medium',
                          focusDay === dayIndex
                            ? 'bg-[var(--m-accent-strong)] text-[var(--m-on-accent)]'
                            : 'border border-[var(--m-line)] text-[var(--m-text)]',
                        )}
                      >
                        第 {dayIndex + 1} 天
                      </button>
                    ))}
                  </div>
                )}
                <div className="mt-2">
                  <TripRouteMap
                    places={visibleSpots}
                    heightClass="h-[150px]"
                    ariaLabel={focusDay == null ? '计划标记地图' : '计划标记地图：第 ' + (focusDay + 1) + ' 天'}
                  />
                </div>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {spots.map((spot, index) => (
                    <li key={spot.name + spot.lat + spot.lng} className="inline-flex items-center gap-1 rounded-full border border-[var(--m-line)] bg-[var(--m-surface-solid)] pl-2 pr-1 text-[13px] text-[var(--m-text)]">
                      <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[var(--m-accent-strong)] text-[11px] font-bold text-[var(--m-on-accent)]">
                        {index + 1}
                      </span>
                      <span className="max-w-[128px] truncate">{spot.name}</span>
                      <button
                        type="button"
                        aria-label={'移除 ' + spot.name}
                        onClick={() => setSpots((prev) => prev.filter((_, i) => i !== index))}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--m-muted)]"
                      >
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="mt-1.5 text-[11px] leading-[16px] text-[var(--m-faint)]">
                  保存后这些标记会变成计划里的景点块，按天自动分配；之后在计划详情里可继续补时间和花销。
                </p>
              </>
            )}
            <PlacePickerSheet
              open={spotPickerOpen}
              onClose={() => setSpotPickerOpen(false)}
              onSelect={(place) =>
                setSpots((prev) =>
                  prev.some((item) => item.lat === place.lat && item.lng === place.lng) ? prev : [...prev, place],
                )
              }
              title="地图标记"
            />
          </div>

          <div className="mt-1 flex justify-end">
              <button
                type="button"
                onClick={() => setDestPickerOpen(true)}
                className="inline-flex h-8 items-center gap-1 rounded-full px-2 text-[13px] font-semibold text-[var(--m-accent-strong)]"
              >
                <Icon icon={MapPin} size="sm" />
                地图选目的地
                <span aria-hidden="true">›</span>
              </button>
            </div>
            {(() => {
              const previewPlace = destination.trim() ? resolvePlaceFromLocationText(destination) : null
              if (!previewPlace) return null
              return (
                <div className="mt-2">
                  <CityHighlightsMap
                    city={previewPlace.city || previewPlace.name}
                    fallbackPlace={previewPlace}
                    heightClass="h-[140px]"
                    ariaLabel={'计划目的地：' + previewPlace.name}
                    onSelectPlace={(place) => setDestination(place.name)}
                  />
                </div>
              )
            })()}

            {/* 其他人的同地行程（旅行圈公开内容）→ 一键导入再改 */}
            {!editing && recommend.items.length > 0 && (
              <section
                className="mt-3 rounded-[14px] border border-[var(--m-line)] bg-[var(--m-surface-2)] p-2.5"
                data-testid="plan-recommend"
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="text-[13px] font-semibold text-[var(--m-text)]">其他人这样玩</span>
                  <span className="text-[11px] text-[var(--m-muted)]">旅行圈公开行程 · 可一键导入</span>
                </div>
                <ul className="mt-2 space-y-1.5">
                  {recommend.items.map((plan) => (
                    <li key={plan.source + '-' + plan.sourceId} className="rounded-[12px] bg-[var(--m-surface-solid)] px-2.5 py-2">
                      <div className="flex items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--m-text)]">
                            <span className="truncate">{plan.title}</span>
                            {isHotRecommendedPlan(plan) && (
                              <span className="flex-none rounded-full bg-[var(--ui-space-accent-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--ui-space-accent-strong)]">
                                热门
                              </span>
                            )}
                          </p>
                          <p className="line-clamp-2 text-[11px] leading-[16px] text-[var(--m-muted)]">
                            {(plan.source === 'plan' ? '公开计划' : '旅行圈行程') + (plan.authorName ? ' · ' + plan.authorName : '')}
                            {' · ' + plan.days + ' 天 · ' + plan.itemCount + ' 处地点'}
                            {plan.budget && plan.budget > 0 ? ' · 约 ¥' + Math.round(plan.budget).toLocaleString('zh-CN') : ''}
                            {(plan.importedCount ?? 0) > 0 ? ' · 被 ' + plan.importedCount + ' 人导入' : ''}
                          </p>
                        </div>
                        <span className="flex flex-none items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewKey((prev) => (prev === plan.source + '-' + plan.sourceId ? null : plan.source + '-' + plan.sourceId))}
                            aria-expanded={previewKey === plan.source + '-' + plan.sourceId}
                            className="inline-flex h-8 items-center rounded-full border border-[var(--m-line)] px-2.5 text-[13px] font-medium text-[var(--m-text)] active:scale-95"
                          >
                            {previewKey === plan.source + '-' + plan.sourceId ? '收起' : '看安排'}
                          </button>
                          <button
                            type="button"
                            onClick={() => importRecommended(plan)}
                            data-testid={'plan-recommend-import-' + plan.sourceId}
                            className="inline-flex h-8 items-center rounded-full bg-[var(--m-accent-strong)] px-3 text-[13px] font-semibold text-[var(--m-on-accent)] active:scale-95"
                          >
                            {importedGroups && importedGroups.length > 0 ? '已导入' : '一键导入'}
                          </button>
                        </span>
                      </div>
                      {previewKey === plan.source + '-' + plan.sourceId && (
                        <div className="mt-2 space-y-2 border-t border-[var(--m-line)] pt-2" data-testid="plan-recommend-preview">
                          {previewDays(plan).map((day) => (
                            <div key={day.dayIndex}>
                              <p className="text-[11px] font-semibold text-[var(--m-muted)]">第 {day.dayIndex + 1} 天</p>
                              <ul className="mt-1 space-y-0.5">
                                {day.items.map((item, index) => (
                                  <li key={item.title + index} className="flex gap-1.5 text-[13px] leading-[18px] text-[var(--m-text)]">
                                    {item.time && <span className="w-9 flex-none tabular-nums text-[var(--m-muted)]">{item.time}</span>}
                                    <span className="min-w-0 flex-1">
                                      <span className="font-medium">{item.title}</span>
                                      {item.place && <span className="text-[var(--m-muted)]"> · {item.place}</span>}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
                <p className="mt-1.5 text-[11px] leading-[16px] text-[var(--m-faint)]">
                  导入会保留原计划的逐日安排，之后你可以随意删改，不会影响原作者。
                </p>
              </section>
            )}
            {!editing && recommend.loading && destination.trim().length >= 2 && recommend.items.length === 0 && (
              <p className="mt-2 text-[11px] text-[var(--m-faint)]">正在找其他人去「{destination.trim()}」的行程…</p>
            )}
            <PlacePickerSheet
              open={destPickerOpen}
              onClose={() => setDestPickerOpen(false)}
              onSelect={(place) => setDestination(place.name)}
              initialQuery={destination}
              title="地图选目的地"
            />
            <Field
              label="出发地"
              name="plan-departure"
              leadingIcon={MapPin}
              value={departureCity}
              onChange={(e) => setDepartureCity(e.target.value)}
              placeholder="例如：上海（虹桥站 / 浦东机场）"
              maxLength={100}
            />
            <FieldSelect
              label="交通方式"
              name="plan-transport"
              value={transportMode}
              onChange={(e) => setTransportMode(e.target.value)}
              hint="决定日程骨架里「去程 / 返程」怎么写：飞机=航班号+机场，高铁/火车=车次+车站"
            >
              <option value="">还没想好（默认按高铁排）</option>
              {PLAN_TRANSPORT_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {PLAN_TRANSPORT_MODE_LABEL[mode]}
                </option>
              ))}
            </FieldSelect>
          </SpaceSheetGroup>

          <SpaceSheetGroup title="什么时候">
            <div className="grid grid-cols-2 gap-3">
              {/* 日期用原生 date 控件：不加前置图标，否则一侧只剩 ~150px 会把 "2027/01/15" 裁掉 */}
              <Field
                label="出发日期"
                name="plan-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
              <Field
                label="结束日期"
                name="plan-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
            <label className="mt-2.5 flex items-center gap-2.5 rounded-[12px] bg-[var(--ui-space-accent-soft)]/50 px-3 py-2">
              <input
                type="checkbox"
                checked={remindersEnabled}
                onChange={(event) => setRemindersEnabled(event.target.checked)}
                className="h-4 w-4"
              />
              <span className="min-w-0">
                <span className="block text-[12px] font-medium text-[var(--m-text)]">出发提醒</span>
                <span className="block text-[11px] text-[var(--m-muted)]">出发前 2 天、1 天和当天提醒你准备出发</span>
              </span>
            </label>
          </SpaceSheetGroup>


          <SpaceSheetGroup title="谁能看到这个计划">
            <div className="grid gap-1.5" role="radiogroup" aria-label="计划可见性">
              {PLAN_VISIBILITIES.map((option) => {
                const active = visibility === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-testid={'plan-visibility-' + option.value}
                    onClick={() => setVisibility(option.value)}
                    className={cn(
                      'flex items-start gap-2 rounded-[12px] border px-3 py-2 text-left',
                      active
                        ? 'border-[var(--ui-space-accent)] bg-[var(--ui-space-accent-soft)]'
                        : 'border-[var(--m-line)] bg-[var(--m-surface-solid)]',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'mt-0.5 flex h-4 w-4 flex-none items-center justify-center rounded-full border',
                        active ? 'border-[var(--ui-space-accent)]' : 'border-[var(--m-line)]',
                      )}
                    >
                      {active && <span className="h-2 w-2 rounded-full bg-[var(--ui-space-accent)]" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold text-[var(--m-text)]">{option.label}</span>
                      <span className="mt-0.5 block text-[11px] leading-[16px] text-[var(--m-muted)]">{option.hint}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          </SpaceSheetGroup>

          {editing && (
            <SpaceSheetGroup title="状态">
              <FieldSelect
                label="计划状态"
                name="plan-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as PlanStatus)}
              >
                {PLAN_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {planStatusLabelOf(s)}
                  </option>
                ))}
              </FieldSelect>
            </SpaceSheetGroup>
          )}

          {/* 可选区：默认收起，点开时用 CSS grid-template-rows 0fr→1fr 展开。
              这是全模块唯一一处布局轨道动画，只出现在"用户主动点开"的一次性动作里，
              不在滚动/列表路径上，因此不会造成持续的 layout 抖动；减动效时直接显隐。 */}
          <div id="plan-advanced-fields" className={cn('space-disclosure', advanced && 'is-open')}>
            <div className="space-disclosure-inner">
              <div className="space-disclosure-pad space-y-3">
                <Field
                  label="预算（元）"
                  name="plan-budget"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  placeholder="不填也可以，之后再加"
                  hint="转成旅行记录时会一起带过去"
                />
                {/* 分项预算：都可选；填了会同步进 planMeta.budgetSplit（协作文档同源） */}
                <div>
                  <p className="mb-1.5 text-[11px] text-[var(--ui-social-muted)]">预算分项（可选）</p>
                  <div className="grid grid-cols-2 gap-3">
                    {PLAN_BUDGET_SPLIT_PARTS.map((part) => (
                      <Field
                        key={part.key}
                        label={`${part.label}（元）`}
                        name={'plan-budget-' + part.key}
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="0.01"
                        value={split[part.key] ?? ''}
                        onChange={(e) => setSplit((prev) => ({ ...prev, [part.key]: e.target.value }))}
                        placeholder="可选"
                      />
                    ))}
                  </div>
                  <p className="mt-1.5 text-[11px] leading-4 text-[var(--ui-social-faint)]">{splitHint}</p>
                </div>
                <FieldTextarea
                  label="备注"
                  name="plan-note"
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="想去哪、怎么去、有什么约定…"
                  maxLength={5000}
                />
              </div>
            </div>
          </div>
        </SpaceSheetGroups>

        {/* 展开/收起开关：放在可选区上方会随内容跳动，放在其下方最稳 */}
        <button
          type="button"
          onClick={() => setAdvanced((v) => !v)}
          aria-expanded={advanced}
          aria-controls="plan-advanced-fields"
          className="m-pressable mt-3 flex w-full items-center justify-between gap-2 rounded-2xl bg-[var(--ui-social-surface-50)] px-3.5 py-2.5 text-[13px] text-[var(--ui-social-muted)]"
        >
          <span className="inline-flex items-center gap-1.5">
            <span className={cn('space-disclosure-caret', advanced && 'is-open')}>
              <Icon icon={ChevronDown} size="sm" />
            </span>
            预算 · 分项 · 备注
            <span className="text-[11px] text-[var(--ui-social-faint)]">可选</span>
          </span>
          <span className="text-[11px] text-[var(--ui-social-faint)]">{advanced ? '收起' : '展开'}</span>
        </button>

        {error && <p className="mt-3 text-[13px] text-[var(--danger-soft)]">{error}</p>}

        <Button block size="lg" icon={Save} loading={saving} onClick={() => void submit()} className="mt-4">
          {editing ? '保存修改' : '发起计划'}
        </Button>
      </div>
    </BottomSheet>
  )
}

export default SpacePlanComposer