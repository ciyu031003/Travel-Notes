'use client'

import { useMemo, useState } from 'react'
import { useDrivingRoute } from '@/lib/map/use-driving-route'
import { MapPin, Plus, Sparkles } from '@/lib/mobile/icon-system'
import { Icon } from '@/components/mobile/Icon'
import { planRouteOf } from '@/lib/map/plan-route'
import { formatLeg, routeLegs } from '@/lib/map/route-metrics'
import type { PlaceRef } from '@/lib/map/types'
import TripRouteMap from '@/components/map/TripRouteMap'
import type { PlanItemRow } from '@/lib/client/plan-collab-types'

/**
 * 计划路线地图（计划详情 · 当天）
 * ============================================================================
 * 参考「行程地图」的样式：编号点位 + 顺序连线，一眼看出这一天的动线。
 *  · 点位来自块的落库坐标（地图选点），老数据按 place 文本用本地城市表兜底；
 *  · 地图可折叠（默认展开，避免占满首屏）；
 *  · 编辑者可「地图加一处」：选点后直接生成一块（place/title/坐标一起写入）。
 */
export default function PlanRoutePanel({
  items,
  canEdit,
  onAddPlace,
}: {
  items: readonly PlanItemRow[]
  canEdit: boolean
  onAddPlace: () => void
}) {
  const [collapsed, setCollapsed] = useState(false)
  const { places, unresolved } = useMemo(() => planRouteOf(items), [items])
  /**
   * 相邻停留点：先用 Haversine 估算（离线可算、立刻有数），
   * 再异步换乘真实驾车路线（距离/耗时/线路点）；取不到就保留估算 —— 地图与数字永不空白。
   */
  const estimateLegs = useMemo(() => routeLegs(places), [places])
  const driving = useDrivingRoute(places, places.length >= 2)
  const legs = useMemo(
    () =>
      estimateLegs.map((leg, index) => {
        const real = driving.legs?.[index]
        return real ? { ...leg, km: real.km, minutes: real.minutes } : leg
      }),
    [estimateLegs, driving.legs],
  )
  /** 真实路线点（全部段都有才画，避免一半真实一半直线的视觉错乱） */
  const routePath = useMemo(() => {
    const list = driving.legs
    if (!list || list.length === 0 || list.some((leg) => !leg || leg.path.length < 2)) return undefined
    return list.flatMap((leg) => (leg ? leg.path : []))
  }, [driving.legs])
  /** 已完成的块（done）对应到路线点位下标：地图上插旗 + 庆祝，表示「这里已经去过了」 */
  const visitedIndexes = useMemo(
    () =>
      planRouteOf(items.filter((item) => item.done === true)).places
        .map((donePlace) => places.findIndex((place) => place.lat === donePlace.lat && place.lng === donePlace.lng))
        .filter((index) => index >= 0),
    [items, places],
  )

  return (
    <section className="plan-route-panel" aria-label="当天路线地图">
      <div className="plan-route-head">
        <span className="plan-route-title">
          <Icon icon={MapPin} size="sm" className="text-[var(--m-accent-strong)]" />
          路线地图
        </span>
        <span className="plan-route-meta">
          {places.length > 0 ? places.length + ' 处' : '还没有可定位的地点'}
          {visitedIndexes.length > 0 ? ' · 已打卡 ' + visitedIndexes.length : ''}
          {unresolved.length > 0 ? ' · ' + unresolved.length + ' 处未定位' : ''}
        </span>
        <div className="plan-route-actions">
          {canEdit && (
            <button type="button" className="plan-route-add" onClick={onAddPlace}>
              <Icon icon={Plus} size="sm" />
              地图加一处
            </button>
          )}
          <button
            type="button"
            className="plan-route-toggle"
            onClick={() => setCollapsed((value) => !value)}
            aria-expanded={!collapsed}
          >
            {collapsed ? '展开' : '收起'}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="plan-route-body">
          {places.length > 0 ? (
            <TripRouteMap
              places={places}
              routePath={routePath}
              heightClass="h-[176px]"
              ariaLabel="当天路线地图"
              visited={visitedIndexes}
              celebrate={visitedIndexes.length > 0}
            />
          ) : (
            <div className="plan-route-empty">
              <Icon icon={Sparkles} size="lg" tone="faint" />
              <p>这一天还没有地点。点「地图加一处」，在地图上选个位置就能记进来。</p>
            </div>
          )}
                    {legs.length > 0 && (
            <div
              className="plan-route-legs"
              aria-label={routePath ? '相邻地点之间的真实距离与耗时' : '相邻地点之间的距离与预估耗时'}
              data-testid="plan-route-legs"
              data-real-route={routePath ? '1' : '0'}
            >
              {legs.map((leg) => (
                <span key={leg.fromIndex + '-' + leg.toIndex} className="plan-route-leg">
                  <span className="plan-route-leg-index">{leg.fromIndex + 1}→{leg.toIndex + 1}</span>
                  {formatLeg(leg)}
                </span>
              ))}
            </div>
          )}


        </div>
      )}
    </section>
  )
}