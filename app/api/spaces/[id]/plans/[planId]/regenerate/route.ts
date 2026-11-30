import { NextResponse } from 'next/server'
import { withAuth } from '@/lib/api/handler'
import { parseIdParam } from '@/lib/api/schemas/common'
import { spacePlanCollabService } from '@/lib/modules/space/space-plan-collab.service'
import { planWriteError } from '../../_errors'

/**
 * POST /api/spaces/[id]/plans/[planId]/regenerate —— 旧计划「生成日程骨架」（OWNER/MEMBER）。
 *
 * 背景：P1a 之前创建的计划只有标题/日期/清单，没有 days/items，详情页是空的。
 * 这里按计划的 startDate/endDate + planMeta 调用**同一个** plan-engine 生成骨架，
 * 规则是**只补空**：
 *   · 已经排好的天（有块）不覆盖 —— 只在返回里报 skippedDays；
 *   · 空天补块、补空的天标题/主题/简介；缺失的天按日期新建；
 *   · 连日期都没有 → 400「请先补日期」（前端同时禁用按钮并给一句提示）。
 *
 * body：无（可选空 JSON）。返回 days/items（与详情接口同构）+ 本次补了几天的计数，
 * 前端拿到后直接刷新 store 即可，不用再拉一次详情。
 */
type Ctx = { params: Promise<{ id: string; planId: string }> }

export const POST = withAuth(async (_request, ctx, routeContext) => {
  const { id, planId: rawPlanId } = await (routeContext as Ctx).params
  const spaceId = parseIdParam(id, '空间 ID')
  const planId = parseIdParam(rawPlanId, '计划 ID')
  try {
    const result = await spacePlanCollabService.regenerateSkeleton(
      { username: ctx.username || '', userId: ctx.userId ?? null },
      spaceId,
      planId,
    )
    return NextResponse.json({
      success: true,
      plan: result.plan,
      days: result.days,
      items: result.items,
      createdDays: result.createdDays,
      filledDays: result.filledDays,
      skippedDays: result.skippedDays,
      createdItems: result.createdItems,
      // 计划区间超过引擎单次上限（30 天）时只生成了前 30 天
      truncated: result.truncated,
      lastEventId: result.lastEventId,
    })
  } catch (error) {
    return planWriteError(error, '生成日程骨架失败')
  }
})
