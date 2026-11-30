import { NextResponse } from 'next/server'
import { withAuth } from '@/lib/api/handler'
import { ApiError } from '@/lib/api-response'
import { parseIdParam } from '@/lib/api/schemas/common'
import {
  PLAN_MEDIA_MAX_BYTES,
  PLAN_MEDIA_MAX_FILES,
  uploadPlanItemMedia,
} from '@/lib/modules/space/plan-media.service'
import { planApiError } from '../../_errors'

export const dynamic = 'force-dynamic'

/**
 * Next 16 的 proxy（本项目 proxy.ts 覆盖全部路由）会把请求体缓冲一份供多次读取，
 * 缓冲上限默认 10MB（experimental.proxyClientMaxBodySize）。超过上限时 multipart
 * 解析会失败，客户端只会看到「格式无效」，所以这里先看 Content-Length 把「太大」认出来，
 * 给一句明确的话（>12MB = 超过本接口上限；10–12MB = 超过当前部署的平台缓冲上限）。
 */
const PROXY_BUFFER_LIMIT = 10 * 1024 * 1024
/** multipart 的分隔符/头部开销余量 */
const MULTIPART_OVERHEAD = 64 * 1024

function declaredLength(request: Request): number {
  const raw = Number(request.headers.get('content-length') || 0)
  return Number.isFinite(raw) && raw > 0 ? raw : 0
}

/**
 * POST /api/spaces/[id]/plans/[planId]/media —— 计划块级照片上传（multipart，字段名 `files`）。
 *
 * 权限：空间 OWNER/MEMBER（VIEWER 只读 → 403）。
 * 限制：单文件 ≤12MB、单次 ≤9 张，仅 JPEG/PNG/WebP（Magic Number 校验，重编码去 EXIF）。
 * 归属：Media.spaceId = 当前空间、visibility = SPACE，不挂 memoryId（照片属于行程块）。
 * 返回：{ success, mediaId, url }（单张便捷字段）+ mediaIds/media（批量），
 *       前端把 mediaIds 追加进 mediaIds 后走 PATCH /items/[itemId] 完成关联。
 */
type Ctx = { params: Promise<{ id: string; planId: string }> }

export const POST = withAuth(async (request, ctx, routeContext) => {
  const { id, planId: rawPlanId } = await (routeContext as Ctx).params
  const spaceId = parseIdParam(id, '空间 ID')
  const planId = parseIdParam(rawPlanId, '计划 ID')

  const contentLength = declaredLength(request)
  if (contentLength > PLAN_MEDIA_MAX_BYTES + MULTIPART_OVERHEAD) {
    throw new ApiError('PAYLOAD_TOO_LARGE', `图片不能超过 ${Math.round(PLAN_MEDIA_MAX_BYTES / 1024 / 1024)}MB`, 413)
  }

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    if (contentLength > PROXY_BUFFER_LIMIT) {
      throw new ApiError(
        'PAYLOAD_TOO_LARGE',
        '图片太大：当前部署的单次上传缓冲上限约 10MB，请压缩后再传',
        413,
      )
    }
    throw new ApiError('INVALID_FORM', '请求格式无效：请用 multipart/form-data 上传图片', 400)
  }
  const files = form.getAll('files').filter((file): file is File => file instanceof File)
  if (files.length === 0) {
    throw new ApiError('NO_FILES', '请至少选择一张图片', 400)
  }

  try {
    const result = await uploadPlanItemMedia(
      { username: ctx.username || '', userId: ctx.userId ?? null },
      spaceId,
      planId,
      files,
    )
    const first = result.media[0]
    return NextResponse.json(
      {
        success: true,
        // 单张便捷字段（上传入口一次就是一张时前端直接用）
        mediaId: first.mediaId,
        url: first.url,
        mediaIds: result.media.map((item) => item.mediaId),
        media: result.media,
        failed: result.failed.length,
        limits: { maxBytes: PLAN_MEDIA_MAX_BYTES, maxFiles: PLAN_MEDIA_MAX_FILES },
      },
      { status: 201 },
    )
  } catch (error) {
    return planApiError(error, '上传照片失败')
  }
})
