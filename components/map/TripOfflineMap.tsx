'use client'

import { useEffect, useMemo, useState } from 'react'
import { useMapArtifact } from '@/lib/map-artifact'
import { CheckInFlag } from './CheckInFlag'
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
  numbered = false,
  showRoute = false,
  focus = false,
  visited = [],
  celebrate = false,
  counts = [],
}: {
  places: PlaceRef[]
  /** 每个点位的打卡次数（同地点多次去 → 旗旁 ×N） */
  counts?: number[]
  className?: string
  /** 已打卡的点位下标（旅行已完成 / 计划块已完成）→ 插旗并放庆祝粒子 */
  visited?: number[]
  /** 是否放庆祝粒子（一次性；进入页面时） */
  celebrate?: boolean
  /** 聚焦点位：按点位包围盒裁剪视野（路线图用；默认显示整张中国图） */
  focus?: boolean
  /** 编号点位（1..N）：计划路线/多地点时用 */
  numbered?: boolean
  /** 是否按顺序连线成路线 */
  showRoute?: boolean
}) {
  const artifact = useMapArtifact()
  /** 系统「减少动效」：旗帜保持静态，不放庆祝粒子 */
  const [reducedMotion, setReducedMotion] = useState(false)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    setReducedMotion(window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  }, [])
  const { pinned, unpinned } = useMemo(
    () => (artifact ? matchArtifactCities(artifact.cities, places) : { pinned: [], unpinned: places }),
    [artifact, places],
  )

  /** 离线是城市级：同一城市的多处只画一个点（否则同一坐标叠罗汉、标签糊成一团） */
  const groups = useMemo(() => {
    const map = new Map<string, { city: (typeof pinned)[number]['city']; place: PlaceRef; indexes: number[] }>()
    pinned.forEach(({ place, city }, index) => {
      const existing = map.get(city.id)
      if (existing) existing.indexes.push(index)
      else map.set(city.id, { city, place, indexes: [index] })
    })
    return Array.from(map.values())
  }, [pinned])

  const summary = places.map((place) => place.name).join('、')

  /** 聚焦视野：把点位包围盒裁出来（最小 240×180 图单位），城市级路线才不会挤成一点 */
  const viewBox = (() => {
    if (!artifact) return '0 0 1000 800'
    const { w, h } = artifact.viewBox
    if (!focus || groups.length === 0) return '0 0 ' + w + ' ' + h
    const xs = groups.map((group) => group.city.x)
    const ys = groups.map((group) => group.city.y)
    const minX = Math.min(...xs)
    const maxX = Math.max(...xs)
    const minY = Math.min(...ys)
    const maxY = Math.max(...ys)
    const padX = Math.max(120, (maxX - minX) * 0.6)
    const padY = Math.max(90, (maxY - minY) * 0.6)
    const left = Math.max(0, minX - padX)
    const top = Math.max(0, minY - padY)
    const width = Math.min(w - left, Math.max(240, maxX - minX + padX * 2))
    const height = Math.min(h - top, Math.max(180, maxY - minY + padY * 2))
    return left + ' ' + top + ' ' + width + ' ' + height
  })()

  /** 当前视野宽度（图单位）：字号/点位/旗帜按它缩放，避免「全图」与「聚焦」两种视野下大小失衡 */
  const viewWidth = Number(viewBox.split(' ')[2]) || 1000
  const fontSize = Math.max(7, Math.round(viewWidth * 0.032))
  const unit = Math.max(3, viewWidth * 0.013)
  const flagScale = Math.max(0.8, viewWidth / 420)

  return (
    <div
      className={'relative h-full w-full overflow-hidden bg-[var(--m-surface-2)] ' + className}
      data-testid="trip-offline-map"
    >
      {artifact ? (
        <svg
          viewBox={viewBox}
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
          {showRoute && groups.length >= 2 && (
            <polyline
              points={groups.map((group) => group.city.x + ',' + group.city.y).join(' ')}
              fill="none"
              stroke="var(--m-accent)"
              strokeWidth={2.6}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="6 5"
              opacity={0.65}
            />
          )}
          {groups.map(({ city, place, indexes }, index) => {
            const isVisited = indexes.some((i) => visited.includes(i))
            const visitCount = indexes.reduce((max, i) => Math.max(max, counts[i] ?? 1), 1)
            if (isVisited) {
              return (
                <g key={place.name + city.id}>
                  <CheckInFlag
                    x={city.x}
                    y={city.y}
                    scale={flagScale}
                    count={visitCount}
                    reducedMotion={reducedMotion}
                    celebrate={celebrate && index === (visited[0] ?? 0)}
                  />
                  <text
                    x={city.x}
                    y={city.y + unit * 3.6}
                    textAnchor="middle"
                    fontSize={fontSize}
                    fontWeight={700}
                    fill="var(--m-accent-strong)"
                    stroke="var(--m-surface-solid)"
                    strokeWidth={fontSize * 0.22}
                    paintOrder="stroke"
                    strokeLinejoin="round"
                  >
                    {(place.city || place.name).length > 10 ? (place.city || place.name).slice(0, 10) + '…' : place.city || place.name}
                  </text>
                </g>
              )
            }
            return (
            <g key={place.name + city.id}>
              <circle cx={city.x} cy={city.y} r={unit * 1.9} fill="var(--m-accent)" opacity={0.12} />
              <circle cx={city.x} cy={city.y} r={unit * 1.2} fill="var(--m-accent)" opacity={0.18} />
              <circle cx={city.x} cy={city.y} r={numbered ? unit * 1.05 : unit * 0.62} fill="var(--m-accent-strong)" stroke="var(--m-surface-solid)" strokeWidth={Math.max(0.8, unit * 0.18)} />
              {numbered && (
                <text
                  x={city.x}
                  y={city.y + 3.2}
                  textAnchor="middle"
                  fontSize={Math.max(6, Math.round(unit * 1.2))}
                  fontWeight={700}
                  fill="var(--m-on-accent)"
                >
                  {index + 1}
                </text>
              )}
              <text
                x={focus ? city.x : city.x + unit * (numbered ? 1.8 : 1.4)}
                y={focus ? city.y + (index % 2 === 0 ? unit * 3.6 : unit * -3.4) : city.y + unit * 0.45}
                textAnchor={focus ? 'middle' : 'start'}
                fontSize={fontSize}
                fontWeight={600}
                fill="var(--m-text)"
                stroke="var(--m-surface-solid)"
                strokeWidth={fontSize * 0.22}
                paintOrder="stroke"
                strokeLinejoin="round"
              >
                {(place.city || place.name).length > 10 ? (place.city || place.name).slice(0, 10) + '…' : place.city || place.name}
              </text>
            </g>
            )
          })}
        </svg>
      ) : (
        <div className="flex h-full items-center justify-center px-6 text-center text-[13px] text-[var(--m-muted)]">
          离线示意图准备中…
        </div>
      )}

      {/* 有地点但都没落点（离线只支持城市级）：给一句人话，而不是一张空图 */}
      {places.length > 0 && pinned.length === 0 && (
        <p className="pointer-events-none absolute inset-x-3 bottom-2 rounded-[10px] bg-[var(--m-surface-solid)]/92 px-2.5 py-1.5 text-center text-[11px] leading-[16px] text-[var(--m-muted)]">
          离线示意图只支持城市级定位，联网后可看精确位置
        </p>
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
