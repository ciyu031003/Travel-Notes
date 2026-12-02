'use client'

import { useState } from 'react'
import TripMapCard from '@/components/map/TripMapCard'

/**
 * 地图卡预览（可卸载/重挂载）
 * ============================================================================
 * E2E 需要观测「tab 切换 → 卸载 → 重挂载」的真实行为，所以给一个显式开关：
 * 验收口径是「每个挂载点只初始化 1 次（卸载重挂会再初始化 1 次）」，
 * 不是「整页永远只初始化 1 次」—— 见方案 v2 §8 P1 门槛说明。
 */
export default function TripMapCardPreview() {
  const [mounted, setMounted] = useState(true)

  return (
    <main className="bg-travel-cream min-h-dvh px-4 py-6">
      <h1 className="mx-auto max-w-md text-[18px] font-bold text-travel-ink">旅行地图卡 · 预览</h1>
      <p className="mx-auto mt-1 max-w-md text-[13px] text-travel-ink/60">
        第一张：按城市名定位（大理）；第二张：显式坐标（两个地点）。
      </p>
      <div className="mx-auto mt-3 max-w-md">
        <button
          type="button"
          data-testid="remount-toggle"
          onClick={() => setMounted((value) => !value)}
          className="h-9 rounded-full border border-travel-ink/15 px-3 text-[13px] font-semibold text-travel-ink"
        >
          {mounted ? '卸载地图卡' : '重新挂载地图卡'}
        </button>
      </div>
      {mounted && (
        <>
          <div className="mx-auto mt-4 max-w-md">
            <TripMapCard location="大理" title="大理 · 地图" />
          </div>
          {/* 两张卡之间留出 1200px：让「滚到附近才初始化」在这页可被观测/验收 */}
          <div aria-hidden="true" className="h-[1200px]" />
          <div className="mx-auto mt-4 max-w-md">
            <TripMapCard
              title="双地点 · 地图"
              places={[
                { name: '洱海生态廊道', lat: 25.6065, lng: 100.2015, coordSys: 'gcj02', source: 'manual', city: '大理' },
                { name: '喜洲古镇', lat: 25.8483, lng: 100.1928, coordSys: 'gcj02', source: 'manual', city: '大理' },
              ]}
            />
          </div>
        </>
      )}
    </main>
  )
}
