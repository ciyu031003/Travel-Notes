import { prisma } from '@/lib/db'
import {
  PLAN_ITEM_KIND_TO_TRAVEL_TYPE,
  combinePlanDayAndTime,
  composeItineraryNotes,
  normalizePlanItemKind,
} from '@/lib/modules/space/space-plan.service'
import { toYmd } from './trip-phase'

/**
 * 计划 → 记录 增量同步（V3 P2）
 * ============================================================================
 * 出发后计划又被改（加景点/改时间），记录页不应该重建整本旅行；
 * 这里做**增量**：只新增缺失块、更新时间/标题、移动天，不删除旅行中已记的内容。
 * 匹配口径：同一天内先按标题找，找不到再全局按标题找（移动）。
 */

export interface PlanTravelDiffEntry {
  kind: 'add' | 'update' | 'move'
  planItemId: number
  travelItemId: number | null
  title: string
  date: string | null
  dayTitle: string | null
  changes: string[]
}

export interface PlanTravelDiff {
  planId: number
  travelId: number
  entries: PlanTravelDiffEntry[]
  counts: { add: number; update: number; move: number }
}

function norm(value: unknown): string {
  return String(value ?? '').trim().toLowerCase()
}

function dateKey(value: Date | string | null | undefined): string | null {
  return toYmd(value)
}

export async function buildPlanTravelDiff(planId: number, travelId: number): Promise<PlanTravelDiff> {
  const [planDays, travelDays] = await Promise.all([
    prisma.spacePlanDay.findMany({
      where: { planId },
      orderBy: { sortOrder: 'asc' },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    }),
    prisma.travelDay.findMany({
      where: { travelId },
      orderBy: { sortOrder: 'asc' },
      include: { itineraryItems: { orderBy: { sortOrder: 'asc' } } },
    }),
  ])

  const travelItems = travelDays.flatMap((day) =>
    day.itineraryItems.map((item) => ({ day, item, used: false })),
  )
  const entries: PlanTravelDiffEntry[] = []

  for (const day of planDays) {
    const ymd = dateKey(day.date)
    for (const planItem of day.items) {
      const title = (planItem.title || '').trim() || '待定'
      const sameDay = travelItems.filter(
        (row) => !row.used && dateKey(row.day.date) === ymd && norm(row.item.title) === norm(title),
      )
      const anyDay = sameDay.length > 0
        ? sameDay
        : travelItems.filter((row) => !row.used && norm(row.item.title) === norm(title))
      const hit = anyDay[0]
      const startAt = combinePlanDayAndTime(ymd, planItem.startAt)
      const endAt = combinePlanDayAndTime(ymd, planItem.endAt)
      const notes = composeItineraryNotes(planItem as never)

      if (!hit) {
        entries.push({
          kind: 'add',
          planItemId: planItem.id,
          travelItemId: null,
          title,
          date: ymd,
          dayTitle: day.title,
          changes: ['新增'],
        })
        continue
      }
      hit.used = true
      const changes: string[] = []
      if (dateKey(hit.day.date) !== ymd) changes.push('改天')
      if (startAt && hit.item.startTime?.getTime() !== startAt.getTime()) changes.push('开始时间')
      if (endAt && hit.item.endTime?.getTime() !== endAt.getTime()) changes.push('结束时间')
      if (norm(hit.item.title) !== norm(title)) changes.push('标题')
      if (notes && norm(hit.item.notes) !== norm(notes)) changes.push('备注')
      if (changes.length === 0) continue
      entries.push({
        kind: changes.includes('改天') ? 'move' : 'update',
        planItemId: planItem.id,
        travelItemId: hit.item.id,
        title,
        date: ymd,
        dayTitle: day.title,
        changes,
      })
    }
  }

  return {
    planId,
    travelId,
    entries,
    counts: {
      add: entries.filter((entry) => entry.kind === 'add').length,
      update: entries.filter((entry) => entry.kind === 'update').length,
      move: entries.filter((entry) => entry.kind === 'move').length,
    },
  }
}

/** 应用增量：只增/改/移动，不删除记录里用户自己加的内容 */
export async function applyPlanTravelDiff(planId: number, travelId: number): Promise<{
  added: number
  updated: number
  moved: number
}> {
  const diff = await buildPlanTravelDiff(planId, travelId)
  const planDays = await prisma.spacePlanDay.findMany({
    where: { planId },
    include: { items: true },
  })
  const planItemById = new Map(planDays.flatMap((day) => day.items.map((item) => [item.id, { day, item }] as const)))
  const travelDays = await prisma.travelDay.findMany({ where: { travelId } })
  const travelDayByDate = new Map(travelDays.map((day) => [dateKey(day.date), day] as const))

  let added = 0
  let updated = 0
  let moved = 0
  for (const entry of diff.entries) {
    const source = planItemById.get(entry.planItemId)
    if (!source) continue
    const ymd = dateKey(source.day.date)
    const startAt = combinePlanDayAndTime(ymd, source.item.startAt)
    const endAt = combinePlanDayAndTime(ymd, source.item.endAt)
    const notes = composeItineraryNotes(source.item as never)
    const type = PLAN_ITEM_KIND_TO_TRAVEL_TYPE[normalizePlanItemKind(source.item.kind)]

    let day = ymd ? travelDayByDate.get(ymd) : undefined
    if (!day) {
      day = await prisma.travelDay.create({
        data: {
          travelId,
          date: ymd ? new Date(ymd + 'T00:00:00.000Z') : null,
          title: source.day.title || null,
          summary: source.day.summary || null,
          sortOrder: travelDays.length,
        },
      })
      travelDays.push(day)
      if (ymd) travelDayByDate.set(ymd, day)
    }

    if (entry.kind === 'add') {
      const count = await prisma.itineraryItem.count({ where: { travelDayId: day.id } })
      await prisma.itineraryItem.create({
        data: {
          travelDayId: day.id,
          title: (source.item.title || '待定').slice(0, 255),
          type,
          startTime: startAt,
          endTime: endAt,
          notes,
          sortOrder: count,
        },
      })
      added += 1
      continue
    }

    if (!entry.travelItemId) continue
    if (entry.kind === 'move') {
      await prisma.itineraryItem.update({
        where: { id: entry.travelItemId },
        data: { travelDayId: day.id, startTime: startAt, endTime: endAt },
      })
      moved += 1
    } else {
      await prisma.itineraryItem.update({
        where: { id: entry.travelItemId },
        data: { title: (source.item.title || '待定').slice(0, 255), type, startTime: startAt, endTime: endAt, notes },
      })
      updated += 1
    }
  }
  return { added, updated, moved }
}
