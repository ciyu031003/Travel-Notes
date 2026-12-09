import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth-middleware'
import { requireCapability } from '@/lib/capability-guard'
import { prisma } from '@/lib/db'

export const dynamic = 'force-dynamic'

/**
 * GET /api/admin/trips/metrics
 * V3 旅程链路指标：计划转化、提醒送达、公开与复制。
 * 仅站主（canViewAudit）可看。
 */
export async function GET(request: NextRequest) {
  const auth = await requireAuth(request)
  if (!auth.authenticated || !auth.username) {
    return NextResponse.json({ error: '未授权' }, { status: 401 })
  }
  const denied = await requireCapability(auth.payload?.userId, 'canViewAudit')
  if (denied) return denied

  try {
    const [
      plansTotal,
      plansWithDates,
      plansConverted,
      planStatusRows,
      travelsTotal,
      travelsOngoing,
      travelsCompleted,
      remindersSent,
      remindersPending,
      reminderKindRows,
      plansPublic,
      importedSum,
      travelPosts,
      recentNotifications,
    ] = await Promise.all([
      prisma.spaceTravelPlan.count(),
      prisma.spaceTravelPlan.count({ where: { startDate: { not: null }, endDate: { not: null } } }),
      prisma.spaceTravelPlan.count({ where: { convertedTravelId: { not: null } } }),
      prisma.spaceTravelPlan.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.travel.count(),
      prisma.travel.count({ where: { status: 'ONGOING' } }),
      prisma.travel.count({ where: { status: 'COMPLETED' } }),
      prisma.tripReminder.count({ where: { sentAt: { not: null } } }),
      prisma.tripReminder.count({ where: { sentAt: null } }),
      prisma.tripReminder.groupBy({ by: ['kind'], _count: { _all: true } }),
      prisma.spaceTravelPlan.count({ where: { visibility: 'PUBLIC' } }),
      prisma.spaceTravelPlan.aggregate({ _sum: { importedCount: true } }),
      prisma.travelPost.count(),
      prisma.notification.count({
        where: {
          type: { in: ['PLAN_REMINDER', 'TRIP_ONGOING', 'TRIP_WRAP_UP', 'PUBLISH_PROMPT', 'PLAN_IMPORTED'] },
          createdAt: { gte: new Date(Date.now() - 7 * 86400000) },
        },
      }),
    ])

    const statusCounts: Record<string, number> = {}
    for (const row of planStatusRows) statusCounts[String(row.status)] = row._count._all
    const reminderKinds: Record<string, number> = {}
    for (const row of reminderKindRows) reminderKinds[String(row.kind)] = row._count._all

    return NextResponse.json({
      success: true,
      plans: {
        total: plansTotal,
        withDates: plansWithDates,
        converted: plansConverted,
        conversionRate: plansWithDates > 0 ? Math.round((plansConverted / plansWithDates) * 100) : 0,
        public: plansPublic,
        imported: importedSum._sum.importedCount ?? 0,
        byStatus: statusCounts,
      },
      travels: {
        total: travelsTotal,
        ongoing: travelsOngoing,
        completed: travelsCompleted,
        published: travelPosts,
      },
      reminders: {
        sent: remindersSent,
        pending: remindersPending,
        byKind: reminderKinds,
      },
      recentNotifications,
    })
  } catch (error) {
    return NextResponse.json(
      { success: false, error: (error as Error)?.message || '查询失败' },
      { status: 500 },
    )
  }
}
