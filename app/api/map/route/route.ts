import { NextResponse } from 'next/server'
import { getCurrentUser } from '@/lib/current-user'
import { getClientIp } from '@/lib/request-utils'
import { rateLimitShared } from '@/lib/infrastructure/rate-limit-factory'
import { AmapWebError, fetchDrivingRoute, isAmapWebEnabled } from '@/lib/map/amap-web'

export const dynamic = 'force-dynamic'

const WINDOW_MS = 60 * 1000
const LIMIT = 20
const MAX_LEGS = 4

/**
 * 路径规划代理：POST /api/map/route
 * body: { legs: [{ from: {lat,lng}, to: {lat,lng} }, ...] }（最多 4 段，避免一次点击放大配额）
 *
 * 为什么放服务端：Web 服务 Key 不出服务端、按用户限流、不缓存（协议 3.5）；
 * 前端拿到的是「距离/耗时/抽稀后的路线点」，足够画线与展示。
 * 单段失败不影响其它段：该段返回 null，前端回退到直线估算（绝不展示半截数据）。
 */
export async function POST(request: Request) {
  if (!isAmapWebEnabled()) {
    return NextResponse.json(
      { legs: [], degraded: true, reason: '路径规划未启用' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  const user = await getCurrentUser().catch(() => null)
  const who = user?.username || getClientIp(request as never) || 'anon'
  const limit = await rateLimitShared({ prefix: 'map:route', key: who, limit: LIMIT, windowMs: WINDOW_MS })
  if (!limit.ok) {
    return NextResponse.json(
      { legs: [], degraded: true, reason: '请求太快了，稍后再试', retryAfterSeconds: limit.retryAfterSeconds },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds || 30), 'Cache-Control': 'no-store' } },
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ legs: [], degraded: false, reason: '请求格式错误' }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  }

  const rawLegs = (body as { legs?: unknown } | null)?.legs
  if (!Array.isArray(rawLegs) || rawLegs.length === 0 || rawLegs.length > MAX_LEGS) {
    return NextResponse.json(
      { legs: [], degraded: false, reason: '路线段数不合法' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  const isPoint = (value: unknown): value is { lat: number; lng: number } => {
    const point = value as { lat?: unknown; lng?: unknown } | null
    const lat = Number(point?.lat)
    const lng = Number(point?.lng)
    return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
  }

  const legs: Array<{ km: number; minutes: number; path: Array<{ lat: number; lng: number }> } | null> = []
  let degraded = false
  let lastReason = ''
  for (const item of rawLegs) {
    const leg = item as { from?: unknown; to?: unknown } | null
    if (!isPoint(leg?.from) || !isPoint(leg?.to)) {
      legs.push(null)
      degraded = true
      lastReason = '坐标不合法'
      continue
    }
    try {
      legs.push(await fetchDrivingRoute(leg.from, leg.to))
    } catch (error) {
      legs.push(null)
      degraded = true
      lastReason = error instanceof AmapWebError ? error.message : '路径规划失败'
    }
  }

  return NextResponse.json(
    { legs, degraded, reason: lastReason || undefined, provider: 'amap' },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
