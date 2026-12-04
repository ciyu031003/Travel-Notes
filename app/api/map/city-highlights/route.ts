import { NextResponse } from 'next/server'
import { getCurrentUser } from '@/lib/current-user'
import { getClientIp } from '@/lib/request-utils'
import { rateLimitShared } from '@/lib/infrastructure/rate-limit-factory'
import { AmapWebError, fetchCityHighlights, isAmapWebEnabled } from '@/lib/map/amap-web'
import { mergeAttractions, summarizeAttractions, toAttraction } from '@/lib/map/city-highlights'

export const dynamic = 'force-dynamic'

/** 城市景点接口：每分钟 20 次/用户（一次选城 2 次上游调用，别让用户连点烧配额） */
const WINDOW_MS = 60 * 1000
const LIMIT = 20

/**
 * GET /api/map/city-highlights?city=大理
 * ============================================================================
 * 返回：城市中心 + 著名景点（5A / 游乐园 / 其他景点，已裁剪字段）。
 *  · Web 服务 Key 只在服务端；不落盘缓存（协议 3.5）；
 *  · 未配置 Key / 总开关关闭 → 503 + degraded，前端退回离线示意图；
 *  · 分类规则在 lib/map/city-highlights（纯函数，单测覆盖）；
 *  · 一次选城 = district 1 次 + place 1 次，失败时中心可空（前端用本地城市表兜底）。
 */
export async function GET(request: Request) {
  if (!isAmapWebEnabled()) {
    return NextResponse.json(
      { city: '', center: null, attractions: [], counts: { fiveA: 0, themePark: 0, scenic: 0 }, degraded: true, reason: '城市景点未启用' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  const url = new URL(request.url)
  const city = (url.searchParams.get('city') || '').trim()
  if (!city) {
    return NextResponse.json({ error: '缺少城市名' }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  }
  if (city.length > 30) {
    return NextResponse.json({ error: '城市名过长' }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  }

  const user = await getCurrentUser().catch(() => null)
  const who = user?.username || getClientIp(request as never) || 'anon'
  const limit = await rateLimitShared({ prefix: 'map:city-highlights', key: who, limit: LIMIT, windowMs: WINDOW_MS })
  if (!limit.ok) {
    return NextResponse.json(
      { city, center: null, attractions: [], counts: { fiveA: 0, themePark: 0, scenic: 0 }, degraded: true, reason: '太快了，稍后再试', retryAfterSeconds: limit.retryAfterSeconds },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds || 30), 'Cache-Control': 'no-store' } },
    )
  }

  try {
    const raw = await fetchCityHighlights(city)
    const attractions = mergeAttractions(
      raw.attractions.map((item) => toAttraction(item)).filter((item): item is NonNullable<typeof item> => item !== null),
    )
    return NextResponse.json(
      {
        city: raw.city,
        center: raw.center,
        bounds: raw.bounds,
        attractions,
        counts: summarizeAttractions(attractions),
        degraded: false,
        provider: 'amap',
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    const status = error instanceof AmapWebError ? error.httpStatus : 502
    const reason = error instanceof Error ? error.message : '城市景点获取失败'
    return NextResponse.json(
      { city, center: null, attractions: [], counts: { fiveA: 0, themePark: 0, scenic: 0 }, degraded: true, reason },
      { status, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}