import { NextResponse } from 'next/server'
import { getCurrentUserId } from '@/lib/current-user'
import { prisma } from '@/lib/db'
import { aggregateCheckins } from '@/lib/travel/checkins'

export const dynamic = 'force-dynamic'

/**
 * 我的「打卡足迹」（跨旅行叠加）
 * ============================================================================
 * 由用户**已完成**旅行里的 places（地图标记）并集而来（见 lib/travel/checkins 的口径说明）：
 *  · 与旅行记录强一致：删旅行 → 打卡随之消失，不会留下幽灵足迹；
 *  · 新建旅行只会叠加，旧打卡不消失；
 *  · 同地点多次去 → count ×N，并按次数/最近日期排序。
 */
export async function GET() {
  const userId = await getCurrentUserId()
  if (!userId) return NextResponse.json({ error: '请先登录' }, { status: 401 })

  const travels = await prisma.travel.findMany({
    where: { ownerId: userId, status: 'COMPLETED' },
    select: { id: true, title: true, slug: true, places: true, endDate: true, confirmedAt: true, updatedAt: true },
    orderBy: { updatedAt: 'desc' },
    take: 200,
  })

  const checks = aggregateCheckins(
    travels.map((travel) => ({
      id: travel.id,
      title: travel.title,
      slug: travel.slug,
      places: travel.places,
      visitedAt: travel.confirmedAt ?? travel.endDate ?? travel.updatedAt,
    })),
  )

  return NextResponse.json({
    checks,
    total: checks.length,
    travelCount: travels.length,
    located: checks.filter((item) => item.lat != null && item.lng != null).length,
  })
}
