/**
 * 数据看板 · 纯函数（无副作用、可单测）
 *
 * 所有时间一律按 **北京时间（UTC+8）** 归月：旅行日期在库里存的是 UTC 零点前
 * （如 2026-11-17T16:00:00.000Z = 11-18 00:00 +08），直接 getMonth() 会把 11 月
 * 的行程算成 10 月。加固定偏移后用 getUTC* 取，既避开时区又避开 DST。
 *
 * 本文件不引任何运行时依赖，也不碰 DOM —— 便于自测脚本直接 import 验证。
 */
import type { DashboardTravelPost } from './types'

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000
/** 地点分隔符：'福建 · 泉州' / '四川 甘孜' / '福建/厦门' / '云南、大理' 等写法都存在 */
const LOCATION_SPLIT = /[·•・/|\\,，、\-—–_\s]+/

export interface MonthPoint {
  /** 'YYYY-MM' */
  key: string
  /** '3月' */
  label: string
  year: number
  month: number
  value: number
}

export interface CityShare {
  name: string
  count: number
  /** 占全部旅行的百分比（0–100，保留整数） */
  percent: number
}

export interface HeatRow {
  year: number
  cells: Array<{ month: number; count: number; level: number }>
}

/** 把 ISO 时间按北京时间归月 → 'YYYY-MM'；解析不了返回 null */
export function monthKeyOf(iso?: string | null): string | null {
  if (!iso) return null
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return null
  return monthKeyFromMs(ms)
}

export function monthKeyFromMs(ms: number): string {
  const d = new Date(ms + SHANGHAI_OFFSET_MS)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export function monthLabelOf(key: string): string {
  const month = Number(key.slice(5, 7))
  return `${month}月`
}

/** 在 'YYYY-MM' 上做加减，跨年安全 */
export function shiftMonthKey(key: string, delta: number): string {
  const year = Number(key.slice(0, 4))
  const month = Number(key.slice(5, 7))
  const total = year * 12 + (month - 1) + delta
  const nextYear = Math.floor(total / 12)
  const nextMonth = (total % 12 + 12) % 12 + 1
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}`
}

export function latestMonthKey(keys: Array<string | null | undefined>): string | null {
  let latest: string | null = null
  for (const key of keys) {
    if (!key) continue
    if (!latest || key > latest) latest = key
  }
  return latest
}

/**
 * 以 anchorKey 为末月，向前取 size 个月（含 anchor）的连续序列。
 * 缺月补 0 —— 图表要的是「节奏」，没有出发的月份本身就是信息。
 */
export function buildMonthSeries(
  values: Record<string, number>,
  anchorKey: string | null,
  size = 12,
): MonthPoint[] {
  if (!anchorKey || size <= 0) return []
  const out: MonthPoint[] = []
  for (let i = size - 1; i >= 0; i -= 1) {
    const key = shiftMonthKey(anchorKey, -i)
    out.push({
      key,
      label: monthLabelOf(key),
      year: Number(key.slice(0, 4)),
      month: Number(key.slice(5, 7)),
      value: values[key] ?? 0,
    })
  }
  return out
}

/** 地点原文 → 城市名（取最后一段）；无法解析返回 null */
export function cityOf(location?: string | null): string | null {
  const raw = (location ?? '').trim()
  if (!raw) return null
  const parts = raw.split(LOCATION_SPLIT).filter(Boolean)
  if (parts.length === 0) return null
  return parts[parts.length - 1]
}

/** 旅行地点去重后的城市排行（按次数降序，次数相同按名称排序保证稳定） */
export function cityShares(
  posts: DashboardTravelPost[],
  limit = 6,
): { rows: CityShare[]; rest: number; total: number } {
  const counts = new Map<string, number>()
  let total = 0
  for (const post of posts) {
    const city = cityOf(post.location)
    if (!city) continue
    total += 1
    counts.set(city, (counts.get(city) ?? 0) + 1)
  }
  const all = Array.from(counts.entries())
    .map(([name, count]) => ({
      name,
      count,
      percent: total > 0 ? Math.round((count / total) * 100) : 0,
    }))
    .sort((a, b) => (b.count - a.count) || a.name.localeCompare(b.name, 'zh-Hans-CN'))
  return { rows: all.slice(0, limit), rest: Math.max(0, all.length - limit), total }
}

/** 有日期的旅行按出发月计数 */
export function countByMonth(posts: DashboardTravelPost[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const post of posts) {
    const key = monthKeyOf(post.date)
    if (!key) continue
    out[key] = (out[key] ?? 0) + 1
  }
  return out
}

/** 有出发日期的旅行本数（趋势图口径说明用） */
export function datedTravelCount(posts: DashboardTravelPost[]): number {
  return posts.filter((post) => monthKeyOf(post.date) !== null).length
}

/**
 * 年度热力格：行 = 年份，列 = 1–12 月，值 = 该月出发次数。
 * level 0–4 对应五档色阶（与 BoardUI contributions-card 的 Less→More 同构）。
 */
export function heatRows(posts: DashboardTravelPost[], maxYears = 3): HeatRow[] {
  const perYear = new Map<number, number[]>()
  for (const post of posts) {
    const ms = post.date ? Date.parse(post.date) : Number.NaN
    if (!Number.isFinite(ms)) continue
    const d = new Date(ms + SHANGHAI_OFFSET_MS)
    const year = d.getUTCFullYear()
    if (!perYear.has(year)) perYear.set(year, new Array(12).fill(0))
    const cells = perYear.get(year) as number[]
    cells[d.getUTCMonth()] += 1
  }
  const years = Array.from(perYear.keys()).sort((a, b) => b - a).slice(0, maxYears).sort((a, b) => a - b)
  return years.map((year) => {
    const cells = perYear.get(year) as number[]
    return {
      year,
      cells: cells.map((count, index) => ({
        month: index + 1,
        count,
        level: heatLevel(count),
      })),
    }
  })
}

export function heatLevel(count: number): number {
  if (count <= 0) return 0
  if (count === 1) return 1
  if (count === 2) return 2
  if (count === 3) return 3
  return 4
}

/** '2026-03-11T16:00:00.000Z' → '2026年3月12日'（按北京时间） */
export function formatDayCn(iso?: string | null): string {
  if (!iso) return ''
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const d = new Date(ms + SHANGHAI_OFFSET_MS)
  return `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日`
}

/** 金额：¥2,906（不带小数；有小数时保留两位） */
export function formatMoney(value: number): string {
  if (!Number.isFinite(value)) return '—'
  const rounded = Math.round(value * 100) / 100
  const fractionDigits = Number.isInteger(rounded) ? 0 : 2
  return `¥${rounded.toLocaleString('zh-CN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: fractionDigits,
  })}`
}

/** 金额数字（不带 ¥，用于已经有「¥」图标的格子里） */
export function formatAmount(value: number): string {
  if (!Number.isFinite(value)) return '—'
  const rounded = Math.round(value * 100) / 100
  return rounded.toLocaleString('zh-CN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: Number.isInteger(rounded) ? 0 : 2,
  })
}

/** 千分位整数（用于非金额大数展示） */
export function formatCount(value: number): string {
  if (!Number.isFinite(value)) return '—'
  return Math.round(value).toLocaleString('zh-CN')
}

export interface DeltaInfo {
  label: string
  tone: 'up' | 'down' | 'flat' | 'new'
}

/** 与上一周期对比；两边都为 0 时返回 null（不显示胶囊） */
export function deltaOf(current: number, previous: number): DeltaInfo | null {
  if (previous <= 0) {
    if (current <= 0) return null
    return { label: '首次记录', tone: 'new' }
  }
  const change = Math.round(((current - previous) / previous) * 100)
  if (change === 0) return { label: '持平', tone: 'flat' }
  return { label: `${change > 0 ? '+' : ''}${change}%`, tone: change > 0 ? 'up' : 'down' }
}

/** Travel 行映射出来的帖子带 confirmed 字段且 id 加了 1_000_000 偏移（见 /api/travels） */
export function travelIdOf(post: DashboardTravelPost): number | null {
  if (typeof post.confirmed !== 'boolean') return null
  const id = post.id
  if (typeof id !== 'number') return null
  if (id < 1_000_000) return null
  return id - 1_000_000
}
