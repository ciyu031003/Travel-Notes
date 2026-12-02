'use client'

import { useMemo } from 'react'
import { useMapArtifact } from '@/lib/map-artifact'
import { matchArtifactCities } from '@/lib/map/offline-projection'
import type { PlaceRef } from '@/lib/map/types'

/**
 * 离线降级地图（P3）：无网 / 未配置 key / 地图加载失败时展示
 * ============================================================================
 * 用的是**项目自有的中国地图几何产物**（构建期投影好的 SVG path + 城市点位），
 * 不含任何高德瓦片或数据 —— 这是「离线也能看地图」的合规答案：
 *  · App 壳里 public/map 是本地资产，断网可用；
 *  · Web 端产物有 cache: force-cache，弱网/离线仍可能命中；没命中就退化为纯文字列表；
 *  · 点位按「城市名 → 产物城市」落点，景点级精确坐标留给 P2b。
 * 无障碍：SVG 只做示意，真正的等价信息是下方可见地点列表（不是 sr-only）。
 */
export default function TripOfflineMap({
  places,
  className = '',
}: {
  places: PlaceRef[]
  className?: string
}) {
  const artifact = useMapArtifact()
  const { pinned, unpinned } = useMemo(
    () => (artifact ? matchArtifactCities(artifact.cities, places) : { pinned: [], unpinned: places }),
    [artifact, places],
  )

  const summary = places.map((place) => place.name).join('、')

  return (
    <div className={'flex h-full w-full flex-col bg-[var(--m-surface-2)] ' + className} data-testid="trip-offline-map">
      <div className="relative min-h-0 flex-1">
        {artifact ? (
          <svg
            role="img"
            aria-label={'离线足迹示意图：' + summary}
            viewBox={'0 0 ' + artifact.viewBox.w + ' ' + artifact.viewBox.h}
            className="h-full w-full"
            preserveAspectRatio="xMidYMid meet"
          >
            {artifact.provinces.map((province) => (
              <path
                key={province.adcode}
                d={province.d}
                fill="var(--m-surface-solid)"
                stroke="var(--m-line-strong)"
                strokeWidth={0.6}
              />
            ))}
            {pinned.map(({ place, city }) => (
              <g key={place.name + city.id}>
                <circle cx={city.x} cy={city.y} r={7} fill="var(--m-accent)" opacity={0.22} />
                <circle cx={city.x} cy={city.y} r={3.2} fill="var(--m-accent-strong)" />
              </g>
            ))}
          </svg>
        ) : (
          <div className="flex h-full items-center justify-center px-6 text-center text-[13px] text-[var(--m-muted)]">
            离线示意图加载中…
          </div>
        )}
      </div>
      <ul className="max-h-[88px] flex-none overflow-y-auto border-t border-[var(--m-line)] px-4 py-2 text-[13px] leading-[18px] text-[var(--m-text)]">
        {places.map((place) => (
          <li key={place.name + place.lat + place.lng} className="truncate">
            {place.name}
            {place.address ? '（' + place.address + '）' : ''}
          </li>
        ))}
        {unpinned.length > 0 && (
          <li className="text-[var(--m-muted)]">有 {unpinned.length} 个地点暂未在示意图上定位</li>
        )}
      </ul>
    </div>
  )
}
