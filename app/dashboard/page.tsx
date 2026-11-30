'use client'

import AsyncState from '@/components/AsyncState'
import DashboardClient from '@/components/dashboard/DashboardClient'
import DashboardSkeleton from '@/components/dashboard/DashboardSkeleton'
import { useApi } from '@/lib/client/use-api'
import { apiUrl } from '@/lib/api-base'
import type { DashboardData, MeProfile } from '@/components/dashboard/types'

/**
 * 数据看板入口（D · 全面重做）
 *
 * 两个既有接口各取一段事实，避免两页数字打架：
 *  · /api/dashboard —— 旅行数 / 城市数 / 照片 / 省份 / 旅行类型（与看板服务同源）；
 *  · /api/me        —— summary.travelDays（「天数」唯一的现成来源，与「我的」页同源）。
 * 两者都用 useApi（快照 + 并发去重 + 持久化水合），首屏不再整屏 AsyncState 转圈，
 * 而是先出与真实版式同高的骨架（DashboardSkeleton）。
 */
export default function DashboardPage() {
  const dashboard = useApi<DashboardData>(apiUrl('/api/dashboard'))
  const me = useApi<MeProfile>(apiUrl('/api/me'))

  if (dashboard.error) {
    return <AsyncState variant="error" message={dashboard.error} title="数据看板加载失败" />
  }
  if (!dashboard.data) {
    return <DashboardSkeleton />
  }
  return <DashboardClient data={dashboard.data} summary={me.data?.summary ?? null} />
}
