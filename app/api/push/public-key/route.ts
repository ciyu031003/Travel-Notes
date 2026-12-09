import { NextResponse } from 'next/server'
import { withAuth } from '@/lib/api/handler'
import { publicVapidKey } from '@/lib/modules/trips/push.service'

export const dynamic = 'force-dynamic'

/** GET /api/push/public-key：前端订阅前取 VAPID 公钥；未配置返回 null */
export const GET = withAuth(async () => {
  return NextResponse.json({ publicKey: publicVapidKey() })
})
