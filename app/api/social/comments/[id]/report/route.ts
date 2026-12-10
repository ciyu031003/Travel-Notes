import { NextRequest } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { reportPost } from '@/lib/modules/social/social.service'
import { ok, unauthorized, ApiError } from '@/lib/api-response'
import { withAuth, parseBody } from '@/lib/api/handler'

export const dynamic = 'force-dynamic'

const ReportCommentSchema = z.object({
  reason: z.string().trim().min(1, '请选择举报原因').max(180),
})

/**
 * 举报评论（App Store 1.2 UGC 要求）。
 *
 * 复用 Report 表（postId + reporterId 唯一）：评论举报写入所属帖子的 postId，
 * 并在 reason 前加「评论#id」前缀，后台审核能定位到具体评论；
 * 不新增表，避免为 P0 引入一次 schema 迁移。
 */
export const POST = withAuth(async (request: NextRequest, ctx, routeContext) => {
  if (!ctx.userId) return unauthorized()
  const { id: rawId } = await (routeContext as { params: Promise<{ id: string }> }).params
  const id = Number(rawId)
  if (!Number.isInteger(id) || id <= 0) throw new ApiError('INVALID_ID', '评论不存在', 400)
  const body = await parseBody(request, ReportCommentSchema)
  const comment = await prisma.comment.findUnique({ where: { id }, select: { id: true, postId: true } })
  if (!comment) throw new ApiError('NOT_FOUND', '评论不存在或已删除', 404)
  await reportPost(comment.postId, ctx.userId, '评论#' + comment.id + '：' + body.reason)
  return ok({ reported: true })
})
