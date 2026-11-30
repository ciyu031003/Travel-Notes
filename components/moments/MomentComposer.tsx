'use client'

import { useEffect, useState } from 'react'
import { Send, Loader2, Sparkles, Feather } from 'lucide-react'
import { Icon } from '@/components/mobile/Icon'
import { createMoment } from '@/lib/modules/offline/moment-write'
import { apiUrl } from '@/lib/api-base'
import { cn } from '@/lib/utils'
import { Users } from '@/lib/mobile/icon-system'

interface SpaceOption {
  id: number
  name: string
}

/**
 * 碎碎念发布器：离线时本地乐观写 + 入同步队列（联网自动上传云端），在线直接发布。
 *
 * 2026-12-01：可绑定空间。空间内成员可见并可在详情页点赞/留言。
 * 默认选中「我的第一个空间」（服务端口径一致：未传 spaceId 时默认绑定最早加入的空间），
 * 用户可以显式选「不绑定空间」——那条只对本人/公开可见，不再进空间动态。
 */
export default function MomentComposer({
  onCreated,
  className,
}: {
  onCreated?: () => void
  className?: string
}) {
  const [content, setContent] = useState('')
  const [tags, setTags] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [spaces, setSpaces] = useState<SpaceOption[]>([])
  /** '' = 不绑定空间；undefined 表示还没读到空间列表（默认跟服务端一致） */
  const [spaceId, setSpaceId] = useState<string>('')

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const res = await fetch(apiUrl('/api/spaces'), { credentials: 'include' })
        if (!res.ok) return
        const json = (await res.json()) as { spaces?: SpaceOption[] }
        if (!alive) return
        const list = Array.isArray(json?.spaces) ? json.spaces : []
        setSpaces(list)
        // 默认绑定当前空间（第一个空间）——与「发在当前空间」的产品语义一致
        if (list.length > 0) setSpaceId(String(list[0].id))
      } catch {
        // 未登录/网络异常：不显示空间选择，退回不绑定
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!content.trim()) return
    setSubmitting(true)
    setMessage(null)
    const tagArr = tags.split(',').map((t) => t.trim()).filter(Boolean)
    const boundSpaceId = spaceId === '' ? null : Number(spaceId)
    const r = await createMoment(content.trim(), tagArr.length > 0 ? tagArr : null, boundSpaceId)
    if (r.ok) {
      setContent('')
      setTags('')
      setMessage({ type: 'ok', text: r.local ? '已保存到本地，联网后自动上传' : '发布成功' })
      onCreated?.()
    } else {
      setMessage({ type: 'err', text: r.error || '发布失败' })
    }
    setSubmitting(false)
  }

  const activeSpaceName = spaces.find((s) => String(s.id) === spaceId)?.name

  return (
    <form
      onSubmit={submit}
      className={cn(
        'mb-8 rounded-2xl border border-travel-sakura/50 bg-white/80 p-5 shadow-[0_16px_40px_-24px_rgba(168,95,58,0.45)] backdrop-blur-sm transition-colors focus-within:border-travel-bloom/70 focus-within:shadow-[0_18px_44px_-22px_rgba(168,95,58,0.5)] dark:border-travel-accent/20 dark:bg-shell-surface/70',
        className,
      )}
    >
      <div className="mb-2 flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-travel-sakura to-travel-bloom text-white shadow-xs">
          <Icon icon={Feather} size="sm" />
        </span>
        <span className="text-sm font-semibold text-travel-inkStrong dark:text-shell-text">
          写下此刻
        </span>
      </div>
      <textarea
        value={content}
        onChange={(e) => setContent(e.target.value)}
        rows={3}
        maxLength={2000}
        placeholder="记录此刻的想法、灵感或小确幸…"
        className="min-h-[76px] w-full resize-none rounded-2xl bg-travel-sakura/20 px-4 py-3 text-[15px] leading-7 text-travel-ink outline-none transition-colors placeholder:text-travel-sand/70 focus:bg-travel-sakura/30 dark:bg-travel-accent/10 dark:text-shell-text dark:placeholder:text-shell-faint dark:focus:bg-travel-accent/15"
      />
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="标签（逗号分隔，可选）"
            className="min-w-0 flex-1 rounded-full border border-transparent bg-travel-sakura/30 px-4 py-2.5 text-xs text-travel-ink outline-none transition-colors placeholder:text-travel-sand/60 focus-visible:border-travel-bloom/50 dark:bg-travel-accent/10 dark:text-shell-text dark:placeholder:text-shell-faint"
          />
          {spaces.length > 0 && (
            <label className="flex min-w-0 items-center gap-1.5 rounded-full border border-transparent bg-travel-sakura/30 px-3 py-1.5 text-xs text-travel-ink dark:bg-travel-accent/10 dark:text-shell-text">
              <Icon icon={Users} size="sm" tone="muted" />
              <span className="sr-only">可见空间</span>
              <select
                aria-label="选择可见空间"
                value={spaceId}
                onChange={(e) => setSpaceId(e.target.value)}
                className="min-w-0 max-w-[10rem] bg-transparent py-1 text-xs text-travel-ink outline-none dark:text-shell-text"
              >
                <option value="">不绑定空间</option>
                {spaces.map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <button
          type="submit"
          disabled={submitting || !content.trim()}
          className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-travel-accent to-travel-accentStrong px-5 text-sm font-semibold text-white shadow-[0_10px_24px_-10px_rgba(168,95,58,0.6)] transition-all hover:shadow-[0_12px_28px_-10px_rgba(168,95,58,0.7)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
        >
          {submitting ? <Icon icon={Loader2} size="sm" className="animate-spin" /> : <Icon icon={Send} size="sm" />}
          发布
        </button>
      </div>
      {activeSpaceName && (
        <p className="mt-2 flex items-center gap-1 text-[11px] text-travel-sand dark:text-shell-faint">
          <Icon icon={Users} size="sm" tone="faint" />
          「{activeSpaceName}」的成员可见，并可点赞留言
        </p>
      )}
      {message && (
        <p className={`mt-3 flex items-center gap-1.5 text-xs ${message.type === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
          <Icon icon={Sparkles} size="sm" />
          {message.text}
        </p>
      )}
    </form>
  )
}
