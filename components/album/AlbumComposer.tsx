'use client'

import { useState, type ReactNode } from 'react'
import { Loader2, Plus, Sparkles } from '@/lib/mobile/icon-system'
import { Icon } from '@/components/mobile/Icon'
import { BottomSheet } from '@/components/mobile/BottomSheet'
import { Button } from '@/components/mobile/Button'
import { createAlbum } from '@/lib/modules/offline/album-write'

/**
 * 新建相册：离线时本地乐观写 + 入同步队列（联网自动上传云端），在线直接创建。
 * 移动端不设 /admin，此即相册模块内的新建入口。
 *
 * 2026-12-02 重做（真机反馈「右上角的新建相册和底下另外两个组件重合了，没有做到很好的切换」）
 * ---------------------------------------------------------------------------
 * 旧实现自己是个 `fixed right-3 top-16 z-[120]` 的悬浮挂件，被页面直接钉在顶栏外侧：
 *  · 真机上顶栏被安全区往下推，悬浮件仍固定在 64px 处 → 正好压在「星图 / 更多」两枚
 *    按钮上，两者都点不到；
 *  · 展开后是一个 448px 宽的 `max-w-md` 卡片，390 宽机身上直接把右侧顶出去。
 * 现在拆成两件事：
 *  1. 触发器（trigger）由调用方放进正常布局流（像素页顶栏的 composerSlot，或相册区
 *     的 action 位置），几何上不再可能与别的控件重叠；
 *  2. 表单改用全 App 统一的 BottomSheet（portal + 返回键 + 键盘避让 + 安全区），
 *     宽度自适应、可下滑关闭。
 */
export default function AlbumComposer({
  onCreated,
  variant = 'icon',
}: {
  onCreated?: () => void
  /** icon：顶栏 40px 圆钮（默认）；pill：带文字的胶囊（区块 action / 空态用） */
  variant?: 'icon' | 'pill'
}) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [date, setDate] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const reset = () => {
    setTitle('')
    setDescription('')
    setDate('')
    setMessage(null)
  }

  const close = () => {
    setOpen(false)
    reset()
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    setSubmitting(true)
    setMessage(null)
    const r = await createAlbum({
      title: title.trim(),
      description: description.trim() || undefined,
      date: date || undefined,
    })
    if (r.ok) {
      setMessage({ type: 'ok', text: r.local ? '已保存到本地，联网后自动上传' : '创建成功' })
      onCreated?.()
      setTimeout(() => close(), 1200)
    } else {
      setMessage({ type: 'err', text: r.error || '创建失败' })
    }
    setSubmitting(false)
  }

  const trigger: ReactNode =
    variant === 'pill' ? (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--m-line)] bg-[var(--m-surface-solid)] px-3 text-[13px] font-bold text-[var(--m-accent-strong)] shadow-[var(--m-shadow-l1)] transition active:scale-95"
      >
        <Icon icon={Plus} size="sm" />
        新建相册
      </button>
    ) : (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="新建相册"
        title="新建相册"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--m-line)] bg-[var(--m-surface-solid)] text-[var(--m-accent-strong)] shadow-[var(--m-shadow-l1)] transition active:scale-95"
      >
        <Icon icon={Plus} size="sm" />
      </button>
    )

  return (
    <>
      {trigger}
      <BottomSheet open={open} onClose={close} title="新建相册">
        <form onSubmit={submit} className="space-y-3 pb-2">
          <label className="block">
            <span className="mb-1 block text-[13px] font-semibold text-[var(--m-muted)]">相册名称</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：洱海边的三天"
              autoFocus
              className="h-11 w-full rounded-[12px] border border-[var(--m-line)] bg-[var(--m-surface-solid)] px-3 text-[16px] text-[var(--m-text)] outline-none placeholder:text-[var(--m-muted)] focus-visible:border-[var(--m-accent)]"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[13px] font-semibold text-[var(--m-muted)]">描述（可选）</span>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="这本相册记录了什么"
              className="w-full resize-none rounded-[12px] border border-[var(--m-line)] bg-[var(--m-surface-solid)] px-3 py-2 text-[16px] text-[var(--m-text)] outline-none placeholder:text-[var(--m-muted)] focus-visible:border-[var(--m-accent)]"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[13px] font-semibold text-[var(--m-muted)]">日期（可选）</span>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="h-11 w-full rounded-[12px] border border-[var(--m-line)] bg-[var(--m-surface-solid)] px-3 text-[16px] text-[var(--m-text)] outline-none focus-visible:border-[var(--m-accent)]"
            />
          </label>

          {message && (
            <p
              role="status"
              aria-live="polite"
              className={`flex items-center gap-1.5 text-[13px] font-semibold ${
                message.type === 'ok' ? 'text-[var(--m-success)]' : 'text-[var(--m-danger)]'
              }`}
            >
              <Icon icon={Sparkles} size="sm" />
              {message.text}
            </p>
          )}

          <Button
            type="submit"
            block
            size="lg"
            icon={submitting ? Loader2 : Plus}
            loading={submitting}
            disabled={submitting || !title.trim()}
            className="mt-1"
          >
            保存
          </Button>
        </form>
      </BottomSheet>
    </>
  )
}