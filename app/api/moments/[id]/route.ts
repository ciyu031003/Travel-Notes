import { NextResponse } from 'next/server'
import { getMomentService } from '@/lib/container'
import { ok, serverError } from '@/lib/api-response'
import { applyCacheControl } from '@/lib/http-cache'

export const dynamic = 'force-dynamic'

/**
 * 碎碎念详情（2026-12-01）。
 *
 * 静态壳 + query 参数（/moments/detail?id=1）只负责页面；数据走这里。
 * 可见性与列表同源（repository.momentVisibilityWhere）：
 *  · 公开 → 任何登录用户/游客；
 *  · 空间 → 仅该空间 ACTIVE 成员（跨用户可见）；
 *  · 其余 → 仅作者。
 * 不可见与不存在都返回 404（不泄露「存在但你看不到」）。
 */
export async function GET(
  request: Request,
  routeContext: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await routeContext.params
    const numericId = Number(id)
    if (!Number.isFinite(numericId) || numericId <= 0) {
      return NextResponse.json({ error: '参数不合法' }, { status: 400 })
    }
    const { getCurrentUserId } = await import('@/lib/current-user')
    const userId = await getCurrentUserId()
    const moment = await getMomentService().getMomentDetail(numericId, userId)
    if (!moment) return NextResponse.json({ error: '碎碎念不存在或无权查看' }, { status: 404 })
    const res = ok({ moment })
    return applyCacheControl(res, 'user', !!userId)
  } catch (error: any) {
    console.error('[GET /api/moments/[id]] Error:', error?.message || error)
    return serverError()
  }
}
