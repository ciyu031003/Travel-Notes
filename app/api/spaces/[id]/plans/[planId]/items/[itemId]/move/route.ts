import { NextResponse } from 'next/server'
import { withAuth, parseBody } from '@/lib/api/handler'
import { parseIdParam } from '@/lib/api/schemas/common'
import { MovePlanItemSchema } from '@/lib/api/schemas/space-plan-item'
import { spacePlanCollabService } from '@/lib/modules/space/space-plan-collab.service'
import { planWriteError } from '../../../../_errors'

/**
 * POST /api/spaces/[id]/plans/[planId]/items/[itemId]/move —— 跨天/排序（body: { dayId, sortOrder? }）
 *
 * 语义：把块移到目标天，并把目标天（与原天）的 sortOrder 重新编号成 0..n-1；
 * 只有真正受影响的块 version 才 +1（被移动的块必 +1；同天其余块仅在序号变化时 +1）。
 * 响应额外返回 days（源天/目标天最新行），客户端据此校正本地 Y.Doc。
 */
type Ctx = { params: Promise<{ id: string; planId: string; itemId: string }> }

export const POST = withAuth(async (request, ctx, routeContext) => {
  const { id, planId: rawPlanId, itemId: rawItemId } = await (routeContext as Ctx).params
  const spaceId = parseIdParam(id, '空间 ID')
  const planId = parseIdParam(rawPlanId, '计划 ID')
  const itemId = parseIdParam(rawItemId, '块 ID')
  const body = await parseBody(request, MovePlanItemSchema)
  try {
    const result = await spacePlanCollabService.moveItem(
      { username: ctx.username || '', userId: ctx.userId ?? null },
      spaceId,
      planId,
      itemId,
      body,
    )
    // days：源天 + 目标天的最新行（含块的新 sortOrder/version）——客户端 store 拿到后
    // 一次性把本地 Y.Doc 的顺序校正到与服务端一致，不必等下一次 materialize 才发现错位。
    return NextResponse.json({ success: true, item: result.item, eventId: result.eventId, days: result.days })
  } catch (error) {
    return planWriteError(error, '移动行程块失败')
  }
})
