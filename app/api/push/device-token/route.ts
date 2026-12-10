import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withAuth, parseBody } from '@/lib/api/handler'
import { ApiError } from '@/lib/api-response'
import { deleteDevicePushToken, saveDevicePushToken } from '@/lib/modules/trips/fcm.service'

const DeviceTokenSchema = z.object({
  token: z.string().min(20).max(512),
  platform: z.enum(['android', 'ios']).optional(),
})

/** POST /api/push/device-token：登记原生 FCM/APNs token（由 Capacitor Push 插件获取） */
export const POST = withAuth(async (request, ctx) => {
  if (!ctx.userId) throw new ApiError('UNAUTHORIZED', '未授权', 401)
  const body = await parseBody(request, DeviceTokenSchema)
  const ok = await saveDevicePushToken({
    userId: ctx.userId,
    token: body.token,
    platform: body.platform,
    userAgent: request.headers.get('user-agent'),
  })
  if (!ok) throw new ApiError('INVALID_TOKEN', '设备 token 不合法', 400)
  return NextResponse.json({ success: true })
})

/** DELETE /api/push/device-token：退出登录/关闭推送时移除 */
export const DELETE = withAuth(async (request, ctx) => {
  if (!ctx.userId) throw new ApiError('UNAUTHORIZED', '未授权', 401)
  const body = await parseBody(request, z.object({ token: z.string().max(512) }))
  await deleteDevicePushToken(ctx.userId, body.token)
  return NextResponse.json({ success: true })
})
