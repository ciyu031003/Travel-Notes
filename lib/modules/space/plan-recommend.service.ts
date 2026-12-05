import { prisma } from '@/lib/db'
import { mapRecommendRows, type RecommendRow, type RecommendedPlan } from './plan-recommend'

/**
 * 公开行程推荐：按目的地关键字找「旅行圈里别人公开过的同地旅行」，返回可导入的行程骨架。
 * 只读公开内容；不做缓存（协议 3.5）；查询上限固定，避免全表扫描。
 */
export async function recommendPublicPlans(params: {
  destination: string
  days?: number | null
  limit?: number
  excludeUserId?: number | null
}): Promise<RecommendedPlan[]> {
  const keyword = params.destination.trim().slice(0, 40)
  if (keyword.length < 2) return []

  const rows = await prisma.travel.findMany({
    where: {
      OR: [{ isPublic: true }, { visibility: 'PUBLIC' }],
      location: { contains: keyword },
      ...(params.excludeUserId ? { ownerId: { not: params.excludeUserId } } : {}),
      days: { some: {} },
    } as never,
    orderBy: { updatedAt: 'desc' },
    take: 30,
    select: {
      id: true,
      slug: true,
      title: true,
      location: true,
      startDate: true,
      endDate: true,
      owner: { select: { username: true, nickname: true } },
      days: {
        orderBy: { sortOrder: 'asc' },
        take: 15,
        select: {
          sortOrder: true,
          title: true,
          itineraryItems: {
            orderBy: { sortOrder: 'asc' },
            take: 15,
            select: { title: true, type: true, location: { select: { name: true, latitude: true, longitude: true } } },
          },
        },
      },
    },
  })

  return mapRecommendRows(rows as unknown as RecommendRow[], {
    keyword,
    days: params.days ?? null,
    limit: params.limit ?? 3,
    // 刻意不给缺坐标的行程项塞「城市中心」：多个地点会叠成同一个点，导入后地图上只剩一个标记。
    // 只有真实坐标才进地图；纯文本项照常展示在推荐卡片的地点数里。
    fallbackCenter: null,
  })
}