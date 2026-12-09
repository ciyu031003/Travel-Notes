'use client'

import { useState } from 'react'
import { BottomSheet } from '@/components/mobile/BottomSheet'
import { Button } from '@/components/mobile/Button'
import { Icon } from '@/components/mobile/Icon'
import { RefreshCw, Sparkles } from '@/lib/mobile/icon-system'
import { toast } from '@/lib/mobile/toast-store'
import { apiUrl } from '@/lib/api-base'
import type { TravelInfoForDetail } from './types'

interface DiffEntry {
  kind: 'add' | 'update' | 'move'
  title: string
  date: string | null
  changes: string[]
}

/**
 * 计划 → 记录增量同步卡（V3 P2）：
 * 出发后计划有改动时，只补新增/改时间/改天，不删除旅行中已记的内容。
 */
export default function PlanUpdateSyncCard({
  travel,
  onReload,
}: {
  travel: TravelInfoForDetail
  onReload: () => void
}) {
  const [open, setOpen] = useState(false)
  const [entries, setEntries] = useState<DiffEntry[]>([])
  const [busy, setBusy] = useState(false)
  const planId = travel.sourcePlanId
  const spaceId = travel.sourcePlanSpaceId
  if (!planId || !spaceId || travel.canEdit === false) return null

  const check = async () => {
    setBusy(true)
    try {
      const res = await fetch(apiUrl('/api/spaces/' + spaceId + '/plans/' + planId + '/sync'), {
        credentials: 'include',
      })
      const json = (await res.json().catch(() => ({}))) as { diff?: { entries?: DiffEntry[] }; error?: string }
      if (!res.ok) throw new Error(json.error || '检查失败')
      const list = json.diff?.entries || []
      if (list.length === 0) {
        toast.info('计划已是最新，没有需要同步的内容')
        return
      }
      setEntries(list)
      setOpen(true)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '检查失败，请重试')
    } finally {
      setBusy(false)
    }
  }

  const apply = async () => {
    setBusy(true)
    try {
      const res = await fetch(apiUrl('/api/spaces/' + spaceId + '/plans/' + planId + '/sync'), {
        method: 'POST',
        credentials: 'include',
      })
      const json = (await res.json().catch(() => ({}))) as { added?: number; updated?: number; moved?: number; error?: string }
      if (!res.ok) throw new Error(json.error || '同步失败')
      toast.success('已同步：新增 ' + (json.added || 0) + '，更新 ' + (json.updated || 0) + '，改天 ' + (json.moved || 0))
      setOpen(false)
      onReload()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '同步失败，请重试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <section className="flex items-center gap-2 rounded-[var(--m-radius-card)] border border-[var(--m-line)] bg-[var(--m-surface-solid)] px-4 py-2.5">
        <Icon icon={RefreshCw} size="sm" className="text-[var(--ui-space-accent-strong)]" />
        <p className="min-w-0 flex-1 text-[12px] leading-[17px] text-[var(--m-muted)]">
          行程来自计划。计划后来有改动时，可以把新增/改时间同步到记录。
        </p>
        <button
          type="button"
          onClick={() => void check()}
          disabled={busy}
          className="flex-none text-[12px] font-semibold text-[var(--ui-space-accent-strong)] disabled:opacity-50"
        >
          检查更新
        </button>
      </section>

      <BottomSheet open={open} onClose={() => setOpen(false)} title="同步计划更新">
        <div className="space-y-3 pb-4">
          <p className="text-[12px] leading-[17px] text-[var(--m-muted)]">
            只新增缺失的行程、更新时间和天；不会删除你在旅行中自己加的内容。
          </p>
          <ul className="max-h-[45vh] space-y-1.5 overflow-y-auto">
            {entries.map((entry, index) => (
              <li
                key={entry.title + '-' + index}
                className="flex items-center gap-2 rounded-xl bg-[var(--m-surface-2)] px-3 py-2"
              >
                <Icon icon={Sparkles} size="sm" className="text-[var(--ui-space-accent-strong)]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-[var(--m-text)]">{entry.title}</span>
                  <span className="block text-[11px] text-[var(--m-muted)]">
                    {entry.date || '未排日'} · {entry.kind === 'add' ? '新增' : entry.kind === 'move' ? '改天' : entry.changes.join('、')}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          <Button onClick={() => void apply()} loading={busy} className="w-full">
            同步到记录
          </Button>
        </div>
      </BottomSheet>
    </>
  )
}
