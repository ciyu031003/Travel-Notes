import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withAuth, parseBody } from '@/lib/api/handler'
import { ApiError } from '@/lib/api-response'
import { deletePushSubscription, savePushSubscription } from '@/lib/modules/trips/push.service'

const SubscribeSchema = z.object({
  endpoint: z.string().url().max(500),
  keys: z.object({
    p256dh: z.string().min(20).max(255),
    auth: z.string().min(8).max(64),
  }),
})

const UnsubscribeSchema = z.object({ endpoint: z.string().max(500) })

/** POST /api/push/subscribe：保存 Web Push 订阅 */
export const POST = withAuth(async (request, ctx) => {
  if (!ctx.userId) throw new ApiError('UNAUTHORIZED', '未授权', 401)
  const body = await parseBody(request, SubscribeSchema)
  const ok = await savePushSubscription({
    userId: ctx.userId,
    endpoint: body.endpoint,
    p256dh: body.keys.p256dh,
    auth: body.keys.auth,
    userAgent: request.headers.get('user-agent'),
  })
  if (!ok) throw new ApiError('INVALID_SUBSCRIPTION', '推送订阅不合法', 400)
  return NextResponse.json({ success: true })
})

/** DELETE /api/push/subscribe：取消订阅 */
export const DELETE = withAuth(async (request, ctx) => {
  if (!ctx.userId) throw new ApiError('UNAUTHORIZED', '未授权', 401)
  const body = await parseBody(request, UnsubscribeSchema)
  await deletePushSubscription(ctx.userId, body.endpoint)
  return NextResponse.json({ success: true })
})
