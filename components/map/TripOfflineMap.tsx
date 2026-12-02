'use client'

import { useMemo } from 'react'
import { useMapArtifact } from '@/lib/map-artifact'
import { matchArtifactCities } from '@/lib/map/offline-projection'
import type { PlaceRef } from '@/lib/map/types'

/**
 * 离线降级地图（P3）
 * ============================================================================
 * 视觉口径（2026-12-03 UI 巡检修订）：
 *  · 和卡片其它媒体块一致：圆角、细边、暖纸色底，不做「白底 + 粉底」的硬切；
 *  · 点位升级为「光环 + 实心点 + 地点名」，让离线图也能表达「在哪」；
 *  · 文字摘要交给 TripMapCard 的 footer，这里只保留读屏等价物，避免重复。
 *  · 数据来自项目自有的中国地图几何产物（不含任何高德瓦片/数据）。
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
  /** 地图产物坐标系：按 viewBox 短边缩放字号，避免不同屏幕下标签忽大忽小 */
  const fontSize = artifact ? Math.max(11, Math.round(artifact.viewBox.w * 0.016)) : 12

  return (
    <div
      className={'relative h-full w-full overflow-hidden bg-[var(--m-surface-2)] ' + className}
      data-testid="trip-offline-map"
    >
      {artifact ? (
        <svg
          viewBox={'0 0 ' + artifact.viewBox.w + ' ' + artifact.viewBox.h}
          className="h-full w-full"
          preserveAspectRatio="xMidYMid meet"
          aria-hidden="true"
        >
          {artifact.provinces.map((province) => (
            <path
              key={province.adcode}
              d={province.d}
              fill="var(--m-surface-solid)"
              stroke="var(--m-line-strong)"
              strokeWidth={0.7}
              strokeLinejoin="round"
            />
          ))}
          {pinned.map(({ place, city }) => (
            <g key={place.name + city.id}>
              <circle cx={city.x} cy={city.y} r={16} fill="var(--m-accent)" opacity={0.12} />
              <circle cx={city.x} cy={city.y} r={10} fill="var(--m-accent)" opacity={0.18} />
              <circle cx={city.x} cy={city.y} r={5.2} fill="var(--m-accent-strong)" stroke="var(--m-surface-solid)" strokeWidth={1.6} />
              <text
                x={city.x + 12}
                y={city.y + 4}
                fontSize={fontSize}
                fontWeight={600}
                fill="var(--m-text)"
                stroke="var(--m-surface-solid)"
                strokeWidth={fontSize * 0.22}
                paintOrder="stroke"
                strokeLinejoin="round"
              >
                {place.name.length > 10 ? place.name.slice(0, 10) + '…' : place.name}
              </text>
            </g>
          ))}
        </svg>
      ) : (
        <div className="flex h-full items-center justify-center px-6 text-center text-[13px] text-[var(--m-muted)]">
          离线示意图准备中…
        </div>
      )}

      {/* 角标：明确这是离线示意图，避免被误认为「地图坏了」 */}
      <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-[var(--m-surface-solid)]/90 px-2 py-0.5 text-[11px] font-medium text-[var(--m-muted)]">
        离线示意图
      </span>

      {/* 读屏等价物：SVG 只是示意，完整点位在这里 */}
      <ul className="sr-only">
        {places.map((place) => (
          <li key={'offline-' + place.name + place.lat + place.lng}>
            {place.name}
            {place.address ? '（' + place.address + '）' : ''}
          </li>
        ))}
        {unpinned.length > 0 && <li>有 {unpinned.length} 个地点未在当前示意图上定位：{summary}</li>}
      </ul>
    </div>
  )
}
