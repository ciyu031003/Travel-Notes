import { NextResponse } from 'next/server'
import { getCurrentUser } from '@/lib/current-user'
import { rateLimitShared } from '@/lib/infrastructure/rate-limit-factory'
import { recommendPublicPlans } from '@/lib/modules/space/plan-recommend.service'

export const dynamic = 'force-dynamic'

const WINDOW_MS = 60 * 1000
const LIMIT = 40

/**
 * 旅行计划推荐：GET /api/plans/recommend?destination=大理&days=3
 * 来源是「旅行圈里别人公开过的同地旅行」，只读公开内容、不缓存。
 * 未登录 / 参数不足 / 查询失败一律返回空列表 + 人话说明（不弹错误、不挡创建计划）。
 */
export async function GET(request: Request) {
  const user = await getCurrentUser().catch(() => null)
  if (!user) {
    return NextResponse.json({ items: [], degraded: true, reason: '登录后可查看其他人的行程推荐' }, { headers: { 'Cache-Control': 'no-store' } })
  }

  const limit = await rateLimitShared({ prefix: 'plans:recommend', key: user.username || String(user.id), limit: LIMIT, windowMs: WINDOW_MS })
  if (!limit.ok) {
    return NextResponse.json(
      { items: [], degraded: true, reason: '请求太快了，稍后再试' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds || 30), 'Cache-Control': 'no-store' } },
    )
  }

  const url = new URL(request.url)
  const destination = (url.searchParams.get('destination') || '').trim()
  const daysRaw = Number(url.searchParams.get('days'))
  const days = Number.isFinite(daysRaw) && daysRaw > 0 && daysRaw <= 60 ? Math.round(daysRaw) : null
  const budgetRaw = Number(url.searchParams.get('budget'))
  const budget = Number.isFinite(budgetRaw) && budgetRaw > 0 && budgetRaw <= 10_000_000 ? budgetRaw : null
  if (destination.length < 2) {
    return NextResponse.json({ items: [], degraded: false, reason: '输入目的地后推荐' }, { headers: { 'Cache-Control': 'no-store' } })
  }

  try {
    const items = await recommendPublicPlans({ destination, days, budget, limit: 3, excludeUserId: user.id })
    return NextResponse.json({ items, degraded: false }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ items: [], degraded: true, reason: '推荐暂时不可用' }, { headers: { 'Cache-Control': 'no-store' } })
  }
}