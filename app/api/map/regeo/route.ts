import { NextResponse } from 'next/server'
import { getCurrentUser } from '@/lib/current-user'
import { getClientIp } from '@/lib/request-utils'
import { rateLimitShared } from '@/lib/infrastructure/rate-limit-factory'
import { AmapWebError, isAmapWebEnabled, reverseGeocode } from '@/lib/map/amap-web'

export const dynamic = 'force-dynamic'

const WINDOW_MS = 60 * 1000
const LIMIT = 20

/**
 * 逆地理代理（P2）：GET /api/map/regeo?lat=25.6&lng=100.2
 * 同 search：Key 不出服务端、不缓存、未启用时 503 降级、按用户限流。
 */
export async function GET(request: Request) {
  if (!isAmapWebEnabled()) {
    return NextResponse.json(
      { result: null, degraded: true, reason: '逆地理未启用' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  const user = await getCurrentUser().catch(() => null)
  const who = user?.username || getClientIp(request as never) || 'anon'
  const limit = await rateLimitShared({ prefix: 'map:regeo', key: who, limit: LIMIT, windowMs: WINDOW_MS })
  if (!limit.ok) {
    return NextResponse.json(
      { result: null, degraded: true, reason: '请求太快了，稍后再试', retryAfterSeconds: limit.retryAfterSeconds },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds || 30), 'Cache-Control': 'no-store' } },
    )
  }

  const url = new URL(request.url)
  const lat = Number(url.searchParams.get('lat'))
  const lng = Number(url.searchParams.get('lng'))
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return NextResponse.json(
      { result: null, degraded: false, reason: '坐标不合法' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  try {
    const result = await reverseGeocode({ lat, lng })
    return NextResponse.json(
      { result, degraded: false, provider: 'amap' },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    const status = error instanceof AmapWebError ? (error as AmapWebError).httpStatus : 502
    const reason = error instanceof Error ? error.message : '逆地理失败'
    return NextResponse.json(
      { result: null, degraded: true, reason },
      { status, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}
