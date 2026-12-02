import { NextResponse } from 'next/server'
import { getCurrentUser } from '@/lib/current-user'
import { getClientIp } from '@/lib/request-utils'
import { rateLimitShared } from '@/lib/infrastructure/rate-limit-factory'
import { AmapWebError, isAmapWebEnabled, searchPlaces } from '@/lib/map/amap-web'

export const dynamic = 'force-dynamic'

/** 检索配额：每分钟 20 次/用户（月度总量由控制台与客户端预算守卫共同兜底） */
const WINDOW_MS = 60 * 1000
const LIMIT = 20

/**
 * 地图地点检索代理（P2）
 * ============================================================================
 * GET /api/map/search?q=洱海&city=大理        —— 关键字搜索（q 至少 2 字）
 * GET /api/map/search?lat=25.6&lng=100.2&types=110000  —— 周边搜索（默认风景名胜）
 *
 * 设计（方案 v2 §3 D2 / §4.2）：
 *  · Web 服务 Key 只在服务端使用；前端拿不到 key；
 *  · 不做任何缓存（协议 3.5 禁止存储/缓存服务数据）；
 *  · 未配置 key / 总开关关闭时返回 503 + degraded，前端切本地城市表；
 *  · 按用户限流，超限 429（前端提示并降级，不弹错误）。
 */
export async function GET(request: Request) {
  if (!isAmapWebEnabled()) {
    return NextResponse.json(
      { items: [], degraded: true, reason: '地图检索未启用' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  const user = await getCurrentUser().catch(() => null)
  const who = user?.username || getClientIp(request as never) || 'anon'
  const limit = await rateLimitShared({ prefix: 'map:search', key: who, limit: LIMIT, windowMs: WINDOW_MS })
  if (!limit.ok) {
    return NextResponse.json(
      { items: [], degraded: true, reason: '检索太快了，稍后再试', retryAfterSeconds: limit.retryAfterSeconds },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds || 30), 'Cache-Control': 'no-store' } },
    )
  }

  const url = new URL(request.url)
  const q = (url.searchParams.get('q') || '').trim()
  const city = (url.searchParams.get('city') || '').trim() || undefined
  const types = (url.searchParams.get('types') || '').trim() || undefined
  const latRaw = url.searchParams.get('lat')
  const lngRaw = url.searchParams.get('lng')
  const lat = latRaw === null ? Number.NaN : Number(latRaw)
  const lng = lngRaw === null ? Number.NaN : Number(lngRaw)
  const hasCenter = Number.isFinite(lat) && Number.isFinite(lng)

  if (!hasCenter && q.length < 2) {
    return NextResponse.json(
      { items: [], degraded: false, reason: '请至少输入 2 个字' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  try {
    const items = await searchPlaces({
      keywords: hasCenter ? undefined : q,
      city: hasCenter ? undefined : city,
      center: hasCenter ? { lat, lng } : undefined,
      types,
      limit: 10,
    })
    return NextResponse.json(
      { items, degraded: false, provider: 'amap' },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    const isAmapError = error instanceof AmapWebError
    const status = isAmapError ? (error as AmapWebError).httpStatus : 502
    const reason = error instanceof Error ? error.message : '检索失败'
    return NextResponse.json(
      { items: [], degraded: true, reason },
      { status, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}
