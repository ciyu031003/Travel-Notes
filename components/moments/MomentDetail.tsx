'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Loader2, Inbox, Quote, Send } from 'lucide-react'
import { LargeTitle } from '@/components/mobile/LargeTitle'
import { Button } from '@/components/mobile/Button'
import { Icon } from '@/components/mobile/Icon'
import { MessageCircle, Users } from '@/lib/mobile/icon-system'
import LikeButton from '@/components/like/LikeButton'
import { apiUrl } from '@/lib/api-base'
import { formatDate } from '@/lib/utils'

interface MomentDetailData {
  id: number
  content: string
  tags: string[] | null
  createdAt: string
  isPublic: boolean
  spaceId: number | null
  spaceName: string | null
  commentCount: number
  likeCount: number
}

interface CommentItem {
  id: number
  username: string
  content: string
  createdAt: string
}

function formatRelativeTime(dateStr: string): string {
  const date = new Date(dateStr)
  const diff = Date.now() - date.getTime()
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days} 天前`
  return formatDate(dateStr)
}

/**
 * 碎碎念详情（2026-12-01）：独立页 + query 参数（/moments/detail?id=...），
 * 与 /travel/detail?slug= 同一「静态壳 + 客户端取数」模式，便于本地壳静态导出。
 *
 * 权限与列表同源：公开的碎碎念任何登录用户都能点进来看/点赞/留言；
 * 绑定空间的内容只对该空间成员可见（接口 404，不泄露存在性）。
 */
export default function MomentDetail({ momentId }: { momentId: string }) {
  const [moment, setMoment] = useState<MomentDetailData | null>(null)
  const [comments, setComments] = useState<CommentItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState('')
  const [posting, setPosting] = useState(false)
  const [postError, setPostError] = useState('')

  const load = useCallback(async () => {
    if (!momentId) return
    setLoading(true)
    setError('')
    try {
      const [detailRes, commentsRes] = await Promise.all([
        fetch(apiUrl(`/api/moments/${momentId}`), { credentials: 'include' }),
        fetch(apiUrl(`/api/moments/${momentId}/comments`), { credentials: 'include' }),
      ])
      if (!detailRes.ok) {
        setError(detailRes.status === 404 ? '这条碎碎念不存在，或你不在它所属的空间里' : '读取失败，请稍后重试')
        return
      }
      const detailJson = (await detailRes.json()) as { data?: { moment?: MomentDetailData } }
      setMoment(detailJson?.data?.moment ?? null)
      const commentsJson = commentsRes.ok
        ? ((await commentsRes.json()) as { data?: { comments?: CommentItem[] } })
        : null
      setComments(commentsJson?.data?.comments ?? [])
    } catch {
      setError('网络错误，请重试')
    } finally {
      setLoading(false)
    }
  }, [momentId])

  useEffect(() => {
    void load()
  }, [load])

  const submitComment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!draft.trim() || posting) return
    setPosting(true)
    setPostError('')
    try {
      const res = await fetch(apiUrl(`/api/moments/${momentId}/comments`), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: draft.trim() }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setPostError(res.status === 401 ? '登录后才能留言' : json?.error || '留言失败')
        return
      }
      setDraft('')
      await load()
    } catch {
      setPostError('网络错误，请重试')
    } finally {
      setPosting(false)
    }
  }

  return (
    <div className="m-mobile-page m-safe-top m-bottom-nav-safe bg-[var(--m-bg)] text-[var(--m-text)]">
      <LargeTitle
        title="碎碎念"
        eyebrow="甜途 · 随笔"
        subtitle={moment?.spaceName ? `来自「${moment.spaceName}」` : '生活里的灵光与随想'}
        back="/moments"
      />

      <div className="space-y-4 px-4 pb-10">
        {loading && (
          <div className="m2-card flex items-center justify-center gap-2 py-10 text-[13px] text-[var(--m-muted)]">
            <Icon icon={Loader2} size="sm" className="animate-spin" />
            正在读取…
          </div>
        )}

        {!loading && error && (
          <div className="m2-card flex flex-col items-center gap-3 py-10 text-center">
            <Icon icon={Inbox} size="md" className="text-[var(--m-faint)]" />
            <p className="text-[13px] text-[var(--m-muted)]">{error}</p>
            <Link
              href="/moments"
              className="m-pressable inline-flex min-h-11 items-center rounded-full bg-[var(--m-surface-2)] px-4 text-[13px] font-medium text-[var(--m-text)]"
            >
              回到碎碎念
            </Link>
          </div>
        )}

        {!loading && moment && (
          <>
            <article className="m2-card relative overflow-hidden p-5">
              <Icon icon={Quote} size="sm" className="mb-2 text-[var(--m-accent)]" />
              <p className="whitespace-pre-wrap break-words text-[15px] leading-7 text-[var(--m-text)]">
                {moment.content}
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-[var(--m-faint)]">
                  {formatRelativeTime(moment.createdAt)}
                </span>
                {moment.spaceName && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--m-surface-2)] px-2 py-0.5 text-[11px] font-medium text-[var(--m-muted)]">
                    <Icon icon={Users} size="sm" tone="faint" />
                    {moment.spaceName} · 成员可见
                  </span>
                )}
                {moment.isPublic && (
                  <span className="rounded-full bg-[var(--m-tone-mint-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--m-tone-mint-fg)]">
                    公开
                  </span>
                )}
                {moment.tags && moment.tags.length > 0 && (
                  <span className="flex gap-1.5 flex-wrap">
                    {moment.tags.map((tag) => (
                      <span key={tag} className="m2-pill m2-pill-pink">
                        #{tag}
                      </span>
                    ))}
                  </span>
                )}
              </div>
              <div className="mt-4 flex items-center gap-2 border-t border-[var(--m-line)] pt-3">
                <LikeButton targetType="moment" targetId={String(moment.id)} size="sm" />
                <span className="inline-flex min-h-[40px] items-center gap-1 px-2 text-[12px] text-[var(--m-muted)]">
                  <Icon icon={MessageCircle} size="sm" tone="muted" />
                  <span className="tabular-nums">{comments.length}</span>
                </span>
              </div>
            </article>

            <section id="comments" className="m2-card p-4">
              <div className="flex items-center gap-2">
                <Icon icon={MessageCircle} size="sm" className="text-[var(--m-accent)]" />
                <h2 className="text-[15px] font-semibold">留言</h2>
                <span className="text-[11px] text-[var(--m-faint)]">{comments.length}</span>
              </div>

              {comments.length === 0 ? (
                <p className="mt-3 text-[13px] text-[var(--m-muted)]">
                  还没有留言，说点什么吧
                </p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {comments.map((c) => (
                    <li key={c.id} className="rounded-xl bg-[var(--m-surface-2)] px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-semibold text-[var(--m-text)]">
                          {c.username}
                        </span>
                        <span className="shrink-0 text-[11px] text-[var(--m-faint)]">
                          {formatRelativeTime(c.createdAt)}
                        </span>
                      </div>
                      <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-5 text-[var(--m-text)]">
                        {c.content}
                      </p>
                    </li>
                  ))}
                </ul>
              )}

              <form onSubmit={submitComment} className="mt-4">
                <label htmlFor="moment-comment" className="sr-only">
                  写下留言
                </label>
                <textarea
                  id="moment-comment"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  rows={2}
                  maxLength={500}
                  placeholder="写下你的留言…"
                  className="min-h-[64px] w-full resize-none rounded-xl bg-[var(--m-surface-2)] px-3 py-2.5 text-[13px] leading-5 text-[var(--m-text)] outline-none placeholder:text-[var(--m-faint)] focus-visible:ring-2 focus-visible:ring-[var(--m-accent)]"
                />
                {postError && (
                  <p role="alert" className="mt-2 text-[13px] text-[var(--m-danger)]">
                    {postError}
                  </p>
                )}
                <div className="mt-2 flex justify-end">
                  <Button type="submit" size="md" loading={posting} disabled={!draft.trim()} icon={Send}>
                    发表留言
                  </Button>
                </div>
              </form>
            </section>
          </>
        )}
      </div>
    </div>
  )
}
