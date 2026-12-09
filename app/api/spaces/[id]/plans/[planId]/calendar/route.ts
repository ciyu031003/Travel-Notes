import { NextResponse } from 'next/server'
import { withAuth } from '@/lib/api/handler'
import { parseIdParam } from '@/lib/api/schemas/common'
import { spacePlanCollabService } from '@/lib/modules/space/space-plan-collab.service'
import { buildPlanIcs, type IcsPlanDay } from '@/lib/modules/trips/ics'
import { planApiError } from '../../_errors'

/**
 * GET /api/spaces/[id]/plans/[planId]/calendar
 * 导出 ICS：每天一个全天事件，描述带当天行程块。
 */
type Ctx = { params: Promise<{ id: string; planId: string }> }

export const GET = withAuth(async (_request, ctx, routeContext) => {
  const { id, planId: rawPlanId } = await (routeContext as Ctx).params
  const spaceId = parseIdParam(id, '空间 ID')
  const planId = parseIdParam(rawPlanId, '计划 ID')
  try {
    const detail = await spacePlanCollabService.getPlanDetail(
      { username: ctx.username || '', userId: ctx.userId ?? null },
      spaceId,
      planId,
    )
    const days: IcsPlanDay[] = (detail.days || []).map((day) => ({
      id: day.id,
      date: day.date,
      title: day.title,
      summary: day.summary,
      items: (day.items || []).map((item) => ({
        title: item.title,
        place: item.place,
        startAt: item.startAt,
        endAt: item.endAt,
      })),
    }))
    const ics = buildPlanIcs({
      id: detail.plan.id,
      title: detail.plan.title,
      destination: detail.plan.destination,
      startDate: detail.plan.startDate,
      endDate: detail.plan.endDate,
      days,
    })
    return new NextResponse(ics, {
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': 'attachment; filename="trip-plan-' + detail.plan.id + '.ics"',
        'Cache-Control': 'no-store',
      },
    })
  } catch (error) {
    return planApiError(error, '导出日历失败')
  }
})
