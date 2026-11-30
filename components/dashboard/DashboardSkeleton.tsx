'use client'

import { Skeleton } from '@/components/mobile/Skeleton'

/**
 * 数据看板加载骨架：与真实版式同高同位（概览玻璃卡 → 趋势卡 → 热力卡），
 * 数据到齐后直接换内容，不产生版式跳动。
 */
export default function DashboardSkeleton() {
  return (
    <div className="m2-screen min-h-dvh pb-[calc(96px+env(safe-area-inset-bottom))] text-[var(--m-text)]">
      <div className="relative mx-auto max-w-3xl pb-6">
        <div className="m-safe-top px-[18px] pb-2 pt-1">
          <Skeleton className="h-11 w-11 rounded-full" />
          <Skeleton className="mt-3 h-3 w-24" />
          <Skeleton className="mt-2 h-8 w-44" />
          <Skeleton className="mt-2 h-3 w-56" />
        </div>
        <div className="space-y-4 px-[18px]" aria-hidden="true">
          <Skeleton className="h-[268px] w-full rounded-[24px] border border-[var(--m-line)]" />
          <Skeleton className="h-[264px] w-full rounded-[20px] border border-[var(--m-line)]" />
          <Skeleton className="h-[176px] w-full rounded-[20px] border border-[var(--m-line)]" />
          <Skeleton className="h-[200px] w-full rounded-[20px] border border-[var(--m-line)]" />
        </div>
        <p className="sr-only" role="status">
          正在汇总你的旅行数据…
        </p>
      </div>
    </div>
  )
}
