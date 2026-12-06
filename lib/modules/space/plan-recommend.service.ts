import { prisma } from '@/lib/db'
import { mapPlanRecommendRows, mapRecommendRows, type RecommendPlanRow, type RecommendRow, type RecommendedPlan } from './plan-recommend'

/**
 * 公开行程推荐：按目的地关键字找「旅行圈里别人公开过的同地旅行」，返回可导入的行程骨架。
 * 只读公开内容；不做缓存（协议 3.5）；查询上限固定，避免全表扫描。
 */
export async function recommendPublicPlans(params: {
  destination: string
  days?: number | null
  limit?: number
  excludeUserId?: number | null
  /** 用户预算（元）：用于「预算接近度」加权 */
  budget?: number | null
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
      importedCount: true,
      budget: true,
      days: {
        orderBy: { sortOrder: 'asc' },
        take: 15,
        select: {
          sortOrder: true,
          title: true,
          itineraryItems: {
            orderBy: { sortOrder: 'asc' },
            take: 15,
            select: {
              title: true,
              type: true,
              startTime: true,
              endTime: true,
              location: { select: { name: true, latitude: true, longitude: true } },
            },
          },
        },
      },
    },
  })

  // 第二个来源：**公开的空间计划**（visibility=PUBLIC）。这是用户自己勾选公开后进入推荐库的，
  // 与旅行圈公开旅行同构：只读、不缓存、不含私人信息。
  const planRows = await prisma.spaceTravelPlan.findMany({
    where: { visibility: 'PUBLIC', destination: { contains: keyword } } as never,
    orderBy: { updatedAt: 'desc' },
    take: 30,
    select: {
      id: true,
      title: true,
      destination: true,
      createdBy: true,
      importedCount: true,
      budget: true,
      days: {
        orderBy: { sortOrder: 'asc' },
        take: 15,
        select: {
          sortOrder: true,
          title: true,
          items: {
            orderBy: { sortOrder: 'asc' },
            take: 15,
            select: { title: true, kind: true, place: true, lat: true, lng: true, startAt: true, endAt: true },
          },
        },
      },
    },
  })

  const travelPlans = mapRecommendRows(rows as unknown as RecommendRow[], {
    keyword,
    days: params.days ?? null,
    limit: 6,
    // 刻意不给缺坐标的行程项塞「城市中心」：多个地点会叠成同一个点，导入后地图上只剩一个标记。
    // 只有真实坐标才进地图；纯文本项照常展示在推荐卡片的地点数里。
    fallbackCenter: null,
    userBudget: params.budget ?? null,
  })
  const spacePlans = mapPlanRecommendRows(planRows as unknown as RecommendPlanRow[], {
    keyword,
    days: params.days ?? null,
    limit: 6,
    userBudget: params.budget ?? null,
  })
  return [...travelPlans, ...spacePlans]
    .sort((a, b) => b.score - a.score || b.itemCount - a.itemCount)
    .slice(0, Math.max(1, Math.min(6, params.limit ?? 3)))
}