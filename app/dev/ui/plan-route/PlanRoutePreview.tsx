'use client'

import { useState } from 'react'
import PlanRoutePanel from '@/components/space/plans/PlanRoutePanel'
import TripRouteMap from '@/components/map/TripRouteMap'
import CityHighlightsMap from '@/components/map/CityHighlightsMap'
import PlacePickerSheet from '@/components/map/PlacePickerSheet'
import type { PlanItemRow } from '@/lib/client/plan-collab-types'
import type { PlaceRef } from '@/lib/map/types'

/** 计划路线地图预览（/dev/ui/plan-route）：视觉验收 + E2E 宿主 */
function makeItem(partial: Pick<PlanItemRow, 'id' | 'title'> & Partial<PlanItemRow>): PlanItemRow {
  return {
    dayId: 1,
    kind: 'SPOT',
    startAt: null,
    endAt: null,
    place: null,
    lat: null,
    lng: null,
    costCents: null,
    note: null,
    detail: null,
    done: false,
    doneBy: null,
    sortOrder: partial.id,
    version: 0,
    updatedBy: null,
    updatedAt: new Date(0).toISOString(),
    mediaIds: [],
    ...partial,
  }
}

const WITH_COORDS: PlanItemRow[] = [
  makeItem({ id: 1, title: '大理古城', place: '大理', lat: 25.59, lng: 100.23, sortOrder: 1, done: true }),
  makeItem({ id: 2, title: '丽江古城', place: '丽江', lat: 26.87, lng: 100.23, sortOrder: 2 }),
  makeItem({ id: 3, title: '昆明滇池', place: '昆明', lat: 24.88, lng: 102.83, sortOrder: 3 }),
]

const TEXT_ONLY: PlanItemRow[] = [
  makeItem({ id: 4, title: '郑州', place: '郑州', sortOrder: 1 }),
  makeItem({ id: 5, title: '洛阳', place: '洛阳', sortOrder: 2 }),
  makeItem({ id: 6, title: '开封', place: '开封', sortOrder: 3 }),
]

/** 3D 打卡旗演示：已打卡 + 次数（×N）+ 庆祝粒子 */
const CHECKIN_DEMO = [
  { name: '大理', lat: 25.59, lng: 100.23, coordSys: 'gcj02' as const, source: 'manual' as const },
  { name: '丽江', lat: 26.87, lng: 100.23, coordSys: 'gcj02' as const, source: 'manual' as const },
  { name: '昆明', lat: 24.88, lng: 102.83, coordSys: 'gcj02' as const, source: 'manual' as const },
]

export default function PlanRoutePreview() {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [extra, setExtra] = useState<PlanItemRow[]>([])

  const add = (place: PlaceRef) => {
    setExtra((prev) => [
      ...prev,
      makeItem({
        id: 100 + prev.length,
        title: place.name,
        place: place.name,
        lat: place.lat,
        lng: place.lng,
        sortOrder: 10 + prev.length,
      }),
    ])
  }

  return (
    <main className="mx-auto min-h-dvh max-w-md px-4 py-6">
      <h1 className="text-[18px] font-bold text-[var(--m-text)]">计划路线地图 · 预览</h1>
      <p className="mt-1 text-[13px] leading-[18px] text-[var(--m-muted)]">
        上：有落库坐标（地图选点）；下：只有地点文本（按本地城市表兜底）。
      </p>
      <PlanRoutePanel items={[...WITH_COORDS, ...extra]} canEdit onAddPlace={() => setPickerOpen(true)} dayIndex={0} />
      <PlanRoutePanel items={TEXT_ONLY} canEdit={false} onAddPlace={() => undefined} dayIndex={1} />

      {/* 城市景点：选城后地图切到城市范围，5A 金色徽章 / 游乐园过山车 / 其他景点小点 */}
      <section className="plan-route-panel mt-4" aria-label="城市景点演示">
        <div className="plan-route-head">
          <span className="plan-route-title">城市景点</span>
          <span className="plan-route-meta">选城自动定位</span>
        </div>
        <div className="plan-route-body">
          <CityHighlightsMap city="北京" heightClass="h-[220px]" ariaLabel="北京景点地图" />
        </div>
      </section>

      {/* 3D 打卡旗：已完成旅行的城市（大理去过 3 次 → 旗旁 ×3） */}
      <section className="plan-route-panel mt-4" aria-label="3D 打卡旗演示">
        <div className="plan-route-head">
          <span className="plan-route-title">3D 打卡旗</span>
          <span className="plan-route-meta">已打卡 3 · 大理 ×3</span>
        </div>
        <div className="plan-route-body">
          <TripRouteMap
            places={CHECKIN_DEMO}
            heightClass="h-[220px]"
            zoom={5}
            ariaLabel="3D 打卡旗演示"
            visited={[0, 1, 2]}
            counts={[3, 1, 2]}
            celebrate
          />
        </div>
      </section>
      <PlacePickerSheet
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={add}
        title="地图选一处"
      />
    </main>
  )
}