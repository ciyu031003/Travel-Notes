'use client'

import { useState } from 'react'
import PlanRoutePanel from '@/components/space/plans/PlanRoutePanel'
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
      <PlanRoutePanel items={[...WITH_COORDS, ...extra]} canEdit onAddPlace={() => setPickerOpen(true)} />
      <PlanRoutePanel items={TEXT_ONLY} canEdit={false} onAddPlace={() => undefined} />
      <PlacePickerSheet
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={add}
        title="地图选一处"
      />
    </main>
  )
}