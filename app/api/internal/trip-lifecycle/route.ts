import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'crypto'
import { runTripLifecycle } from '@/lib/modules/trips/trip-lifecycle.service'

/**
 * 行程生命周期 cron 入口（V3 P0）
 * ============================================================================
 * 服务器 crontab 每 5–10 分钟调用：
 *   curl -X POST -H "x-trip-secret: $TRIP_CRON_SECRET" https://.../api/internal/trip-lifecycle
 *
 * 安全：
 *  · 不走 cookie 鉴权，只用 x-trip-secret 常量时间比较；
 *  · 未配置 TRIP_CRON_SECRET 时直接 503，避免裸奔；
 *  · middleware 只放行这一个精确路径（见 lib/public-paths.ts）。
 */
export const dynamic = 'force-dynamic'

function secretValid(header: string | null): boolean {
  const expected = process.env.TRIP_CRON_SECRET
  if (!expected) return false
  const value = header || ''
  const a = Buffer.from(value)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  try {
    return timingSafeEqual(a, b)
  } catch {
    return false
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  if (!process.env.TRIP_CRON_SECRET) {
    return NextResponse.json({ ok: false, error: '未配置 TRIP_CRON_SECRET' }, { status: 503 })
  }
  if (!secretValid(request.headers.get('x-trip-secret'))) {
    return NextResponse.json({ ok: false, error: '无效的行程任务密钥' }, { status: 401 })
  }
  try {
    const result = await runTripLifecycle(new Date())
    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: (error as Error)?.message || '行程任务执行失败' },
      { status: 500 },
    )
  }
}

export async function GET(): Promise<NextResponse> {
  return NextResponse.json({ ok: false, error: '请使用 POST' }, { status: 405 })
}
