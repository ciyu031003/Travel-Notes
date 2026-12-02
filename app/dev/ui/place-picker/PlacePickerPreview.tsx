'use client'

import { useState } from 'react'
import PlacePickerSheet from '@/components/map/PlacePickerSheet'
import type { PlaceRef } from '@/lib/map/types'

/** 地点选择抽屉预览台（/dev/ui/place-picker）：E2E 的可测宿主 + 视觉验收 */
export default function PlacePickerPreview() {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<PlaceRef | null>(null)

  return (
    <main className="m2-screen mx-auto min-h-dvh max-w-md px-4 py-6">
      <h1 className="text-[18px] font-bold text-[var(--m-text)]">地点选择抽屉 · 预览</h1>
      <p className="mt-1 text-[13px] leading-[18px] text-[var(--m-muted)]">
        本地城市 0 配额优先；启用检索且字数 ≥2 时补高德实时结果（结果不落盘）。
      </p>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="m-btn-primary mt-4 h-11 rounded-full px-5 text-[15px] font-semibold"
      >
        打开地点选择
      </button>
      <pre data-testid="picked-place" className="mt-4 overflow-x-auto rounded-[14px] bg-[var(--m-surface-solid)] p-3 text-[13px] leading-[20px] text-[var(--m-text)]">
        {picked ? JSON.stringify(picked, null, 2) : '尚未选择地点'}
      </pre>
      <PlacePickerSheet
        open={open}
        onClose={() => setOpen(false)}
        onSelect={(place) => setPicked(place)}
      />
    </main>
  )
}
