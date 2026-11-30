import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getMomentService } from '@/lib/container'
import { requireAuth } from '@/lib/auth-middleware'
import { ok, serverError, unauthorized, ApiError, errorResponse } from '@/lib/api-response'
import { parseBody, getRequestId } from '@/lib/api/handler'

export const dynamic = 'force-dynamic'

const CommentCreateSchema = z.object({
  content: z.string().trim().min(1, '留言不能为空').max(500, '留言最多 500 字'),
})

/** 留言列表（权限：能看到这条碎碎念的人都能看留言） */
export async function GET(
  request: NextRequest,
  routeContext: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await routeContext.params
    const momentId = Number(id)
    if (!Number.isFinite(momentId) || momentId <= 0) {
      return NextResponse.json({ error: '参数不合法' }, { status: 400 })
    }
    const { getCurrentUserId } = await import('@/lib/current-user')
    const userId = await getCurrentUserId()
    const comments = await getMomentService().listComments(momentId, userId)
    if (comments === null) {
      return NextResponse.json({ error: '碎碎念不存在或无权查看' }, { status: 404 })
    }
    return ok({ comments })
  } catch (error: any) {
    console.error('[GET /api/moments/[id]/comments] Error:', error?.message || error)
    return serverError()
  }
}

/** 新增留言（必须登录；可见性由 service 判定：公开内容任何登录用户可评论） */
export async function POST(
  request: NextRequest,
  routeContext: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(request)
  if (!auth.authenticated || !auth.username) return unauthorized()
  try {
    const { id } = await routeContext.params
    const momentId = Number(id)
    if (!Number.isFinite(momentId) || momentId <= 0) {
      return NextResponse.json({ error: '参数不合法' }, { status: 400 })
    }
    const body = await parseBody(request, CommentCreateSchema)
    try {
      const result = await getMomentService().addComment(
        momentId,
        auth.payload?.userId ?? null,
        auth.username,
        body.content,
      )
      return NextResponse.json({ success: true, id: result.id }, { status: 201 })
    } catch (error: any) {
      return NextResponse.json({ error: error?.message || '留言失败' }, { status: 403 })
    }
  } catch (error: any) {
    if (error instanceof ApiError) return errorResponse(error, getRequestId(request))
    console.error('[POST /api/moments/[id]/comments] Error:', error?.message || error)
    return serverError()
  }
}
