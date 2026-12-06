/**
 * 旅行计划推荐（纯函数层）
 * ============================================================================
 * 目标：用户新建某地计划时，推荐「旅行圈里别人公开过的同地行程」，可一键导入再改。
 *
 * 数据来源：Travel（公开）+ TravelDay + ItineraryItem(+Location 坐标)。
 *  · 只读公开内容（isPublic / visibility=PUBLIC），不碰私人旅行；
 *  · 不做任何落盘缓存（协议 3.5），每次按需查询；
 *  · 排序是启发式：天数接近 > 地点数多 > 最近更新；
 *  · 坐标缺失的行程项保留为文本（导入时按城市中心兜底），不伪造位置。
 */

/** Date/ISO → ISO 字符串（墙上时间语义，不做时区换算）；非法值返回 undefined */
function toIso(value: Date | string | null | undefined): string | undefined {
  if (!value) return undefined
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return undefined
  return date.toISOString()
}

export interface RecommendedPlanItem {
  /** 第几天（0 基） */
  dayIndex: number
  title: string
  type: string
  place?: string
  lat?: number
  lng?: number
  /** 原计划的开始时间（ISO；墙上时间语义，导入时只取 HH:mm 落到目标天的同一时刻） */
  startAt?: string
  endAt?: string
}

export interface RecommendedPlan {
  /** 数据来源：travel=旅行圈公开旅行 / plan=公开的空间计划 */
  source: 'travel' | 'plan'
  /** 来源主键（travelId 或 planId）；客户端用它做列表 key */
  sourceId: number
  travelId: number
  slug: string
  title: string
  location: string | null
  authorName: string | null
  days: number
  itemCount: number
  /** 被其他用户导入的次数（仅 plan 来源有值） */
  importedCount?: number
  /** 行程预算（元；来源没有预算时为 null） */
  budget?: number | null
  /** 排序分（调试/测试用） */
  score: number
  items: RecommendedPlanItem[]
}

export interface RecommendRow {
  id: number
  slug: string
  title: string
  location: string | null
  owner?: { username?: string | null; nickname?: string | null } | null
  importedCount?: number | null
  budget?: number | null
  startDate?: Date | string | null
  endDate?: Date | string | null
  days: Array<{
    sortOrder: number
    title?: string | null
    itineraryItems: Array<{
      title: string
      type?: string | null
      startTime?: Date | string | null
      endTime?: Date | string | null
      location?: { name?: string | null; latitude?: number | null; longitude?: number | null } | null
    }>
  }>
}

import { distanceKm } from '@/lib/map/fit-places'

const MAX_ITEMS_PER_PLAN = 24
const MAX_IMPORT_SPOTS = 12
/** 导入时点位离目的地城市中心超过这个距离 → 视为异常坐标，不加入地图 */
export const IMPORT_MAX_DISTANCE_KM = 500

/** 推荐评分的加权项（集中在一处，便于调参与单测） */
export const RECOMMEND_WEIGHTS = {
  /** 目的地命中（用户输入的城市和行程目的地一致） */
  keywordHit: 20,
  /** 天数完全一致 */
  daysExact: 6,
  /** 每差一天扣分 */
  daysDeltaPenalty: 5,
  /** 热度：被导入次数（封顶，避免老爆款长期霸榜） */
  popularity: 1,
  popularityCap: 8,
  /** 预算接近度：用户填了预算时，行程预算越接近加分越多 */
  budgetCloseness: 6,
} as const

/**
 * 推荐排序分。
 *  · 目的地命中权重最高：用户搜「大理」就不该先看到「丽江」；
 *  · 天数匹配次之：3 天行程推 7 天行程参考价值低；
 *  · 再按地点数（丰富度）与「被导入次数」（真实热度，来自 1.30.45 的计数）;
 *  · 热度封顶 8 分，防止一条老爆款长期压住新内容。
 */
export function scoreRecommendedPlan(input: {
  keywordHit: boolean
  daysDelta: number
  itemCount: number
  importedCount?: number
  /** 用户预算（元） */
  userBudget?: number | null
  /** 行程预算（元） */
  planBudget?: number | null
}): number {
  const { keywordHit, daysDelta, itemCount, importedCount = 0, userBudget, planBudget } = input
  const popularity = Math.min(Math.max(0, importedCount), RECOMMEND_WEIGHTS.popularityCap) * RECOMMEND_WEIGHTS.popularity
  const daysScore = daysDelta === 0 ? RECOMMEND_WEIGHTS.daysExact : -daysDelta * RECOMMEND_WEIGHTS.daysDeltaPenalty
  /** 预算接近度：相对差 0% → 满分；差 100%+ → 0 分。两边都有预算才算 */
  let budgetScore = 0
  if (typeof userBudget === 'number' && userBudget > 0 && typeof planBudget === 'number' && planBudget > 0) {
    const relativeDiff = Math.abs(planBudget - userBudget) / userBudget
    budgetScore = RECOMMEND_WEIGHTS.budgetCloseness * Math.max(0, 1 - Math.min(1, relativeDiff))
  }
  return (keywordHit ? RECOMMEND_WEIGHTS.keywordHit : 0) + daysScore + Math.min(itemCount, 12) + popularity + budgetScore
}

/** 行 → 推荐卡片（含启发式评分）；纯函数，便于单测 */
export function mapRecommendRows(
  rows: readonly RecommendRow[],
  options: {
    keyword?: string
    days?: number | null
    limit?: number
    fallbackCenter?: { lat: number; lng: number } | null
    /** 用户预算：用于预算接近度加权 */
    userBudget?: number | null
  } = {},
): RecommendedPlan[] {
  const keyword = (options.keyword || '').trim()
  const limit = Math.max(1, Math.min(6, options.limit ?? 3))
  const plans: RecommendedPlan[] = []

  for (const row of rows) {
    const days = Array.isArray(row.days) ? row.days : []
    const items: RecommendedPlanItem[] = []
    days.forEach((day, dayIndex) => {
      const list = Array.isArray(day?.itineraryItems) ? day.itineraryItems : []
      for (const item of list) {
        const title = (item?.title || '').trim()
        if (!title) continue
        const lat = Number(item?.location?.latitude)
        const lng = Number(item?.location?.longitude)
        const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
        const place = (item?.location?.name || '').trim() || undefined
        const startAt = toIso(item?.startTime)
        const endAt = toIso(item?.endTime)
        items.push({
          dayIndex,
          title,
          type: (item?.type || 'SPOT').toString(),
          ...(place ? { place } : {}),
          ...(hasCoords
            ? { lat, lng }
            : options.fallbackCenter
              ? { lat: options.fallbackCenter.lat, lng: options.fallbackCenter.lng }
              : {}),
          ...(startAt ? { startAt } : {}),
          ...(endAt ? { endAt } : {}),
        })
        if (items.length >= MAX_ITEMS_PER_PLAN) break
      }
    })
    if (items.length === 0) continue

    const dayCount = Math.max(1, days.length)
    const locationHit = keyword && row.location && row.location.includes(keyword) ? 1 : 0
    const daysDelta = options.days ? Math.abs(dayCount - options.days) : 0
    const score = scoreRecommendedPlan({
      keywordHit: Boolean(locationHit),
      daysDelta,
      itemCount: items.length,
      importedCount: typeof row.importedCount === 'number' ? row.importedCount : 0,
      userBudget: options.userBudget ?? null,
      planBudget: typeof row.budget === 'number' ? row.budget : null,
    })

    plans.push({
      source: 'travel',
      sourceId: row.id,
      travelId: row.id,
      slug: row.slug,
      title: row.title,
      location: row.location ?? null,
      authorName: row.owner?.nickname || row.owner?.username || null,
      days: dayCount,
      itemCount: items.length,
      importedCount: typeof row.importedCount === 'number' ? row.importedCount : 0,
      budget: typeof row.budget === 'number' ? row.budget : null,
      score,
      items,
    })
  }

  return plans.sort((a, b) => b.score - a.score || b.itemCount - a.itemCount).slice(0, limit)
}

/** 一键导入：把推荐行程的点位整理成地图标记（按名字+坐标去重，最多 12 处） */
export interface ImportAnchor {
  lat: number
  lng: number
}

/** 离目的地城市中心太远（>maxKm）视为异常坐标：导入时直接丢弃，而不是"导进来再隐藏" */
export function isImportablePoint(
  point: { lat: number; lng: number },
  anchor: ImportAnchor | null | undefined,
  maxKm = IMPORT_MAX_DISTANCE_KM,
): boolean {
  if (!anchor) return true
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return false
  return distanceKm(point, anchor) <= maxKm
}

export function buildImportSpots(
  plan: Pick<RecommendedPlan, 'items'>,
  options: { anchor?: ImportAnchor | null; maxKm?: number } = {},
): Array<{ name: string; lat: number; lng: number }> {
  const seen = new Set<string>()
  const spots: Array<{ name: string; lat: number; lng: number }> = []
  for (const item of plan.items) {
    const name = (item.place || item.title || '').trim()
    if (!name) continue
    if (item.lat == null || item.lng == null) continue
    if (!isImportablePoint({ lat: item.lat, lng: item.lng }, options.anchor, options.maxKm)) continue
    const key = name + '@' + item.lat.toFixed(4) + ',' + item.lng.toFixed(4)
    if (seen.has(key)) continue
    seen.add(key)
    spots.push({ name, lat: item.lat, lng: item.lng })
    if (spots.length >= MAX_IMPORT_SPOTS) break
  }
  return spots
}

/** 导入后的日期区间：按推荐行程天数从今天起算（仅在用户没填日期时使用） */
export function importDateRange(days: number, today = new Date()): { startDate: string; endDate: string } {
  const fmt = (d: Date) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  const total = Math.max(1, Math.min(30, Math.round(days) || 1))
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + total - 1)
  return { startDate: fmt(start), endDate: fmt(end) }
}
export interface RecommendPlanRow {
  id: number
  title: string
  destination: string | null
  createdBy?: string | null
  importedCount?: number | null
  budget?: number | null
  days: Array<{
    sortOrder: number
    title?: string | null
    items: Array<{
      title: string
      kind?: string | null
      place?: string | null
      lat?: number | null
      lng?: number | null
      startAt?: Date | string | null
      endAt?: Date | string | null
    }>
  }>
}

/** 空间计划 → 推荐卡片（与旅行来源同构，source='plan'） */
export function mapPlanRecommendRows(
  rows: readonly RecommendPlanRow[],
  options: { keyword?: string; days?: number | null; limit?: number; userBudget?: number | null } = {},
): RecommendedPlan[] {
  const keyword = (options.keyword || '').trim()
  const limit = Math.max(1, Math.min(6, options.limit ?? 3))
  const plans: RecommendedPlan[] = []
  for (const row of rows) {
    const days = Array.isArray(row.days) ? row.days : []
    const items: RecommendedPlanItem[] = []
    days.forEach((day, dayIndex) => {
      const list = Array.isArray(day?.items) ? day.items : []
      for (const item of list) {
        const title = (item?.title || '').trim()
        if (!title) continue
        if (isPlaceholderPlanItem(item)) continue
        const lat = Number(item?.lat)
        const lng = Number(item?.lng)
        const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
        const startAt = toIso(item?.startAt)
        const endAt = toIso(item?.endAt)
        items.push({
          dayIndex,
          title,
          type: planItemKindOf(item?.kind),
          ...((item?.place || '').trim() ? { place: String(item.place).trim() } : {}),
          ...(hasCoords ? { lat, lng } : {}),
          ...(startAt ? { startAt } : {}),
          ...(endAt ? { endAt } : {}),
        })
        if (items.length >= MAX_ITEMS_PER_PLAN) break
      }
    })
    if (items.length === 0) continue
    const dayCount = Math.max(1, days.length)
    const locationHit = keyword && row.destination && row.destination.includes(keyword) ? 1 : 0
    const daysDelta = options.days ? Math.abs(dayCount - options.days) : 0
    plans.push({
      source: 'plan',
      sourceId: row.id,
      travelId: row.id,
      slug: '',
      title: row.title,
      location: row.destination ?? null,
      authorName: row.createdBy || null,
      days: dayCount,
      itemCount: items.length,
      importedCount: typeof row.importedCount === 'number' ? row.importedCount : 0,
      budget: typeof row.budget === 'number' ? row.budget : null,
      score: scoreRecommendedPlan({
        keywordHit: Boolean(locationHit),
        daysDelta,
        itemCount: items.length,
        importedCount: typeof row.importedCount === 'number' ? row.importedCount : 0,
        userBudget: options.userBudget ?? null,
        planBudget: typeof row.budget === 'number' ? row.budget : null,
      }),
      items,
    })
  }
  return plans.sort((a, b) => b.score - a.score || b.itemCount - a.itemCount).slice(0, limit)
}

/**
 * 是否是「引擎骨架占位块」——这类块不该进推荐/导入。
 *
 * 计划引擎会给没定细节的时段建占位块：标题/地点形如「待定出发地 → 云南…」
 * 「云南 · 大理（酒店位置）」「云南 · 大理（本地菜…）」「…（具体待定）」。
 * 它们不是真实景点，坐标也是城市中心兜底 —— 导进来只会在计划里塞一堆垃圾块。
 * 只按**明确的占位关键词**过滤，真实地点名（哪怕带括号，如「大理古城（南门）」）保留。
 */
export function isPlaceholderPlanItem(item: { title?: string | null; place?: string | null }): boolean {
  const title = String(item.title || '')
  const place = String(item.place || '')
  // 明确占位词：只说"还没定"的，不是真实地点
  if (/待定|具体待|酒店位置|酒店附近/.test(title + ' ' + place)) return true
  /**
   * 引擎骨架的典型形态：地点写成「城市 · 区域（酒店 / 本地菜 / 出发地 / 返程 …）」，
   * 括号里是**类别**而不是具体店名。真实地点一般不会这么写（如「人民路」「洱海生态廊道」）。
   * 只按这些特征判断，避免把用户自己写的「古城早餐」「入住民宿」误过滤掉。
   */
  if (/（(酒店|本地菜|出发地|返程|具体)/.test(title + ' ' + place)) return true
  if (/(酒店|本地菜|出发地|返程)$/.test(place) && place.includes('·')) return true
  return false
}

/** 行程项类型 → 计划块类型（只映射确定语义，其余按 SPOT） */
export function planItemKindOf(type: string | null | undefined): 'TRANSPORT' | 'HOTEL' | 'FOOD' | 'SPOT' | 'ACTIVITY' | 'FLEX' {
  const normalized = String(type || '').toUpperCase()
  if (normalized === 'FOOD') return 'FOOD'
  if (normalized === 'TRANSPORT') return 'TRANSPORT'
  if (normalized === 'HOTEL') return 'HOTEL'
  if (normalized === 'ACTIVITY') return 'ACTIVITY'
  if (normalized === 'FLEX') return 'FLEX'
  return 'SPOT'
}

/** 把推荐行程按天分组（导入时保留原计划的逐日结构） */
export function groupImportByDay(
  plan: Pick<RecommendedPlan, 'items'>,
  options: { anchor?: ImportAnchor | null; maxKm?: number } = {},
): Array<{
  dayIndex: number
  items: Array<{ name: string; lat: number; lng: number; kind: string; startAt?: string; endAt?: string }>
}> {
  const groups = new Map<number, Array<{ name: string; lat: number; lng: number; kind: string; startAt?: string; endAt?: string }>>()
  const seen = new Set<string>()
  for (const item of plan.items) {
    const name = (item.place || item.title || '').trim()
    if (!name || item.lat == null || item.lng == null) continue
    if (!isImportablePoint({ lat: item.lat, lng: item.lng }, options.anchor, options.maxKm)) continue
    const key = name + '@' + item.lat.toFixed(4) + ',' + item.lng.toFixed(4)
    if (seen.has(key)) continue
    seen.add(key)
    const list = groups.get(item.dayIndex) ?? []
    list.push({
      name,
      lat: item.lat,
      lng: item.lng,
      kind: planItemKindOf(item.type),
      ...(item.startAt ? { startAt: item.startAt } : {}),
      ...(item.endAt ? { endAt: item.endAt } : {}),
    })
    groups.set(item.dayIndex, list)
  }
  return Array.from(groups.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([dayIndex, items]) => ({ dayIndex, items }))
}
/** 展示用时间：墙上时间按 UTC 取 HH:mm（与计划块写入约定一致）；无效返回空串 */
export function formatPlanItemTime(iso?: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return String(date.getUTCHours()).padStart(2, '0') + ':' + String(date.getUTCMinutes()).padStart(2, '0')
}

/** 推荐卡片展开的逐日安排（含无坐标项，按天分组） */
export function previewDays(plan: Pick<RecommendedPlan, 'items'>): Array<{
  dayIndex: number
  items: Array<{ time: string; title: string; place?: string }>
}> {
  const groups = new Map<number, Array<{ time: string; title: string; place?: string }>>()
  for (const item of plan.items) {
    // 预览同样不展示引擎占位块（否则用户会看到「退房（行李可寄存前台）」这类噪音）
    if (isPlaceholderPlanItem(item)) continue
    const list = groups.get(item.dayIndex) ?? []
    list.push({
      time: formatPlanItemTime(item.startAt),
      title: item.title,
      ...(item.place && item.place !== item.title ? { place: item.place } : {}),
    })
    groups.set(item.dayIndex, list)
  }
  return Array.from(groups.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([dayIndex, items]) => ({ dayIndex, items }))
}
/** 推荐卡片「热门」判定：被导入 >= 5 次（阈值集中在这里，UI 不散落魔法数字） */
export const RECOMMEND_HOT_THRESHOLD = 5

export function isHotRecommendedPlan(plan: Pick<RecommendedPlan, 'importedCount'>): boolean {
  return (plan.importedCount ?? 0) >= RECOMMEND_HOT_THRESHOLD
}