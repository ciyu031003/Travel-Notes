'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { MapPin, Plus, Sparkles } from '@/lib/mobile/icon-system'
import { Icon } from '@/components/mobile/Icon'
import PlacePickerSheet from '@/components/map/PlacePickerSheet'
import TripRouteMap from '@/components/map/TripRouteMap'
import { resolvePlaceFromLocationText } from '@/lib/map/city-coords'
import { formatLeg, routeLegs } from '@/lib/map/route-metrics'
import { useDrivingRoute } from '@/lib/map/use-driving-route'
import type { PlaceRef } from '@/lib/map/types'
import type { CheckinItem } from '@/lib/travel/checkins'
import { apiUrl } from '@/lib/api-base'
import { toast } from '@/lib/mobile/toast-store'

/**
 * 旅行「打卡地点」+「累计打卡足迹」
 * ============================================================================
 *  · 本趟旅行标记的城市/景点：地图上编号标记；旅行 COMPLETED 后插旗 + 庆祝粒子；
 *  · 累计打卡：/api/me/checkins 由**所有已完成旅行**的地图标记并集而来，
 *    新建旅行只叠加、不覆盖（用户明确要求「打卡旗帜跟旅行记录一致」）；
 *  · 只存名字没有坐标的老数据：按本地城市表兜底解析，解析不到就不硬画。
 */

interface TravelPlaceRow {
  name: string
  city?: string | null
  lat?: number | null
  lng?: number | null
  kind?: 'city' | 'spot'
}

function toRefs(rows: TravelPlaceRow[]): PlaceRef[] {
  const refs: PlaceRef[] = []
  for (const row of rows) {
    if (typeof row.lat === 'number' && typeof row.lng === 'number') {
      refs.push({
        name: row.name,
        ...(row.city ? { city: row.city } : {}),
        lat: row.lat,
        lng: row.lng,
        coordSys: 'gcj02',
        source: 'manual',
      })
    } else {
      const resolved = resolvePlaceFromLocationText(row.name)
      if (resolved) refs.push(resolved)
    }
  }
  return refs
}

export default function TravelPlacesSection({
  travelId,
  status,
  location,
}: {
  travelId: number
  status?: string
  location?: string | null
}) {
  const [places, setPlaces] = useState<TravelPlaceRow[]>([])
  const [checks, setChecks] = useState<CheckinItem[]>([])
  const [pickerOpen, setPickerOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const completed = status === 'COMPLETED'

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch(apiUrl('/api/travels/' + travelId + '/places'), { credentials: 'include' })
        const json = (await res.json().catch(() => ({}))) as { places?: TravelPlaceRow[] }
        if (!cancelled && res.ok) setPlaces(Array.isArray(json.places) ? json.places : [])
      } catch {
        if (!cancelled) setFailed(true)
      }
      try {
        const res = await fetch(apiUrl('/api/me/checkins'), { credentials: 'include' })
        const json = (await res.json().catch(() => ({}))) as { checks?: CheckinItem[] }
        if (!cancelled && res.ok) setChecks(Array.isArray(json.checks) ? json.checks : [])
      } catch {
        // 打卡足迹拉不到不影响主内容
      }
    })()
    return () => {
      cancelled = true
    }
  }, [travelId])

  const save = useCallback(
    async (next: TravelPlaceRow[]) => {
      setSaving(true)
      try {
        const res = await fetch(apiUrl('/api/travels/' + travelId + '/places'), {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ places: next }),
        })
        const json = (await res.json().catch(() => ({}))) as { places?: TravelPlaceRow[]; error?: string }
        if (!res.ok) throw new Error(json.error || '保存失败')
        setPlaces(Array.isArray(json.places) ? json.places : next)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '保存失败')
        throw err
      } finally {
        setSaving(false)
      }
    },
    [travelId],
  )

  const addPlace = async (place: PlaceRef) => {
    if (places.some((row) => row.name === place.name && row.lat === place.lat && row.lng === place.lng)) return
    const next: TravelPlaceRow[] = [
      ...places,
      {
        name: place.name,
        city: place.city ?? null,
        lat: place.lat,
        lng: place.lng,
        kind: place.city && place.city === place.name ? 'city' : 'spot',
      },
    ]
    await save(next.slice(0, 40))
    toast.success('已打卡「' + place.name + '」')
  }

  const removePlace = async (index: number) => {
    await save(places.filter((_, i) => i !== index))
  }

  const placeRefs = useMemo(() => toRefs(places), [places])
  /** 累计打卡：refs 与次数一一对应（解析不出坐标的点不画，也不占位） */
  const { checkRefs, checkCounts } = useMemo(() => {
    const refs: PlaceRef[] = []
    const counts: number[] = []
    for (const check of checks) {
      const resolved = toRefs([{ name: check.name, city: check.city, lat: check.lat, lng: check.lng }])
      if (resolved.length === 0) continue
      refs.push(resolved[0])
      counts.push(check.count)
    }
    return { checkRefs: refs, checkCounts: counts }
  }, [checks])
  const repeated = checks.filter((check) => check.count > 1).length
  /** 本趟相邻打卡点的距离/预估耗时（与计划路线同一套估算口径，纯展示） */
  const legs = useMemo(() => routeLegs(placeRefs), [placeRefs])
  /**
   * 真实驾车路线（P0）：打卡地图不再画直线。
   * 点太多（>8）时不请求，避免一次视图打出十几条 /api/map/route；
   * 拿不到就回退直线 + 估算，和之前一致。
   */
  const driving = useDrivingRoute(placeRefs, placeRefs.length >= 2 && placeRefs.length <= 8)
  const routePath = useMemo(() => {
    const list = driving.legs
    if (!list || list.length === 0 || list.some((leg) => !leg || leg.path.length < 2)) return undefined
    return list.flatMap((leg) => (leg ? leg.path : []))
  }, [driving.legs])

  return (
    <section className="m-card p-4">
      <div className="flex items-center gap-2">
        <Icon icon={MapPin} size="sm" className="text-[var(--m-accent-strong)]" />
        <span className="m-body font-semibold text-[var(--m-text)]">打卡地点</span>
        <span className="text-[11px] text-[var(--m-muted)]">
          {placeRefs.length > 0 ? placeRefs.length + ' 处' : '把去过的城市/景点标在地图上'}
        </span>
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          disabled={saving}
          className="ml-auto inline-flex h-8 items-center gap-1 rounded-full bg-[var(--m-accent-soft)] px-3 text-[13px] font-semibold text-[var(--m-accent-strong)] disabled:opacity-60"
        >
          <Icon icon={Plus} size="sm" />
          地图标记
        </button>
      </div>

      {placeRefs.length > 0 ? (
        <div className="mt-2.5">
          <TripRouteMap
            places={placeRefs}
            routePath={routePath}
            heightClass="h-[150px]"
            zoom={9}
            ariaLabel="本趟旅行的打卡地图"
            visited={completed ? placeRefs.map((_, index) => index) : []}
            celebrate={completed}
          />
        </div>
      ) : (
        <p className="mt-2 text-[13px] leading-[19px] text-[var(--m-faint)]">
          点「地图标记」把城市或景点标上去。旅行完成时，这些地方会插上旗子打卡庆祝。
        </p>
      )}

      {legs.length > 0 && (
        <div className="mt-2 flex gap-1.5 overflow-x-auto" aria-label="相邻打卡点距离与预估耗时">
          {legs.map((leg) => (
            <span
              key={leg.fromIndex + '-' + leg.toIndex}
              className="inline-flex flex-none items-center gap-1 rounded-full bg-[var(--m-surface-2)] px-2.5 py-1 text-[11px] text-[var(--m-muted)]"
            >
              <span className="font-semibold text-[var(--m-accent-strong)]">
                {leg.fromIndex + 1}→{leg.toIndex + 1}
              </span>
              {formatLeg(leg)}
            </span>
          ))}
        </div>
      )}

      {places.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {places.map((row, index) => (
            <li
              key={row.name + index}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--m-line)] bg-[var(--m-surface-solid)] pl-2 pr-1 text-[13px] text-[var(--m-text)]"
            >
              <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[var(--m-accent-strong)] text-[11px] font-bold text-[var(--m-on-accent)]">
                {index + 1}
              </span>
              <span className="max-w-[130px] truncate">{row.name}</span>
              <button
                type="button"
                aria-label={'移除 ' + row.name}
                onClick={() => void removePlace(index)}
                disabled={saving}
                className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--m-muted)] disabled:opacity-50"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      {failed && <p className="mt-2 text-[13px] text-[var(--m-warning)]">打卡地点暂时同步不了，稍后自动重试。</p>}

      {/* 累计打卡：跨旅行的足迹并集 —— 新建旅行只叠加，不覆盖 */}
      {checkRefs.length > 0 && (
        <div className="mt-3.5 rounded-[14px] border border-[var(--m-line)] bg-[var(--m-surface-2)] p-2.5">
          <div className="flex items-center gap-1.5">
            <Icon icon={Sparkles} size="sm" className="text-[var(--m-accent-strong)]" />
            <span className="text-[13px] font-semibold text-[var(--m-text)]">累计打卡</span>
            <span className="text-[11px] text-[var(--m-muted)]">
              {checks.length} 处
              {repeated > 0 ? ' · ' + repeated + ' 处去过不止一次' : ''}
            </span>
          </div>
          <div className="mt-2">
            <TripRouteMap
              places={checkRefs}
              heightClass="h-[132px]"
              zoom={5}
              ariaLabel="累计打卡足迹"
              visited={checkRefs.map((_, index) => index)}
              counts={checkCounts}
              celebrate
            />
          </div>
          <p className="mt-1.5 text-[11px] leading-[16px] text-[var(--m-faint)]">
            每完成一趟旅行，标记的城市和景点都会并进这张打卡地图，之前的不会消失。
          </p>
        </div>
      )}

      <PlacePickerSheet
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={(place) => void addPlace(place)}
        initialQuery={location || ''}
        title="地图标记"
      />
    </section>
  )
}