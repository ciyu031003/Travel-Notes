'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Bell,
  Bookmark,
  CalendarDays,
  ChartColumn,
  ChevronRight,
  Clock,
  Download,
  Images,
  LogOut,
  NotebookPen,
  Plane,
  RefreshCw,
  Settings,
  Sparkles,
  Ticket,
  Users,
} from 'lucide-react'
import ProfileHero from '@/components/social/ProfileHero'
import { Modal } from '@/components/ui/Modal'
import { apiUrl } from '@/lib/api-base'
import { performLogout } from '@/lib/client/logout'
import { spaceDetailHref, travelDetailHref } from '@/lib/routes'
import { PullToRefresh } from '@/components/mobile/PullToRefresh'
import { ListSection, ListRow } from '@/components/mobile/ListRow'
import VersionCheckRow from '@/components/mobile/VersionCheckRow'
import ExportArchiveDialog from '@/components/me/ExportArchiveDialog'
import { Icon } from '@/components/mobile/Icon'
import { base64ToBytes, extFromMime } from '@/lib/media/pick-image'
import { spaceTypeIconOf, spaceTypeLabelOf } from '@/lib/mobile/space-system'
import type { SpaceCardData } from '@/components/space/SpaceCard'

/**
 * 「我的」页（R1 重构）。
 *
 * 定位调整：这里是**账号与设置的归属地 + 一份旅行档案摘要**，不再是第二个内容页。
 * 因此删掉了「我的旅行故事」瀑布流与「我的记忆」四宫格 —— 旅行内容在 `/travel`、
 * 画册在 `/album`、旅行圈在 `/circle`，「我的」只留：
 *   ① 档案头图（头像 / 名号 / 三统计）
 *   ② 快捷区（票据 / 收藏 / 通知 / 看板）
 *   ③ 我的空间（情侣/家人/朋友一起经营）
 *   ④ 记录与设置（常驻页面内的两段列表，见「E · 我的页精简」）
 *
 * 2026-12-01（E · 我的页精简）：右上角三横线打开的**半屏抽屉整体移除**。
 * 原因：抽屉里的「数据看板 / 通知 / 票据 / 收藏」与页面快捷区完全重复，而
 * 它带的是**整层浮层**（遮罩 + 焦点陷阱 + 一层 portal）—— 为了几个重复入口，
 * 用户每次都要多一步，并且抽屉里独特的入口（画册 / 时间线 / 碎碎念 / 设置）
 * 在页面里再没有别的落点。现在把这些**不重复**的入口直接铺回页面（记录 / 设置两段），
 * 其余（相册锁 / 深夜模式 / 导出 / 管理后台 / 版本 / 退出）统一收口到 `/me/settings`，
 * 同一件事只留一个入口 —— 页面里不再有第二份「看板/通知」。
 *
 * 口径修复见 `lib/modules/social/profile.service.ts`：那三个统计数字此前读的是旧文章表
 * （`Post(type='travel')`），App 里建的旅行一个都没算进去。
 */

interface MeProfile {
  id: number
  username: string
  nickname: string | null
  bio: string | null
  avatarUrl: string | null
  coverUrl: string | null
  coverFocusX: number | null
  coverFocusY: number | null
  accountId: string | null
  createdAt: string | null
  summary: {
    travelCount: number
    placeCount: number
    photoCount: number
    travelDays: number | null
    momentCount: number
    favoriteCount: number
    likeCount: number
    provinceCount: number
    /** 统计来源：travel（我名下的旅行）/ legacy（旧文章兜底） */
    source?: { travelRows: number; legacyPosts: number; used: 'travel' | 'legacy' }
  }
  companionStats?: Array<{ name: string; relation: string | null; count: number }>
  recentTravel: { id: number; title: string; slug: string; location: string | null; date: string | null; coverUrl: string | null; photoCount: number } | null
  upcomingTravel: {
    id: number
    title: string
    slug: string
    location: string | null
    startDate: string | null
    daysUntilStart: number
    coverUrl: string | null
  } | null
  capabilities: {
    isOwner: boolean
    canManageContent: boolean
    canManageSocial: boolean
    canManageSettings: boolean
    canManageSpace: boolean
    canViewAudit: boolean
  }
}

const DEFAULT_BIO = '把走过的路，变成值得记住的故事。'

export default function MeHome({ initial }: { initial: MeProfile }) {
  const router = useRouter()
  const [profile, setProfile] = useState<MeProfile>(initial)
  const [unread, setUnread] = useState(0)
  const [showEdit, setShowEdit] = useState(false)
  const [nickname, setNickname] = useState(initial.nickname || '')
  const [bio, setBio] = useState(initial.bio || '')
  const [saving, setSaving] = useState(false)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [uploadingCover, setUploadingCover] = useState(false)
  const [error, setError] = useState('')
  /**
   * 我的空间：进页面时拉一次，按「旅程文章」同一套横向卡片渲染。
   * null = 还在加载（占位），[] = 确实没有空间（给创建引导）。
   */
  const [spaces, setSpaces] = useState<SpaceCardData[] | null>(null)
  const avatarInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    let alive = true
    fetch(apiUrl('/api/spaces'), { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!alive) return
        setSpaces(Array.isArray(j?.spaces) ? (j.spaces as SpaceCardData[]) : [])
      })
      .catch(() => {
        if (alive) setSpaces([])
      })
    return () => {
      alive = false
    }
  }, [])

  const displayName = profile.nickname || profile.username
  const bioText = profile.bio || DEFAULT_BIO

  useEffect(() => {
    fetch(apiUrl('/api/social/notifications?page=1&pageSize=1'), { credentials: 'include' })
      .then((r) => r.json())
      .then((j) => {
        if (j.data?.unread != null) setUnread(j.data.unread)
      })
      .catch(() => {})
  }, [])

  const refreshAll = useCallback(async () => {
    try {
      const r = await fetch(apiUrl('/api/me'), { credentials: 'include' })
      const j = await r.json()
      if (j?.data) setProfile(j.data)
    } catch {
      // 保留现有档案
    }
  }, [])

  const saveProfile = async () => {
    setSaving(true)
    setError('')
    try {
      const res = await fetch(apiUrl('/api/me/profile'), {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nickname, bio }),
      })
      const json = await res.json()
      if (res.ok && json.data) {
        setProfile((p) => ({ ...p, nickname: json.data.nickname, bio: json.data.bio }))
        setShowEdit(false)
      } else {
        setError(json.error || '保存失败')
      }
    } catch {
      setError('网络错误')
    } finally {
      setSaving(false)
    }
  }

  /** 头像上传（原生壳走 pickImage，Web 走 file input，两条路径归一） */
  const uploadAvatar = useCallback(async (file: File | null, picked?: { base64: string; mimeType: string }) => {
    setUploadingAvatar(true)
    setError('')
    try {
      const form = new FormData()
      if (picked) {
        const bytes = base64ToBytes(picked.base64)
        form.append('avatar', new Blob([bytes as unknown as BlobPart], { type: picked.mimeType }), `avatar.${extFromMime(picked.mimeType)}`)
      } else if (file) {
        form.append('avatar', file)
      } else {
        return
      }
      const res = await fetch(apiUrl('/api/me/avatar'), { method: 'POST', credentials: 'include', body: form })
      const json = await res.json()
      if (res.ok && json.data) setProfile((p) => ({ ...p, avatarUrl: json.data.avatarUrl }))
      else setError(json.error || '头像上传失败')
    } catch {
      setError('网络错误')
    } finally {
      setUploadingAvatar(false)
      if (avatarInputRef.current) avatarInputRef.current.value = ''
    }
  }, [])

  const onPickAvatarFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    void uploadAvatar(e.target.files?.[0] ?? null)
  }

  /** 头图上传：原生壳用 pickImage（相机/相册），Web 用 file input */
  const uploadCover = useCallback(async (file: File | null, picked?: { base64: string; mimeType: string }) => {
    setUploadingCover(true)
    setError('')
    try {
      const form = new FormData()
      if (picked) {
        const bytes = base64ToBytes(picked.base64)
        form.append('cover', new Blob([bytes as unknown as BlobPart], { type: picked.mimeType }), `cover.${extFromMime(picked.mimeType)}`)
      } else if (file) {
        form.append('cover', file)
      } else {
        return
      }
      const res = await fetch(apiUrl('/api/me/cover'), { method: 'POST', credentials: 'include', body: form })
      const json = await res.json()
      if (res.ok && json.data) {
        setProfile((p) => ({
          ...p,
          coverUrl: json.data.coverUrl,
          coverFocusX: json.data.coverFocusX,
          coverFocusY: json.data.coverFocusY,
        }))
      } else {
        setError(json.error || '头图上传失败')
      }
    } catch {
      setError('网络错误')
    } finally {
      setUploadingCover(false)
    }
  }, [])

  const coveredFileRef = useRef<HTMLInputElement | null>(null)

  /**
   * 退出登录必须走共享 performLogout（M-1 / P1-22）：此前的裸 fetch + push
   * 不停同步引擎、不清本地库——引擎继续回放队列，无 Cookie 的请求全部 401，
   * 4xx 规则会把尚未上传的离线创作批量打成 DEAD（用户内容永久丢失）。
   * 见 lib/client/logout.ts。
   */
  const logout = async () => {
    await performLogout()
    router.push('/login')
  }

  /**
   * 导出记忆档案（2026-10-15 重做）。
   *
   * 原先点一下就直接下载 zip：用户既不知道会导出什么、也没得选（不能只导某一次旅行，
   * 也不能选保存位置）。现在改为**居中弹窗**，先选旅行与形式，再让用户选保存路径
   * （见 ExportArchiveDialog）。
   */
  const [exportOpen, setExportOpen] = useState(false)
  const exportArchive = () => {
    setExportOpen(true)
  }

  const heroData = {
    username: profile.username,
    displayName,
    accountId: profile.accountId,
    bio: bioText,
    avatarUrl: profile.avatarUrl,
    coverUrl: profile.coverUrl,
    coverFocusX: profile.coverFocusX,
    coverFocusY: profile.coverFocusY,
    stats: {
      travelCount: profile.summary.travelCount,
      placeCount: profile.summary.placeCount,
      photoCount: profile.summary.photoCount,
    },
    provinceCount: profile.summary.provinceCount,
  }

  const upcoming = profile.upcomingTravel

  return (
    <div className="m-mobile-page m-bottom-nav-safe bg-[var(--ui-social-bg)] text-[var(--ui-social-text)]">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-[420px] bg-[radial-gradient(60%_60%_at_50%_-10%,rgba(232,179,106,0.10),transparent_65%),radial-gradient(40%_40%_at_100%_0%,rgba(126,147,173,0.05),transparent_60%)]" />

      <div className="m-safe-top relative mx-auto max-w-2xl lg:max-w-6xl px-4 pb-6 sm:px-6 sm:pt-8">
        <PullToRefresh onRefresh={refreshAll}>
          {/* 移动端：与 Demo 一致的眉标 + 大标题 + 通知 / 菜单 */}
          {/* 顶部安全区由外层容器统一提供（避免双重 padding 把右上角图标压下去） */}
          <header className="flex items-start gap-3 px-[18px] pb-3 md:hidden">
            <div className="min-w-0 flex-1">
              <p className="m2-eyebrow">甜途 · 我的</p>
              <h1 className="m2-page-title">我的</h1>
              <p className="m2-page-sub truncate">{displayName}</p>
            </div>
            <Link
              href="/me/notifications"
              aria-label="通知"
              className="m-pressable relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--ui-social-surface)] text-[var(--ui-social-muted)] ring-1 ring-[var(--ui-social-line)]"
            >
              <Icon icon={Bell} size="md" />
              {unread > 0 && (
                <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[var(--danger)] ring-2 ring-[var(--ui-social-surface)]" />
              )}
            </Link>
          </header>

          <header className="mb-5 hidden items-center justify-between gap-3 md:flex">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--ui-social-accent)]">My Archive</p>
              <h1 className="mt-1.5 truncate text-[26px] font-semibold leading-none tracking-tight">我的</h1>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Link
                href="/me/notifications"
                aria-label="通知"
                className="relative flex h-11 w-11 items-center justify-center rounded-full text-[var(--ui-social-muted)] ring-1 ring-[var(--ui-social-line)] transition hover:text-[var(--ui-social-text)]"
              >
                <Icon icon={Bell} size="md" />
                {unread > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[var(--ui-social-accent)]" />
                )}
              </Link>
            </div>
          </header>

          {/* ① 档案头图 */}
          <section className="m-enter">
            <ProfileHero
              data={heroData}
              uploadingCover={uploadingCover}
              uploadingAvatar={uploadingAvatar}
              onPickAvatar={() => avatarInputRef.current?.click()}
              onPickCover={() => coveredFileRef.current?.click()}
              onEditProfile={() => {
                setNickname(profile.nickname || '')
                setBio(profile.bio || '')
                setError('')
                setShowEdit(true)
              }}
              onRecordTravel={() => router.push('/travel/new')}
              onOpenAlbum={() => router.push('/album')}
            />
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              aria-label="选择头像图片"
              className="hidden"
              onChange={onPickAvatarFile}
            />
            <input
              ref={coveredFileRef}
              type="file"
              accept="image/*"
              aria-label="选择头图图片"
              className="hidden"
              onChange={(e) => void uploadCover(e.target.files?.[0] ?? null)}
            />
          </section>

          {/*
            快捷区：票据 / 收藏 / 通知 / 看板。
            「空间」入口删除（E 需求）：下面「我的空间」区块已经有完整列表，
            同一个页面里再放一个「空间」快捷按钮只会把视线从列表上带走。
            删掉后按四列重新排布，不留空位。
          */}
          <section className="m-enter mt-4 grid grid-cols-4 gap-2 md:hidden">
            {/* 旅程票据夹：每段归档旅程自动生成的机票/高铁票/火车票 */}
            <Link href="/tickets" className="m2-quick">
              <span className="m2-icon-box m2-tone-peach">
                <Icon icon={Ticket} size="md" />
              </span>
              <span className="m2-quick-label">票据</span>
            </Link>
            <Link href="/me/favorites" className="m2-quick">
              <span className="m2-icon-box m2-tone-pink">
                <Icon icon={Bookmark} size="md" />
              </span>
              <span className="m2-quick-label">收藏</span>
            </Link>
            <Link href="/me/notifications" className="m2-quick">
              <span className="relative m2-icon-box m2-tone-honey">
                <Icon icon={Bell} size="md" />
                {unread > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--danger)] px-1 text-[10px] font-semibold text-white">
                    {unread > 99 ? '99+' : unread}
                  </span>
                )}
              </span>
              <span className="m2-quick-label">通知</span>
            </Link>
            <Link href="/dashboard" className="m2-quick">
              <span className="m2-icon-box m2-tone-mint">
                <Icon icon={ChartColumn} size="md" />
              </span>
              <span className="m2-quick-label">看板</span>
            </Link>
          </section>

          {/* 下一趟未出发的旅行（有才显示） */}
          {upcoming && (
            <Link
              href={travelDetailHref(upcoming.slug)}
              className="m-enter m-press mt-4 flex items-center gap-3 rounded-[1.4rem] bg-[var(--ui-social-surface)] p-4 ring-1 ring-[var(--ui-social-line)]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--ui-social-accent-soft)] text-[var(--ui-social-accent)]">
                <Icon icon={Plane} size="md" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{upcoming.title}</span>
                <span className="mt-0.5 block text-xs text-[var(--ui-social-muted)]">
                  {upcoming.location ? `${upcoming.location} · ` : ''}
                  {upcoming.daysUntilStart === 0 ? '今天出发' : `还有 ${upcoming.daysUntilStart} 天出发`}
                </span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--ui-social-accent)]">
                <Icon icon={Clock} size="sm" />
                准备中
              </span>
            </Link>
          )}

          {/* ② 我的空间：已创建的空间按「旅程文章」同一套横向卡片铺开 */}
          <section className="m-enter mt-6">
            <div className="m2-section-head">
              <h2 className="m2-section-title">我的空间</h2>
              <Link href="/space" className="text-[13px] font-semibold text-[var(--m-accent-strong)]">
                全部
              </Link>
            </div>

            {spaces === null ? (
              <div className="mt-3 space-y-3">
                <div className="m2-card h-[126px] animate-pulse" />
              </div>
            ) : spaces.length === 0 ? (
              <Link
                href="/space"
                className="m-press mt-3 flex w-full items-center gap-3 rounded-[var(--m-radius-card)] bg-[var(--m-surface-solid)] p-4 ring-1 ring-[var(--m-line)]"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--m-accent-soft)] text-[var(--m-accent-strong)]">
                  <Icon icon={Users} size="md" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-semibold">还没有共享空间</span>
                  <span className="mt-0.5 block text-[12px] text-[var(--m-muted)]">
                    邀请 TA 一起经营旅行记录，创建后会像旅程一样出现在这里
                  </span>
                </span>
                <Icon icon={ChevronRight} size="sm" tone="faint" />
              </Link>
            ) : (
              <div className="mt-3 space-y-3">
                {spaces.map((space) => (
                  <article key={space.id} className="m-enter m2-card overflow-hidden">
                    <Link href={spaceDetailHref(space.slug)} className="m2-trip-row">
                      <span className="m2-trip-thumb space-hero flex items-center justify-center">
                        {space.coverThumbUrl || space.coverUrl ? (
                          // 用户上传的空间背景：等比例缩放铺满方形图标（「我的」页左侧小图标）
                          <img
                            src={space.coverThumbUrl || space.coverUrl || ''}
                            alt=""
                            loading="lazy"
                            className="space-thumb-photo"
                          />
                        ) : (
                          <span className="text-[var(--ui-space-accent-text)]">
                            <Icon icon={spaceTypeIconOf(space.spaceType)} size="lg" />
                          </span>
                        )}
                      </span>
                      <span className="min-w-0 flex-1 py-1">
                        <span className="flex items-center gap-2">
                          <span className="m2-pill m2-pill-pink">{spaceTypeLabelOf(space.spaceType)}</span>
                          <span className="truncate text-[11px] text-[var(--m-faint)]">
                            {space.memberCount} 位成员
                          </span>
                        </span>
                        <span className="mt-2 block truncate text-[16px] font-bold leading-snug">
                          {space.name}
                        </span>
                        <span className="mt-1 line-clamp-1 block text-[11px] text-[var(--m-muted)]">
                          {space.description || '一起记录，各自上色'}
                        </span>
                        <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--m-faint)]">
                          <span>旅行 {space.travelCount ?? 0}</span>
                          <span>相册 {space.albumCount ?? 0}</span>
                          <span>照片 {space.mediaCount ?? 0}</span>
                        </span>
                        <span className="mt-2 block text-[11px] font-semibold text-[var(--m-accent-strong)]">
                          打开空间
                          <Icon icon={ChevronRight} size="sm" className="ml-0.5 inline align-[-2px]" />
                        </span>
                      </span>
                    </Link>
                  </article>
                ))}
              </div>
            )}
          </section>

          {/* 同行者聚合（弱化呈现，不抢三统计的位置） */}
          {profile.companionStats && profile.companionStats.length > 0 && (
            <section className="m-enter mt-6">
              <div className="flex items-center gap-3 px-1">
                <h2 className="text-sm font-medium uppercase tracking-[0.2em] text-[var(--ui-social-accent-strong)]">和 TA 们去过</h2>
                <div className="h-px flex-1 bg-[var(--ui-social-line)]" />
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {profile.companionStats.map((c) => (
                  <span
                    key={c.name}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ui-social-surface)] px-3 py-1.5 text-xs ring-1 ring-[var(--ui-social-line)]"
                  >
                    <span className="max-w-[8rem] truncate">{c.name}</span>
                    {c.relation && <span className="text-[var(--ui-social-muted)]">· {c.relation}</span>}
                    <span className="tabular-nums text-[var(--ui-social-accent)]">×{c.count}</span>
                  </span>
                ))}
              </div>
            </section>
          )}

          {/*
            记录与设置：常驻页面内的两段列表（替代原先右上角三横线抽屉）。
            只放**页面上没有重复入口**的几项：
              · 「票据 / 收藏 / 通知 / 看板」快捷区已有，不再重复；
              · 「旅行圈 / 旅程」在底部 tab，也不再重复；
              · 相册锁 / 深夜模式 / 管理后台 / 版本 / 退出统一收口在 /me/settings。
          */}
          <ListSection title="记录" flush className="m-enter mt-6">
            <ListRow
              icon={Images}
              tone="blush"
              title="旅行画册"
              description="把每一段旅程装订成册"
              href="/album"
            />
            <ListRow
              icon={CalendarDays}
              tone="sun"
              title="时间线"
              description="按年份回顾走过的路"
              href="/timeline"
            />
            <ListRow
              icon={NotebookPen}
              tone="clay"
              title="碎碎念"
              description="路上的心情与灵感"
              href="/moments"
            />
          </ListSection>

          <ListSection title="设置" flush className="m-enter mt-6">
            <ListRow
              icon={Settings}
              tone="accent"
              title="账号设置"
              description="资料、密码、纪念日与深夜模式"
              href="/me/settings"
            />
            <ListRow
              icon={RefreshCw}
              tone="neutral"
              title="数据与同步"
              description="离线内容与同步状态"
              href="/sync"
            />
            <ListRow
              icon={Download}
              tone="clay"
              title="导出记忆档案"
              description="选一次旅行，导出成分享卡片或完整档案"
              onClick={exportArchive}
            />
            {/* 版本：显示当前版本 + 手动检测更新（原先只在抽屉「关于」里） */}
            <VersionCheckRow />
          </ListSection>

          <button
            type="button"
            onClick={logout}
            className="m-press m-enter mt-6 flex w-full items-center justify-center gap-2 rounded-[var(--m-radius-card)] bg-[var(--ui-social-surface)] py-3.5 text-[13px] font-medium text-[var(--ui-social-muted)] ring-1 ring-[var(--ui-social-line)]"
          >
            <Icon icon={LogOut} size="sm" />
            退出登录
          </button>

          {error && <p className="mt-4 px-1 text-sm text-[var(--danger-soft)]">{error}</p>}

          <p className="mt-4 text-center text-[11px] text-[var(--ui-social-muted)]">
            <Sparkles className="mr-1 inline align-[-2px]" size={11} />
            甜途 · 把走过的路，变成值得记住的故事
          </p>
        </PullToRefresh>
      </div>

      {/* 导出记忆档案：居中弹窗（选旅行 → 选形式 → 选保存位置） */}
      {exportOpen && <ExportArchiveDialog onClose={() => setExportOpen(false)} />}

      <Modal
        open={showEdit}
        onClose={() => setShowEdit(false)}
        className="max-w-sm bg-[var(--ui-social-surface)] ring-1 ring-[var(--ui-social-line)] dark:bg-[var(--ui-social-surface)]"
        title="编辑资料"
      >
        <p className="mb-3 text-xs text-[var(--ui-social-muted)]">账号名 @{profile.username} 只能在后台修改。</p>
        <label className="mb-1.5 block text-xs text-[var(--ui-social-muted)]">昵称</label>
        <input
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          maxLength={24}
          placeholder="输入 1-24 位昵称"
          className="w-full rounded-xl bg-[var(--ui-social-bg)] px-4 py-3 text-sm text-[var(--ui-social-text)] outline-none ring-1 ring-[var(--ui-social-line)] transition focus-visible:ring-[var(--ui-social-accent)]"
        />
        <label className="mb-1.5 mt-4 block text-xs text-[var(--ui-social-muted)]">个性签名</label>
        <input
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          maxLength={120}
          placeholder="写一句话，成为你的旅行签名"
          className="w-full rounded-xl bg-[var(--ui-social-bg)] px-4 py-3 text-sm text-[var(--ui-social-text)] outline-none ring-1 ring-[var(--ui-social-line)] transition focus-visible:ring-[var(--ui-social-accent)]"
        />
        <button
          onClick={saveProfile}
          disabled={saving || !nickname.trim()}
          className="mt-4 w-full rounded-full bg-[var(--ui-social-accent)] py-3 text-sm font-semibold text-[var(--ui-social-on-accent)] transition hover:bg-[var(--ui-social-accent-strong)] disabled:opacity-50"
        >
          {saving ? '保存中…' : '保存'}
        </button>
      </Modal>
    </div>
  )
}