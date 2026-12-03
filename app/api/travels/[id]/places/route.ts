import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { getCurrentUserId } from '@/lib/current-user'
import { prisma } from '@/lib/db'
import { canViewResourceById } from '@/lib/modules/access'
import { guardTravelWrite } from '@/lib/modules/travel/api-guard'
import { parseIdParam, withRouteErrors } from '@/lib/api/schemas/common'
import { sanitizeTravelPlaces } from '@/lib/travel/travel-places'

export const dynamic = 'force-dynamic'

/**
 * 旅行「打卡地点」（城市/景点）—— 地图标记的持久化
 * ============================================================================
 * 为什么放 Travel.places（JSON）而不是独立表：
 *  · 口径是「这一次旅行标记了哪些地方」，读多写少，不需要按地点反查；
 *  · 打卡旗帜必须与旅行记录一致：数据跟着旅行本身，删旅行即级联消失；
 *  · 打卡足迹（跨旅行叠加）由 /api/me/checkins 在这里的数据上做并集去重。
 *
 * 权限与 days/expenses/memories 一致：读 canViewResourceById，写 guardTravelWrite。
 * 坐标口径 GCJ-02（与高德一致），老数据可能没有坐标（只存名字）。
 */

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const travelId = parseInt(id, 10)
  if (!Number.isFinite(travelId)) return NextResponse.json({ error: '旅行 ID 无效' }, { status: 400 })
  const userId = await getCurrentUserId()
  if (!(await canViewResourceById('Travel', travelId, userId))) {
    return NextResponse.json({ error: '旅行不存在' }, { status: 404 })
  }
  const row = await prisma.travel.findUnique({ where: { id: travelId }, select: { places: true, status: true } })
  return NextResponse.json({ places: sanitizeTravelPlaces(row?.places), status: row?.status ?? null })
}

export const PUT = withRouteErrors(async (request, routeContext) => {
  const { params } = routeContext as { params: Promise<{ id: string }> }
  const { id } = await params
  const travelId = parseIdParam(id, '旅行 ID')
  const guard = await guardTravelWrite(request, travelId)
  if (!guard.ok) return guard.response
  const body = (await request.json().catch(() => ({}))) as { places?: unknown }
  const places = sanitizeTravelPlaces(body.places)
  await prisma.travel.update({ where: { id: travelId }, data: { places: places as unknown as Prisma.InputJsonValue } })
  return NextResponse.json({ success: true, places })
})