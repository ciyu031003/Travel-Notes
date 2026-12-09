import { NextResponse } from 'next/server'
import { withAuth } from '@/lib/api/handler'
import { parseIdParam } from '@/lib/api/schemas/common'
import { spacePlanService } from '@/lib/modules/space/space-plan.service'
import { applyPlanTravelDiff, buildPlanTravelDiff } from '@/lib/modules/trips/plan-sync.service'
import { guardTravelWrite } from '@/lib/modules/travel/api-guard'
import { asApiErrorFromResponse } from '@/lib/api/schemas/common'

/**
 * 计划 → 记录 增量同步（V3 P2）
 * GET  /api/spaces/[id]/plans/[planId]/sync —— 返回差异（缺块/改时间/改天）
 * POST /api/spaces/[id]/plans/[planId]/sync —— 应用差异（只增/改/移，不删除）
 */
type Ctx = { params: Promise<{ id: string; planId: string }> }

async function resolveTravelId(username: string, userId: number | null, spaceId: number, planId: number): Promise<number | null> {
  const plan = await spacePlanService.getPlan(username, spaceId, planId)
  return plan.convertedTravelId ?? null
}

export const GET = withAuth(async (_request, ctx, routeContext) => {
  const { id, planId: rawPlanId } = await (routeContext as Ctx).params
  const spaceId = parseIdParam(id, '空间 ID')
  const planId = parseIdParam(rawPlanId, '计划 ID')
  try {
    const travelId = await resolveTravelId(ctx.username || '', ctx.userId ?? null, spaceId, planId)
    if (!travelId) return NextResponse.json({ error: '计划还没有转成旅行记录' }, { status: 400 })
    const diff = await buildPlanTravelDiff(planId, travelId)
    return NextResponse.json({ success: true, diff })
  } catch (error) {
    return NextResponse.json({ error: (error as Error)?.message || '读取差异失败' }, { status: 400 })
  }
})

export const POST = withAuth(async (request, ctx, routeContext) => {
  const { id, planId: rawPlanId } = await (routeContext as Ctx).params
  const spaceId = parseIdParam(id, '空间 ID')
  const planId = parseIdParam(rawPlanId, '计划 ID')
  try {
    const travelId = await resolveTravelId(ctx.username || '', ctx.userId ?? null, spaceId, planId)
    if (!travelId) return NextResponse.json({ error: '计划还没有转成旅行记录' }, { status: 400 })
    const guard = await guardTravelWrite(request, travelId)
    if (!guard.ok) throw await asApiErrorFromResponse(guard.response)
    const result = await applyPlanTravelDiff(planId, travelId)
    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    return NextResponse.json({ error: (error as Error)?.message || '同步失败' }, { status: 400 })
  }
})
