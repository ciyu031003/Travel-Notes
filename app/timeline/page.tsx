'use client'

import AsyncState from '@/components/AsyncState'
import { useApi } from '@/lib/client/use-api'
import { apiUrl } from '@/lib/api-base'
import WebTimeline from '@/components/web/timeline/WebTimeline'
import MobileTimeline3D from '@/components/timeline/MobileTimeline3D'
import type { Timeline3DYear } from '@/components/timeline/timeline-3d-data'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import '../timeline-3d.css'

interface TimelineApiData {
  years: Timeline3DYear[]
}

export default function TimelinePage() {
  // 阶段 A · A2：统一取数层
  const { data, error, loading, reload } = useApi<TimelineApiData>(apiUrl('/api/timeline'))
  const years = data?.years ?? []

  /**
   * 时间线是**两套独立设计**（2026-11-30 / 2026-12-02）：
   *  · ≥1024px：Web 端「旅行的丝线」悬吊卡片（components/web/timeline/WebTimeline.tsx）
   *  · <1024px：移动端「3D 悬浮卡片」纵向 scroll-snap 轨道
   *    （components/timeline/MobileTimeline3D.tsx，2026-12-02 M2 替换旧的竖向列表）
   *
   * 断点未知的首帧（SSR / hydration 前）渲染中性骨架，既不赌桌面也不赌移动：
   * 赌错会出现「桌面先画一遍移动列表再被替换」的闪屏（use-desktop-viewport 的设计约定）。
   */
  const isDesktop = useDesktopViewport()

  if (isDesktop === null) {
    return (
      <div className="min-h-dvh" aria-busy="true">
        <div className="mx-auto max-w-3xl px-6 pt-24">
          <div className="h-10 w-56 rounded-lg bg-travel-sakura/40 motion-safe:animate-pulse dark:bg-white/10" />
          <div className="mt-6 h-4 w-72 rounded bg-travel-mist/50 motion-safe:animate-pulse dark:bg-white/5" />
        </div>
      </div>
    )
  }

  if (isDesktop) {
    return <WebTimeline years={years} loading={loading} error={error} />
  }

  if (error) {
    return <AsyncState variant="error" message={error} title="时间线加载失败" />
  }

  // 移动端：3D 悬浮卡片轨道（自带大标题 / 年份跳转 / 刷新 / 空态 / 骨架）
  return <MobileTimeline3D years={years} loading={loading} onRefresh={reload} />
}
