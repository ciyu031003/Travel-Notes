'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { ArrowLeft, BookOpen, CalendarDays, ChevronRight, Loader2, Image as ImageIcon, Flag, Ban, Check, X, WifiOff, Pencil, Trash2 } from 'lucide-react'
import { Icon } from '@/components/mobile/Icon'
import { cn } from '@/lib/utils'
import { toast } from '@/lib/mobile/toast-store'
import { hapticLight } from '@/lib/mobile/haptics'
import SocialBar from './SocialBar'
import CommentPanel from './CommentPanel'
import SocialAvatar from '@/components/social/SocialAvatar'
import PhotoViewer from '@/components/album/PhotoViewer'
import PhotoDeck from '@/components/mobile/PhotoDeck'
import SocialThemeToggle from '@/components/social/SocialThemeToggle'
import { useCloseOnBack } from '@/hooks/use-close-on-back'
import { apiUrl } from '@/lib/api-base'
import { readWithFallback } from '@/lib/modules/offline/repository'
import { readLocalSocialPostById } from '@/lib/modules/offline/social-read'
import { removeFeedCachePost } from '@/lib/modules/offline/social-feed-cache'
import { circleUserHref, travelDetailHref } from '@/lib/routes'
import { goBackOrHome } from '@/lib/navigation'
import { MobilePageShell } from '@/components/mobile/MobilePageShell'
import { BottomSheet } from '@/components/mobile/BottomSheet'

interface PostDetailData {
  id: number
  postId: number | null
  travelId: number | null
  title: string
  summary: string | null
  coverUrl: string | null
  location: string | null
  startDate: string | null
  endDate: string | null
  dayCount: number
  photoCount: number
  author: { id: number; username: string; nickname?: string | null; avatarUrl?: string | null } | null
  likeCount: number
  commentCount: number
  favoriteCount: number
  isLiked: boolean
  isFavorited: boolean
  publishedAt: string | null
  slug: string | null
  photos: string[]
  canEdit: boolean
  /** 按天游记（R2）：没有绑定 Travel 的历史帖为空数组 */
  days?: TripDay[]
  /** 是否已屏蔽该作者（服务端状态，支持取消屏蔽且跨会话保持） */
  isBlocked?: boolean
  canSuggest?: boolean
}

type PostDetailErrorKind = 'not-found' | 'unauthorized' | 'forbidden' | 'network'

interface PostDetailFailure {
  kind: PostDetailErrorKind
  message: string
}

class PostDetailHttpError extends Error {
  kind: PostDetailErrorKind

  constructor(kind: PostDetailErrorKind, message: string) {
    super(message)
    this.kind = kind
  }
}

interface TripDay {
  date: string | null
  title: string | null
  summary: string | null
  itinerary: { id: number; title: string; type: string; startTime: string | null; locationName: string | null }[]
  memories: { id: number; title: string; content: string | null; mood: string | null; photos: { id: number; url: string }[] }[]
  photos: { id: number; url: string }[]
}

/** 行程类型 → 中文（与 ItineraryEditor 的选项一致） */
const ITINERARY_TYPE_LABEL: Record<string, string> = {
  SPOT: '景点',
  RESTAURANT: '餐厅',
  HOTEL: '住宿',
  TRANSPORT: '交通',
  ACTIVITY: '活动',
  OTHER: '其他',
}

/** `2026-09-02` → `9月2日`（按天章节的日期副标题） */
function formatDayDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  return `${d.getMonth() + 1}月${d.getDate()}日`
}

export default function PostDetail({ postId }: { postId: number }) {
  const router = useRouter()
  const [post, setPost] = useState<PostDetailData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<PostDetailFailure | null>(null)
  const [showComments, setShowComments] = useState(false)
  const [viewerIndex, setViewerIndex] = useState<number | null>(null)
  const [showReport, setShowReport] = useState(false)
  const [reportReason, setReportReason] = useState('')
  const [reporting, setReporting] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [blockBusy, setBlockBusy] = useState(false)
  const [offline, setOffline] = useState(false)
  const [showEdit, setShowEdit] = useState(false)
  const [editTitle, setEditTitle] = useState('')
  const [editSummary, setEditSummary] = useState('')
  const [editSaving, setEditSaving] = useState(false)
  const [editError, setEditError] = useState('')
  const [uploading, setUploading] = useState(false)
  const photoInputRef = useRef<HTMLInputElement | null>(null)

  // 两个页内弹窗（举报 / 编辑旅行故事）此前未接返回键：按返回=整页退出，
  // 编辑中的表单内容随之丢失。开着的弹窗压入历史，返回键先关弹窗。
  useCloseOnBack(showReport, () => setShowReport(false))
  useCloseOnBack(showEdit, () => setShowEdit(false))

  /** 拉取/重拉详情（失败态的重试按钮也用它，失败时把错误文案带出来） */
  const reload = useCallback(async () => {
    setError(null)
    setLoading(true)
    try {
      const result = await readWithFallback<PostDetailData>(
        async () => {
          const res = await fetch(apiUrl('/api/social/posts/' + postId), { credentials: 'include' })
          if (!res.ok) {
            const payload = await res.json().catch(() => ({}))
            if (res.status === 404) {
              // 已删除/已下架：顺手把这篇从旅行圈本地缓存剔除，避免离线 Feed 继续展示死链
              void removeFeedCachePost(postId)
              throw new PostDetailHttpError('not-found', payload.error || '这条旅行故事不存在或已取消公开')
            }
            if (res.status === 401) {
              throw new PostDetailHttpError('unauthorized', payload.error || '登录后才能查看这篇旅行故事')
            }
            if (res.status === 403) {
              throw new PostDetailHttpError('forbidden', payload.error || '你没有权限查看这篇旅行故事')
            }
            throw new PostDetailHttpError('network', '服务暂时不可用，请稍后重试')
          }
          const json = await res.json()
          if (!json.data) throw new Error(json.error || '帖子不存在')
          return json.data as PostDetailData
        },
        async () => {
          const local = await readLocalSocialPostById(postId)
          return local as PostDetailData | null
        },
      )
      setPost(result.data)
      // 屏蔽状态以服务端为准（本地缓存可能过期）：重进页面仍显示"已屏蔽该作者"
      setBlocked(!!result.data.isBlocked)
      setOffline(result.source === 'local')
    } catch (e) {
      setPost(null)
      setError(
        e instanceof PostDetailHttpError
          ? { kind: e.kind, message: e.message }
          : { kind: 'network', message: '网络开小差了，请检查连接后重试' },
      )
    } finally {
      setLoading(false)
    }
  }, [postId])

  useEffect(() => {
    void reload()
  }, [reload])

  /**
   * 列表上的「评论数」入口会带 `?comments=1` 进来（见 `lib/routes.circlePostCommentsHref`）：
   * 落地即展开评论抽屉，用户不必落地后再找一次评论按钮。
   *
   * 为什么读 `window.location` 而不是 `useSearchParams()`：本地壳是 `output: 'export'`
   * 的静态站，该 hook 在静态导出下要求包一层 Suspense 边界（否则构建期报错）；
   * 这里只需要读一个只读参数，不该为它引入那个约束。
   */
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (new URLSearchParams(window.location.search).get('comments') === '1') setShowComments(true)
  }, [])


  const REPORT_REASONS = ['不当内容', '广告/引流', '侵犯隐私', '虚假信息', '其他'] as const

  const submitReport = async () => {
    if (!reportReason.trim() || reporting) return
    setReporting(true)
    try {
      const res = await fetch(apiUrl('/api/social/posts/' + postId + '/report'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: reportReason.trim() }),
      })
      if (!res.ok) throw new Error('report failed')
      toast.success('举报已提交，我们会在 24 小时内处理')
      setShowReport(false)
      setReportReason('')
    } catch {
      toast.error('举报失败，请稍后重试')
    } finally {
      setReporting(false)
    }
  }

  /**
   * 屏蔽 / 取消屏蔽作者（可切换，2026-10-12 修复）。
   *
   * 修复前：只有 POST（屏蔽），点了就本地置 true 且**不可逆**，也不读服务端状态 ——
   * 于是"退出软件再进来"又显示成未屏蔽（真机反馈的两个现象）。
   * 现在：POST=屏蔽、DELETE=取消屏蔽，乐观更新 + 失败回滚 + 轻触觉反馈。
   */
  const toggleBlockAuthor = async () => {
    if (!post?.author || blockBusy) return
    const next = !blocked
    void hapticLight()
    setBlocked(next)
    setBlockBusy(true)
    try {
      const res = await fetch(apiUrl('/api/social/users/' + post.author.id + '/block'), {
        method: next ? 'POST' : 'DELETE',
        credentials: 'include',
      })
      if (!res.ok) {
        setBlocked(!next) // 回滚
        toast.error(next ? '屏蔽失败，请重试' : '取消屏蔽失败，请重试')
      } else {
        toast.success(next ? '已屏蔽该作者，TA 的内容不再出现' : '已取消屏蔽该作者')
      }
    } catch {
      setBlocked(!next)
      toast.error('网络错误，请重试')
    } finally {
      setBlockBusy(false)
    }
  }

  const refreshPost = async () => {
    try {
      const res = await fetch(apiUrl('/api/social/posts/' + postId), { credentials: 'include' })
      if (!res.ok) return
      const json = await res.json()
      if (json.data) {
        setPost(json.data)
        setOffline(false)
      }
    } catch {}
  }

  const openEdit = () => {
    if (!post) return
    setEditTitle(post.title)
    setEditSummary(post.summary || '')
    setEditError('')
    setShowEdit(true)
  }

  const saveEdit = async () => {
    if (!post || editSaving) return
    const title = editTitle.trim()
    if (!title) {
      setEditError('标题不能为空')
      return
    }
    setEditSaving(true)
    setEditError('')
    try {
      const res = await fetch(apiUrl('/api/social/posts/' + post.id), {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, summary: editSummary.trim() }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.data) {
        setEditError(json.error || '保存失败')
        return
      }
      setPost(json.data)
      setShowEdit(false)
    } catch {
      setEditError('网络错误')
    } finally {
      setEditSaving(false)
    }
  }

  const uploadImages = async (files: FileList | File[]) => {
    if (!post?.postId || uploading) return
    const list = Array.from(files)
    if (list.length === 0) return
    setUploading(true)
    setEditError('')
    try {
      const form = new FormData()
      list.forEach((f) => form.append('files', f))
      form.append('postId', String(post.postId))
      const res = await fetch(apiUrl('/api/upload'), { method: 'POST', credentials: 'include', body: form })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setEditError(json.error || '图片上传失败')
        return
      }
      await refreshPost()
      if (photoInputRef.current) photoInputRef.current.value = ''
    } catch {
      setEditError('图片上传失败')
    } finally {
      setUploading(false)
    }
  }

  const deleteImage = async (url: string) => {
    if (!post?.postId) return
    const path = (() => {
      try { return new URL(url, window.location.origin).pathname } catch { return url }
    })()
    try {
      const res = await fetch(apiUrl('/api/upload'), {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: path }),
      })
      if (!res.ok) {
        const json = await res.json().catch(() => ({}))
        setEditError(json.error || '图片删除失败')
        return
      }
      await refreshPost()
    } catch {
      setEditError('图片删除失败')
    }
  }

  if (loading) {
    return <PostDetailSkeleton />
  }
  if (error || !post) {
    const failure = error || { kind: 'not-found' as const, message: '这条旅行故事不存在或已取消公开' }
    const isMissing = failure.kind === 'not-found'
    const needsLogin = failure.kind === 'unauthorized'
    const isForbidden = failure.kind === 'forbidden'
    const canRetry = !isMissing && !needsLogin && !isForbidden
    const loginHref = typeof window === 'undefined'
      ? '/login?redirect=%2Fcircle'
      : `/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`
    // 失败时**保留 URL**（不 redirect），并把两条出路摆在眼前。
    // 旧实现只留一句文字 + 返回旅行圈，用户以为"点开没内容"（真机反馈的现象之一）。
    return (
      <MobilePageShell
        className="bg-[var(--ui-social-bg)] text-[var(--ui-social-text)]"
        contentClassName="flex min-h-[calc(100dvh-var(--m-safe-top))] flex-col items-center justify-center gap-4 px-6 pb-[calc(96px+env(safe-area-inset-bottom))] text-center md:pb-6"
        bottomNavSafe={false}
      >
        <Icon icon={WifiOff} size="lg" tone="faint" />
        <h1 className="text-base font-semibold text-[var(--ui-social-text)]">
          {isMissing
            ? '这篇旅行故事不存在或已取消公开'
            : needsLogin
              ? '登录后才能查看'
              : isForbidden
                ? '没有查看权限'
                : '网络开小差了'}
        </h1>
        <p className="text-sm text-[var(--ui-social-text)]">{failure.message}</p>
        <p className="max-w-xs text-xs text-[var(--ui-social-faint)]">
          {isMissing
            ? '链接仍然保留，可以返回旅行圈继续浏览其他公开旅途。'
            : needsLogin
              ? '登录后会回到当前链接。'
              : isForbidden
                ? '内容可能已调整可见范围，可以返回旅行圈浏览公开内容。'
                : '链接仍然保留，网络恢复后可以重试。'}
        </p>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          {canRetry && (
            <button
              type="button"
              onClick={() => {
                setError(null)
                setLoading(true)
                void reload()
              }}
              className="rounded-full bg-[var(--ui-social-accent)] px-5 py-2.5 text-sm font-medium text-[var(--ui-social-on-accent)]"
            >
              重试
            </button>
          )}
          {needsLogin && (
            <Link
              href={loginHref}
              className="rounded-full bg-[var(--ui-social-accent)] px-5 py-2.5 text-sm font-medium text-[var(--ui-social-on-accent)]"
            >
              去登录
            </Link>
          )}
          <Link
            href="/circle"
            className="rounded-full px-5 py-2.5 text-sm text-[var(--ui-social-muted)] ring-1 ring-[var(--ui-social-line)]"
          >
            返回旅行圈
          </Link>
        </div>
      </MobilePageShell>
    )
  }

  const dateText = (post.startDate ? post.startDate.slice(0, 10) : '') + (post.endDate && post.endDate !== post.startDate ? ' ~ ' + post.endDate.slice(0, 10) : '')
  const authorName = post.author ? post.author.nickname || post.author.username : '旅行者'
  const days = post.days ?? []

  /**
   * 相册数组：封面优先入列，并去掉与封面重复的照片（避免第一张出现两次）。
   * 堆叠相册与全屏 PhotoViewer **共用同一个数组**，否则 onOpen(i) 传出的下标
   * 会在两个数组之间错位（点第 2 张却打开第 3 张）。
   */
  const gallery = post.coverUrl
    ? [post.coverUrl, ...(post.photos || []).filter((p) => p !== post.coverUrl)]
    : post.photos || []
  /** 有没有可展示的封面 —— 决定桌面端走「左图右文」还是单栏（见下方版面注释） */
  const hasGallery = gallery.length > 0

  return (
    <MobilePageShell
      className="bg-[var(--ui-social-bg)] pb-[calc(112px+env(safe-area-inset-bottom))] text-[var(--ui-social-text)] md:pb-28"
      contentClassName="relative mx-auto max-w-3xl px-4 pb-6 md:max-w-5xl"
      bottomNavSafe={false}
    >
      <div className="circle-story-glow" aria-hidden="true" />
      {/*
        顶部安全区（2026-10-12 修复）：/circle/* 在 LayoutContent 里走的是
        「不挂 Navbar」分支（页面自带 header），因此**顶部安全区必须由本页自己负责**。
        此前只有 py-6，标题栏会与手机状态栏重叠 —— 返回键、编辑、深浅模式切换
        被状态栏压住一部分（真机反馈的 bug）。改用与其它移动页一致的 m-safe-top。
      */}
      {/* 桌面端放宽到 max-w-5xl：正文改成「左图右文」的杂志式对开，窄容器放不下两栏 */}
        {offline && (
          <div className="mb-4 flex items-center justify-center gap-1.5 rounded-full bg-[var(--ui-social-accent-soft)] px-4 py-1.5 text-xs text-[var(--ui-social-accent)]">
            <Icon icon={WifiOff} size="sm" />
            离线模式：显示已缓存的帖子内容
          </div>
        )}
        <header className="mb-7 flex items-center gap-3">
          {/*
            返回「上一级」而不是固定回 /circle：
            从旅行详情或他人主页点进来的用户，期望回到**来路**。
            无应用内历史（分享链接/通知直达）时才落到 /circle（见 lib/navigation.ts）。
          */}
          <button
            type="button"
            onClick={() => { void hapticLight(); goBackOrHome(router, '/circle') }}
            aria-label="返回上一级"
            className="m-nav-icon"
          >
            <Icon icon={ArrowLeft} size="md" />
          </button>
          <span className="m-nav-eyebrow">旅行圈</span>
          <div className="ml-auto flex items-center gap-2">
            {post.canEdit && (
              <button
                type="button"
                onClick={openEdit}
                className="m-nav-toolbar-action"
              >
                <Icon icon={Pencil} size="sm" />编辑
              </button>
            )}
            <SocialThemeToggle className="m-nav-icon" />
          </div>
        </header>

        {/*
          顶部图片：堆叠相册（2026-10-12 改造）—— 单张 16:10 封面时，多图要进"旅行照片"
          九宫格才看得到；现在左右滑动**或**上下滑动都能切图，点击当前卡打开全屏查看器，
          单图时退化为普通封面（组件内部处理）。

          版面（2026-10-17 精修）：桌面端「左图右文」—— 照片是这类内容的主角，
          让它独立占据左栏并给一层"纸面"底，右栏集中标题 / 元信息 / 作者 / 摘要 / 动作。
          此前是单列 3xl：桌面上顶部一张 4:5 巨图，下面一长条窄文字，
          页面像被拉长的手机截图，宽屏的横向空间完全浪费。
          移动端仍是单列（图在上、文在下）——窄屏分栏只会两边都憋屈。
        */}
        {/* 只有**真有封面**时才分两栏：没有图的故事若仍按两栏排，正文会被塞进左半栏，
            右半栏空着 —— 那种"半页空白"比单栏更难看，所以这里按有无图切换版面。 */}
        <div className={cn(hasGallery && 'md:grid md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] md:items-start md:gap-10')}>
          {gallery.length > 0 && (
            <div className="circle-story-stack">
              {/* 2026-11-24：换成 3D 卡片牌堆（拖拽/左右滑动＝切换，点顶卡看大图）。
                  与下方「旅行照片」列表共用 gallery 数组，下标不会错位。 */}
              <PhotoDeck
                images={gallery}
                alt={post.title}
                onOpen={(i) => setViewerIndex(i)}
              />
            </div>
          )}

          <div className={cn('m2-card mt-8 p-5', hasGallery && 'md:mt-1')}>
            {post.location && <div className="text-xs font-medium uppercase tracking-[0.08em] text-[var(--ui-social-accent)]">{post.location}</div>}
            <h1 className="mt-3 text-[26px] font-bold leading-[32px] tracking-[-0.03em] text-[var(--m-text)] sm:text-4xl">{post.title}</h1>

            {/* 元信息改胶囊：与旅行圈卡片上的 chip 语言一致，也比裸文字更好扫读 */}
            <div className="mt-5 flex flex-wrap items-center gap-2">
              {dateText && (
                <span className="circle-story-pill"><Icon icon={CalendarDays} size="sm" />{dateText}</span>
              )}
              {/* 张数与天数合成一枚：390px 下三枚胶囊会折成三行，两枚刚好排得下 */}
              <span className="circle-story-pill">
                <Icon icon={ImageIcon} size="sm" />
                {post.photoCount} 张{post.dayCount > 0 ? ` · ${post.dayCount} 天` : ''}
              </span>
            </div>

            {post.author && (
              <Link
                href={circleUserHref(post.author.id) ?? '/circle'}
                className="circle-story-card mt-6 flex items-center gap-3 p-3 transition-colors hover:border-[var(--ui-social-line-strong)]"
              >
                <SocialAvatar name={authorName} avatarUrl={post.author.avatarUrl} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-[var(--ui-social-text)]">{authorName}</span>
                  <span className="mt-0.5 block text-xs text-[var(--ui-social-faint)]">公开的旅行故事</span>
                </span>
                <Icon icon={ChevronRight} size="sm" tone="faint" />
              </Link>
            )}

            {post.summary && (
              <p className="mt-6 whitespace-pre-line text-base leading-relaxed text-[var(--ui-social-muted)]">{post.summary}</p>
            )}

            {/*
              动作条装进一张"纸"里：点赞 / 评论 / 收藏 / 分享是本页唯一的一等操作，
              此前四个胶囊裸贴在正文流里，读起来像正文的一部分。放在右栏底部，
              让「图 - 标题 - 元信息 - 作者 - 摘要 - 操作」成为一个完整的阅读单元。
            */}
            <div className="circle-story-card mt-7 p-3">
              <SocialBar
                postId={post.id}
                likeCount={post.likeCount}
                favoriteCount={post.favoriteCount}
                commentCount={post.commentCount}
                liked={post.isLiked}
                favorited={post.isFavorited}
                onOpenComments={() => setShowComments(true)}
              />
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-[var(--ui-social-faint)]">
              <button type="button" onClick={() => setShowReport(true)} className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 transition hover:text-[var(--ui-social-text)]"><Icon icon={Flag} size="sm" />举报</button>
              {post.author && (
                <button
                  type="button"
                  onClick={toggleBlockAuthor}
                  disabled={blockBusy}
                  aria-pressed={blocked}
                  className={cn(
                    // 触达 ≥44px（规范 §8）：此前 py-1.5 只有约 28px 高
                    'm-pressable inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-xs transition-colors disabled:opacity-60',
                    blocked
                      ? 'bg-[var(--ui-social-accent-soft)] text-[var(--ui-social-accent)]'
                      : 'ring-1 ring-[var(--ui-social-line)] hover:text-[var(--ui-social-text)]',
                  )}
                >
                  <Icon icon={blocked ? Check : Ban} size="sm" />
                  {blocked ? '已屏蔽 · 点击取消' : '屏蔽作者'}
                </button>
              )}
            </div>

            {post.slug && (
              <Link
                href={travelDetailHref(post.slug)}
                className="mt-5 inline-flex items-center gap-2 rounded-full bg-[var(--ui-social-accent-soft)] px-4 py-2.5 text-sm font-medium text-[var(--ui-social-accent)] transition-colors hover:bg-[var(--ui-social-accent)] hover:text-[var(--ui-social-on-accent)]"
              >
                <Icon icon={BookOpen} size="sm" />
                查看完整旅行记录
              </Link>
            )}
          </div>
        </div>

        {post.photos && post.photos.length > 1 && (
          <section className="mt-14" aria-label="旅行照片">
            <SectionHeading label="旅行照片" count={`共 ${post.photos.length} 张`} />
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {post.photos.map((src, i) => (
                <button key={i} type="button" onClick={() => setViewerIndex(i)} className="group relative aspect-square overflow-hidden rounded-xl bg-[var(--ui-social-surface2)] ring-1 ring-[var(--ui-social-line)]">
                  <Image src={src} alt={`${post.title} 第 ${i + 1} 张`} fill sizes="(max-width: 768px) 50vw, 25vw" className="object-cover transition-transform duration-500 group-hover:scale-105" />
                </button>
              ))}
            </div>
          </section>
        )}

        {/*
          按天游记（R2）：这是「点开别人的旅行」的主体内容。
          此前详情页只有封面 + 一段摘要 + 照片墙，别人根本看不到「旅行」本身。
          数据只包含公开回忆（服务端按 Memory.visibility 过滤），私密内容不下发。
        */}
        {days.length > 0 && <TripDayList days={days} />}

      <BottomSheet open={showReport} onClose={() => setShowReport(false)} title="举报该旅行" scrim="strong">
        <div className="space-y-4 pb-[calc(env(safe-area-inset-bottom)+8px)]">
          <p className="text-[13px] leading-5 text-[var(--ui-social-muted)]">
            请选择原因。恶意举报会伤害创作者，我们只会处理真实违规内容。
          </p>
          <div className="flex flex-wrap gap-2">
            {REPORT_REASONS.map((reason) => (
              <button
                key={reason}
                type="button"
                onClick={() => setReportReason(reason)}
                className={cn(
                  'min-h-10 rounded-full px-3.5 text-[13px] transition-colors',
                  reportReason === reason
                    ? 'bg-[var(--ui-social-accent)] text-[var(--ui-social-on-accent)]'
                    : 'bg-[var(--ui-social-surface2)] text-[var(--ui-social-muted)] ring-1 ring-[var(--ui-social-line)]',
                )}
              >
                {reason}
              </button>
            ))}
          </div>
          <textarea
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            placeholder="补充说明（选填）"
            rows={3}
            className="w-full rounded-xl bg-[var(--ui-social-bg)] px-3 py-2 text-[16px] text-[var(--ui-social-text)] outline-none ring-1 ring-[var(--ui-social-line)] focus-visible:ring-[var(--ui-social-accent)]"
          />
          <p className="text-[12px] leading-5 text-[var(--ui-social-faint)]">
            提交即表示你确认内容违反
            <Link href="/terms#community" className="mx-1 underline">社区规范</Link>
            ，处理结果可在通知中查看。
          </p>
          <button
            onClick={submitReport}
            disabled={reporting || !reportReason.trim()}
            className="m-pressable min-h-12 w-full rounded-full bg-[var(--ui-social-accent)] py-3 text-sm font-medium text-[var(--ui-social-on-accent)] transition-colors disabled:opacity-40"
          >
            {reporting ? '提交中…' : '提交举报'}
          </button>
        </div>
      </BottomSheet>
      {showEdit && (
        <div className="fixed inset-0 z-[80]">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setShowEdit(false)} />
          <div className="absolute left-1/2 top-1/2 max-h-[88vh] w-[92%] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[1.6rem] bg-[var(--ui-social-surface)] p-5 ring-1 ring-[var(--ui-social-line)]">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold">编辑旅行故事</h3>
              <button type="button" onClick={() => setShowEdit(false)} className="text-[var(--ui-social-muted)] transition hover:text-[var(--ui-social-text)]" aria-label="关闭编辑"><Icon icon={X} size="md" /></button>
            </div>

            <label className="mb-1.5 block text-xs text-[var(--ui-social-muted)]">标题</label>
            <input
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              maxLength={255}
              placeholder="输入标题"
              className="w-full rounded-xl bg-[var(--ui-social-bg)] px-4 py-3 text-[16px] text-[var(--ui-social-text)] outline-none ring-1 ring-[var(--ui-social-line)] transition focus-visible:ring-[var(--ui-social-accent)]"
            />

            <label className="mb-1.5 mt-4 block text-xs text-[var(--ui-social-muted)]">内容 / 摘要</label>
            <textarea
              value={editSummary}
              onChange={(e) => setEditSummary(e.target.value)}
              rows={5}
              placeholder="写下这次旅行的故事…"
              className="w-full resize-none rounded-xl bg-[var(--ui-social-bg)] px-4 py-3 text-[16px] text-[var(--ui-social-text)] outline-none ring-1 ring-[var(--ui-social-line)] transition focus-visible:ring-[var(--ui-social-accent)]"
            />

            {post.postId != null ? (
              <div className="mt-5">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs text-[var(--ui-social-muted)]">旅行照片</span>
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    disabled={uploading}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ui-social-surface)] px-3 py-1.5 text-xs text-[var(--ui-social-accent)] ring-1 ring-[var(--ui-social-line)] transition hover:ring-[var(--ui-social-accent)] disabled:opacity-50"
                  >
                    {uploading ? <Icon icon={Loader2} size="sm" className="animate-spin" /> : <Icon icon={ImageIcon} size="sm" />}
                    上传图片
                  </button>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => { if (e.target.files) uploadImages(e.target.files) }}
                  />
                </div>

                {post.photos.length > 0 ? (
                  <div className="grid grid-cols-3 gap-2">
                    {post.photos.map((src) => (
                      <div key={src} className="group relative aspect-square overflow-hidden rounded-xl bg-[var(--ui-social-surface2)] ring-1 ring-[var(--ui-social-line)]">
                        <img src={src} alt="" width={400} height={400} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                        <button
                          type="button"
                          onClick={() => deleteImage(src)}
                          aria-label="删除图片"
                          className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white opacity-0 transition group-hover:opacity-100"
                        >
                          <Icon icon={Trash2} size="sm" tone="inverse" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-xl bg-[var(--ui-social-bg)] px-4 py-6 text-center text-xs text-[var(--ui-social-faint)]">还没有照片，点击“上传图片”添加。</p>
                )}
              </div>
            ) : (
              <p className="mt-4 rounded-xl bg-[var(--ui-social-bg)] px-4 py-4 text-xs text-[var(--ui-social-faint)]">图片请在旅行详情中统一管理。</p>
            )}

            {editError && <p className="mt-3 text-sm text-[var(--danger-soft)]">{editError}</p>}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowEdit(false)}
                className="rounded-full px-5 py-2.5 text-sm text-[var(--ui-social-muted)] ring-1 ring-[var(--ui-social-line)] transition hover:text-[var(--ui-social-text)]"
              >
                取消
              </button>
              <button
                type="button"
                onClick={saveEdit}
                disabled={editSaving || uploading}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ui-social-accent)] px-5 py-2.5 text-sm font-medium text-[var(--ui-social-on-accent)] transition hover:bg-[var(--ui-social-accent-strong)] disabled:opacity-50"
              >
                {editSaving ? <Icon icon={Loader2} size="sm" className="animate-spin" /> : null}
                保存
              </button>
            </div>
          </div>
        </div>
      )}
      {showComments && (
        <CommentPanel
          postId={post.id}
          onClose={() => setShowComments(false)}
          // 删除评论后详情页的评论数立即跟着变（此前要重新进页面才更新）
          onCountChange={(delta) =>
            setPost((prev) => (prev ? { ...prev, commentCount: Math.max(0, prev.commentCount + delta) } : prev))
          }
        />
      )}
      {viewerIndex !== null && post.photos.length > 0 && (
        <PhotoViewer images={gallery.map((src) => ({ src, alt: post.title }))} index={viewerIndex} onClose={() => setViewerIndex(null)} onIndexChange={setViewerIndex} />
      )}
    </MobilePageShell>
  )
}

/**
 * 详情首帧骨架屏（R2）。
 *
 * 旧实现是整页居中的「加载中…」+ 转圈 —— 在真机弱网下这一帧会停留可见，
 * 用户体感就是"点了没反应 / 跳到别处了"。骨架屏与真实布局同构（封面 / 标题 / 作者 / 动作条），
 * 数据到达时不会跳版。
 * 做法参考 usememos/memos 的 `ProfileHeader` / `ProfileHeaderSkeleton` 共用外壳思路（MIT）。
 */
function PostDetailSkeleton() {
  return (
    // 骨架与真实布局同构（2026-10-17 随版面对齐）：桌面端也是「左图右文」两栏，
    // 否则数据到达时正文会从一列跳成两列 —— 骨架屏的意义就是"不跳版"。
    <MobilePageShell
      className="bg-[var(--ui-social-bg)] pb-[calc(112px+env(safe-area-inset-bottom))] md:pb-28"
      contentClassName="relative mx-auto max-w-3xl px-4 pb-6 md:max-w-5xl"
      bottomNavSafe={false}
    >
        <div className="mb-7 flex items-center gap-3">
          <div className="h-11 w-11 animate-pulse rounded-full bg-[var(--ui-social-surface2)]" />
          <div className="h-3 w-16 animate-pulse rounded bg-[var(--ui-social-surface2)]" />
        </div>
        <div className="md:grid md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] md:gap-10">
          <div className="aspect-[4/5] w-full animate-pulse rounded-[24px] bg-[var(--ui-social-surface2)]" />
          <div className="mt-8 md:mt-1">
            <div className="h-3 w-20 animate-pulse rounded bg-[var(--ui-social-surface2)]" />
            <div className="mt-3 h-7 w-3/4 animate-pulse rounded bg-[var(--ui-social-surface2)]" />
            <div className="mt-5 flex flex-wrap gap-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-8 w-24 animate-pulse rounded-full bg-[var(--ui-social-surface2)]" />
              ))}
            </div>
            <div className="mt-6 h-16 w-full animate-pulse rounded-2xl bg-[var(--ui-social-surface2)]" />
            <div className="mt-4 h-16 w-full animate-pulse rounded bg-[var(--ui-social-surface2)]" />
            <div className="mt-7 h-14 w-full animate-pulse rounded-2xl bg-[var(--ui-social-surface2)]" />
          </div>
        </div>
    </MobilePageShell>
  )
}

/**
 * 分节标题（旅行照片 / 按天回顾共用）。
 *
 * 抽成组件而不是各写一遍：这两处原先一处是 `<h2>` + 一条 flex-1 细线，
 * 另一处在同样结构后又补了个「N 天」，字距、线宽、计数位置都开始漂移 ——
 * 同一页里的同级标题必须长得一模一样，否则"精致"是假的。
 */
function SectionHeading({ label, count }: { label: string; count?: string }) {
  return (
    <div className="circle-story-heading mb-5">
      <h2 className="circle-story-heading-label">{label}</h2>
      <span className="circle-story-heading-rule" aria-hidden="true" />
      {count && <span className="circle-story-heading-count">{count}</span>}
    </div>
  )
}

/**
 * 按天游记（只读）。
 *
 * 与 `components/travel/TravelTimeline.tsx` 是"同构不同权"的一对：
 * 那边是作者编辑态（有「记一笔 / 添加行程」），这里是**读者视角**，不能有任何写入口。
 * 数据由服务端按 `Memory.visibility = PUBLIC` 过滤，前端只管渲染。
 */
function TripDayList({ days }: { days: TripDay[] }) {
  /**
   * 每天最多铺 8 张缩略图，多出来的用「+N」明确交代。
   * 旧实现直接 `slice(0, 8)`：第 9 张起**静默消失**，读者会以为那天只有 8 张照片 ——
   * 这是"少给信息"比"多给信息"更坏的一类缺陷（用户根本不知道自己漏看了）。
   */
  const PHOTOS_PER_DAY = 8

  return (
    <section className="mt-14" aria-label="按天回顾">
      <SectionHeading label="按天回顾" count={`共 ${days.length} 天`} />

      <div className="relative">
        <span className="circle-story-rail absolute bottom-2 left-[9px] top-2 w-px" aria-hidden="true" />
        <div className="space-y-5">
          {days.map((day, idx) => (
            <article key={`${day.date ?? 'day'}-${idx}`} className="relative pl-8">
              <span className="circle-story-dot absolute left-0 top-5" aria-hidden="true" />

              <div className="circle-story-day">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="circle-story-day-badge">DAY {String(idx + 1).padStart(2, '0')}</span>
                  {day.date && <span className="text-xs tabular-nums text-[var(--ui-social-muted)]">{formatDayDate(day.date)}</span>}
                  {day.title && <span className="text-sm font-medium text-[var(--ui-social-text)]">· {day.title}</span>}
                </div>
                {day.summary && <p className="mt-2 text-sm leading-relaxed text-[var(--ui-social-muted)]">{day.summary}</p>}

                {day.itinerary.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-1.5">
                    {day.itinerary.map((it) => (
                      <li
                        key={it.id}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ui-social-surface)] px-3 py-1.5 text-xs ring-1 ring-[var(--ui-social-line)]"
                      >
                        <span className="text-[var(--ui-social-accent)]">{ITINERARY_TYPE_LABEL[it.type] || '行程'}</span>
                        <span className="max-w-[12rem] truncate">{it.title}</span>
                        {it.startTime && (
                          <span className="tabular-nums text-[var(--ui-social-faint)]">
                            {new Date(it.startTime).toTimeString().slice(0, 5)}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}

                {day.photos.length > 0 && (
                  <div className="mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                    {day.photos.slice(0, PHOTOS_PER_DAY).map((p, i) => (
                      <div key={p.id} className="relative overflow-hidden rounded-lg bg-[var(--ui-social-surface2)]">
                        {/* eslint-disable-next-line @next/next/no-img-element -- 服务端已给缩略图变体，无需 next/image 再处理 */}
                        <img src={p.url} alt="" width={400} height={400} loading="lazy" decoding="async" className="aspect-square w-full object-cover" />
                        {i === PHOTOS_PER_DAY - 1 && day.photos.length > PHOTOS_PER_DAY && (
                          <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-sm font-medium tabular-nums text-white">
                            +{day.photos.length - PHOTOS_PER_DAY}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {day.memories.length > 0 && (
                  <div className="mt-3 space-y-2">
                    {day.memories.map((mem) => (
                      <div key={mem.id} className="circle-story-quote">
                        <p className="text-sm font-medium">
                          {mem.title}
                          {mem.mood && <span className="ml-1.5 text-xs font-normal text-[var(--ui-social-muted)]">· {mem.mood}</span>}
                        </p>
                        {mem.content && (
                          <p className="mt-0.5 whitespace-pre-wrap text-sm leading-relaxed text-[var(--ui-social-muted)]">{mem.content}</p>
                        )}
                        {mem.photos.length > 0 && (
                          <div className="mt-1.5 flex gap-1">
                            {mem.photos.slice(0, 3).map((p) => (
                              // eslint-disable-next-line @next/next/no-img-element -- 同上
                              <img key={p.id} src={p.url} alt="" width={48} height={48} loading="lazy" decoding="async" className="h-12 w-12 rounded-md object-cover" />
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {day.itinerary.length === 0 && day.photos.length === 0 && day.memories.length === 0 && (
                  <p className="mt-2 text-xs text-[var(--ui-social-faint)]">这一天还没有公开的记录</p>
                )}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
