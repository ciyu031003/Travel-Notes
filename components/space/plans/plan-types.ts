/**
 * 空间旅行计划 —— 客户端共享类型与小工具（纯前端，不依赖服务端模块）。
 *
 * 为什么单独一份类型：计划详情页是**静态导出**的客户端壳（移动端 Capacitor），
 * 若从 lib/modules/space/space-plan.service 取类型，会把 prisma / service 层
 * 拖进浏览器 bundle。约定同 space-overview.types.ts：类型与实现分离。
 */
import type { LucideIcon } from 'lucide-react'
import {
  PLAN_TRANSPORT_MODE_LABEL,
  PLAN_TRANSPORT_MODES,
  planTransportModeOf,
  type PlanTransportMode,
} from '@/lib/modules/space/plan-item-detail.types'
import {
  CheckCircle2,
  Clock,
  MapPin,
  Plane,
  ShoppingBag,
  Sparkles,
  type BadgeTone,
} from '@/lib/mobile/icon-system'
import type { PlanRecord } from '@/lib/client/plan-collab-types'

export type PlanStatus = 'PLANNING' | 'CONFIRMED' | 'ONGOING' | 'DONE'
export type PlanVisibility = 'PRIVATE' | 'SPACE' | 'PUBLIC'
export type PlanTaskKind = 'TODO' | 'PACK' | 'PLACE'

export interface SpacePlanTask {
  id: string
  text: string
  kind: PlanTaskKind
  done: boolean
  doneBy: string | null
  doneAt: string | null
}

/**
 * 计划（P2 起 = 协同层的 PlanRecord：多了 planMeta / version / docRevision）。
 * 保留 SpacePlan 这个名字，避免 SpacePlanCard / SpacePlanComposer / 列表页跟着改。
 */
export type SpacePlan = PlanRecord

/* ── 状态 ─────────────────────────────────────────────────────────────── */

export const PLAN_STATUS_LABELS: Record<PlanStatus, string> = {
  PLANNING: '规划中',
  CONFIRMED: '已敲定',
  ONGOING: '进行中',
  DONE: '已完成',
}

export const PLAN_STATUS_TONES: Record<PlanStatus, BadgeTone> = {
  PLANNING: 'accent',
  CONFIRMED: 'sun',
  ONGOING: 'accent',
  DONE: 'neutral',
}

export const PLAN_STATUS_ICONS: Record<PlanStatus, LucideIcon> = {
  PLANNING: Clock,
  CONFIRMED: CheckCircle2,
  ONGOING: Plane,
  DONE: Sparkles,
}

export const PLAN_STATUSES: PlanStatus[] = ['PLANNING', 'CONFIRMED', 'ONGOING', 'DONE']

/** 计划可见性选项（文案与旅行可见性保持一致，用户不用学第二套） */
export const PLAN_VISIBILITIES: { value: PlanVisibility; label: string; hint: string }[] = [
  { value: 'PRIVATE', label: '仅自己', hint: '只有你能看到' },
  { value: 'SPACE', label: '空间成员', hint: '同一空间的伙伴可见（默认）' },
  { value: 'PUBLIC', label: '公开', hint: '出现在「其他人这样玩」推荐里，可被同城用户一键导入' },
]

/** 可见性短标签（列表/详情角标用） */
export function planVisibilityLabelOf(value?: string | null): string {
  const hit = PLAN_VISIBILITIES.find((item) => item.value === value)
  return hit ? hit.label : '空间成员'
}

export function planStatusLabelOf(status?: string | null): string {
  return (status && PLAN_STATUS_LABELS[status as PlanStatus]) || '规划中'
}

/* ── 清单类型 ─────────────────────────────────────────────────────────── */

export const PLAN_TASK_KINDS: PlanTaskKind[] = ['TODO', 'PACK', 'PLACE']

export const PLAN_TASK_KIND_LABELS: Record<PlanTaskKind, string> = {
  TODO: '待办',
  PACK: '打包',
  PLACE: '想去的地方',
}

export const PLAN_TASK_KIND_SHORT: Record<PlanTaskKind, string> = {
  TODO: '待办',
  PACK: '打包',
  PLACE: '想去',
}

export const PLAN_TASK_KIND_ICONS: Record<PlanTaskKind, LucideIcon> = {
  TODO: CheckCircle2,
  PACK: ShoppingBag,
  PLACE: MapPin,
}

export function planTaskKindOf(kind?: string | null): PlanTaskKind {
  return kind === 'PACK' || kind === 'PLACE' ? kind : 'TODO'
}

/* ── 日期 / 金额 ──────────────────────────────────────────────────────── */

function toDate(iso?: string | null): Date | null {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d
}

export function fmtPlanDate(iso?: string | null): string {
  const d = toDate(iso)
  if (!d) return ''
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
}

/** 起止日期文案：同月省略月份，缺一头就只显示有的那头 */
export function fmtDateRange(start?: string | null, end?: string | null): string {
  const s = toDate(start)
  const e = toDate(end)
  if (!s && !e) return ''
  if (s && !e) return `${fmtPlanDate(start)} 出发`
  if (!s && e) return `${fmtPlanDate(end)} 结束`
  if (!s || !e) return ''
  if (s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth()) {
    return `${fmtPlanDate(start)} – ${e.getDate()}`
  }
  return `${fmtPlanDate(start)} – ${fmtPlanDate(end)}`
}

/** 计划天数（含头含尾）；日期不全或倒挂时返回 null */
export function planDayCount(start?: string | null, end?: string | null): number | null {
  const s = toDate(start)
  const e = toDate(end)
  if (!s || !e) return null
  const days = Math.round((e.getTime() - s.getTime()) / 86400000) + 1
  return days > 0 ? days : null
}

export function fmtBudget(value?: number | null): string {
  if (value == null || !Number.isFinite(value)) return ''
  const rounded = Math.round(value)
  return `¥${rounded.toLocaleString('zh-CN')}`
}

/* ── 交通方式 / 预算分项（A · 补齐「填预算 / 填高铁还是火车票」） ───────── */

export { PLAN_TRANSPORT_MODE_LABEL, PLAN_TRANSPORT_MODES, planTransportModeOf }
export type { PlanTransportMode }

/** 预算分项（元；null = 没填）。与 planMeta.budgetSplit 的键一致（引擎也用这套键） */
export interface PlanBudgetSplit {
  transport: number | null
  hotel: number | null
  food: number | null
  ticket: number | null
}

export const PLAN_BUDGET_SPLIT_PARTS: Array<{ key: keyof PlanBudgetSplit; label: string }> = [
  { key: 'transport', label: '交通' },
  { key: 'hotel', label: '住宿' },
  { key: 'food', label: '餐饮' },
  { key: 'ticket', label: '门票' },
]

function optionalYuan(value: unknown): number | null {
  if (value == null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null
}

/** planMeta.budgetSplit（JSON，键可能缺失/是字符串）→ 干净的四项 */
export function planBudgetSplitOf(planMeta: Record<string, unknown> | null | undefined): PlanBudgetSplit {
  const raw = planMeta?.budgetSplit
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null
  return {
    transport: optionalYuan(source?.transport),
    hotel: optionalYuan(source?.hotel),
    food: optionalYuan(source?.food),
    ticket: optionalYuan(source?.ticket),
  }
}

/** 分项合计（都没填 → null）；用于「分项与总额是否对得上」的提示 */
export function budgetSplitTotal(split: PlanBudgetSplit): number | null {
  const values = PLAN_BUDGET_SPLIT_PARTS.map((part) => split[part.key]).filter((v): v is number => v != null)
  if (values.length === 0) return null
  return Math.round(values.reduce((sum, v) => sum + v, 0) * 100) / 100
}

/** planMeta 里的出发地（老计划没有 → ''） */
export function planDepartureCityOf(planMeta: Record<string, unknown> | null | undefined): string {
  const value = planMeta?.departureCity
  return value == null ? '' : String(value).trim()
}

/** 清单进度（0-100），空清单返回 0 */
export function planProgress(plan: Pick<SpacePlan, 'taskCount' | 'taskDoneCount'>): number {
  if (!plan.taskCount) return 0
  return Math.round((plan.taskDoneCount / plan.taskCount) * 100)
}

/** 计划详情页地址：静态导出下统一走 query 参数（与 /space/detail?slug= 同思路） */
export function spacePlanDetailHref(spaceSlug: string, planId: number): string {
  return `/space/plans?slug=${encodeURIComponent(spaceSlug)}&plan=${planId}`
}

/** 计划列表页地址 */
export function spacePlansHref(spaceSlug?: string | null): string {
  return spaceSlug ? `/space/plans?slug=${encodeURIComponent(spaceSlug)}` : '/space/plans'
}

/**
 * 从任意异常里取一句可展示的中文提示。
 * 客户端 fetch 封装抛的是 Error；统一走这里，避免每处 catch 都写 `e: any`。
 */
export function errorMessageOf(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === 'string' && error) return error
  return fallback
}