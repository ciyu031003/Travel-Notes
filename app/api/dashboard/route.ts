import { NextRequest, NextResponse } from 'next/server'
import { getDashboardStats } from '@/lib/services/dashboard.service'
import { getCurrentUserId } from '@/lib/current-user'
import { applyCacheControl } from '@/lib/http-cache'
import { aggregateResponseFields, getDashboardAggregate } from '@/lib/modules/dashboard/aggregate'

export const dynamic = 'force-dynamic'

/**
 * 数据看板（O1：花费/预算/天数/按月聚合下沉到服务端）。
 *
 * 旧实现只给「旅行数 / 城市 / 照片 / 省份 / 旅行类型」，看板要展示花费只能在前端
 * 逐本旅行拉 /api/travels/:id/expenses 再相加（N 段旅程 = N 个请求）。现在这里
 * 一次聚合算出：
 *   · totalExpenseCents —— 已记账金额合计（分）
 *   · budgetCents       —— 有预算的旅行预算合计（分）
 *   · expenseCount      —— 已记账条数（「已记账 N 笔」）
 *   · travelDays        —— 有起止日期的旅行累计天数（与 /api/me 同口径）
 *   · monthly           —— 近 12 个月按月的 trips / expenseCents（含 0 月）
 *   · previous          —— 再往前 12 个月的合计（趋势「较上期」）
 *
 * 兼容：老客户端不认识这些字段，JSON 里多出来的字段会被直接忽略。
 * 容错：聚合失败（DB 慢/被锁）只丢聚合块，其余统计照常返回 —— 看板不会整页挂掉。
 */
export async function GET(_request: NextRequest) {
  try {
    const userId = await getCurrentUserId()
    const stats = await getDashboardStats(userId)
    const aggregate = await getDashboardAggregate(userId).catch((error) => {
      console.error('[GET /api/dashboard] 聚合失败，降级为无聚合数据:', error)
      return null
    })
    const res = NextResponse.json({
      provinceStats: stats.provinceStats,
      provincesVisitedCount: stats.provincesVisitedCount,
      travelCount: stats.travelCount,
      /** 城市去重口径（与「我的」页统计同源，避免两页数字不一致） */
      placeCount: stats.placeCount,
      totalPhotos: stats.totalPhotos,
      momentCount: stats.momentCount,
      totalLikes: stats.totalLikes,
      travelPosts: stats.travelPosts,
      travelTypeStats: stats.travelTypeStats,
      ...aggregateResponseFields(aggregate),
    })
    return applyCacheControl(res, 'user', !!userId)
  } catch (error) {
    console.error('[GET /api/dashboard]', error)
    return NextResponse.json({ error: '获取数据看板失败' }, { status: 500 })
  }
}
