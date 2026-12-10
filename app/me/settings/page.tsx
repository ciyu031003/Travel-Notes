'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  Bell,
  Download,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  Moon,
  Save,
  ShieldCheck,
  User,
  FileText,
  LifeBuoy,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { Icon } from '@/components/mobile/Icon'
import { Heart } from '@/lib/mobile/icon-system'
import { LargeTitle } from '@/components/mobile/LargeTitle'
import { ListSection, ListRow } from '@/components/mobile/ListRow'
import { BottomSheet } from '@/components/mobile/BottomSheet'
import { apiUrl } from '@/lib/api-base'
import { localDayKey, sortedLocalDayKeys } from '../_shared/local-day'
import { useApi } from '@/lib/client/use-api'
import { isMobileShell } from '@/lib/routes'
import { toast } from '@/lib/mobile/toast-store'
import { hapticLight } from '@/lib/mobile/haptics'
// BoardUI 的 Switch（真装源码 components/base/switch/switch.tsx，react-aria-components 驱动）
import { Switch } from '@/components/base/switch/switch'
import { useSessionRedirect } from '@/hooks/use-session-redirect'
import IcpLicense from '@/components/IcpLicense'
import { APP_VERSION, APP_BUILD_NUMBER } from '@/lib/app-version'
import { performLogout } from '@/lib/client/logout'

/**
 * 「账号设置」独立页（R3）。
 *
 * 为什么新增：原先「我的 → 账号设置」直接链到 `/admin/settings` ——
 *  · `/admin` 在原生壳里**没有打包**（`build-mobile.cjs` 把它移出了 app/），点进去是空白；
 *  · 后台那套是桌面界面（左侧栏 + 表格），手机上本就不好用；
 *  · 而且它没有返回键，底部 tab 又被 `LayoutContent` 排除 → 用户在移动端"无路可退"。
 *
 * 这一页只放**手机上真正会改**的几项：昵称/签名（走 `/api/me/profile`）、
 * 密码与邮箱（跳对应流程）、通知与数据（复用已有页面）、导出与退出。
 */

/** 相册锁（纪念日）状态：账号设置页直接回显，避免用户点进去才知道有没有设 */
type AlbumLockStatus =
  | { state: 'loading' }
  /** source=settings：账号里显式设过纪念日；source=record：未显式设置，服务端退回最早的纪念日记录 */
  | { state: 'set'; date: string; source: 'settings' | 'record' }
  | { state: 'unset' }
  | { state: 'error' }

interface MeInfo {
  username: string
  nickname: string | null
  bio: string | null
  accountId: string | null
  email?: string | null
  capabilities: {
    isOwner: boolean
    canManageSettings: boolean
  }
}

export default function MeSettingsPage() {
  const router = useRouter()
  const native = isMobileShell()
  /**
   * 用统一取数层：它把「中间件 307 → /login」归一成 401 ApiError，
   * 于是会话失效能被 `useSessionRedirect` 识别并送去登录页（手写 fetch 会漏掉这一步）。
   */
  const { data, error: loadError, loading, reload } = useApi<MeInfo>(apiUrl('/api/me'))
  useSessionRedirect(loadError)

  const info = data ?? null
  const [nickname, setNickname] = useState('')
  const [bio, setBio] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deletePassword, setDeletePassword] = useState('')
  const [deleteConfirm, setDeleteConfirm] = useState('')
  const [deleteError, setDeleteError] = useState('')
  const [deleting, setDeleting] = useState(false)

  /**
   * 表单回填保护（本地优先水合引入的第二批 data）。
   *
   * 现在 /api/me 会「先快照（localStorage）→ 再网络校准」两次到达；若每次都无条件回填，
   * 用户在这 100~600ms 里输入的昵称/签名会被第二次 data 覆盖掉（真机上表现为「刚打的字消失」）。
   * 因此：只在「用户还没动过表单」时回填；一旦输入，就不再用后台数据覆盖。
   */
  const formTouchedRef = useRef(false)
  useEffect(() => {
    if (!data) return
    if (formTouchedRef.current) return
    setNickname(data.nickname ?? '')
    setBio(data.bio ?? '')
  }, [data])

  /**
   * 相册锁状态：纪念相册（像素 / 银河）的解锁口令就是「纪念日」这一天的日期
   * （见 /api/verify-album-password）。1.30.1 之前这个口令只能在 /me/album-lock
   * 里改，账号设置里没有任何入口 —— 真机反馈「相册上锁了，不知道去哪改」。
   * 这里在列表里直接回显当前口令，用户不用点进去就知道自己有没有设。
   */
  const [lock, setLock] = useState<AlbumLockStatus>({ state: 'loading' })

  useEffect(() => {
    let alive = true

    const read = async () => {
      const res = await fetch(apiUrl('/api/admin/settings/anniversary'), { credentials: 'include' })
      // 401/403（会话失效 / 无权限）静默降级为「未设置」，不让整页凭空多一块错误；
      // 真正的网络或 5xx 才走 error 分支，提示用户点进去自己看。
      if (res.status === 401 || res.status === 403) {
        if (alive) setLock({ state: 'unset' })
        return
      }
      if (!res.ok) throw new Error('read failed')
      const json = (await res.json()) as { anniversaryStart?: string | null }
      /** 口令日期按本地日历日显示（与服务端校验口径一致，见 ../_shared/local-day.ts） */
      const configured =
        typeof json?.anniversaryStart === 'string' ? localDayKey(json.anniversaryStart) : ''
      if (configured) {
        if (alive) setLock({ state: 'set', date: configured, source: 'settings' })
        return
      }

      /**
       * 「账号里没填纪念日」≠「相册不设锁」：服务端在 anniversaryStart 为空时
       * 会退回最早的纪念日记录当口令（见 /api/verify-album-password）。
       * 这里补一次列表查询，回显的才是用户真正要输的那一天。
       */
      const listRes = await fetch(apiUrl('/api/anniversaries'), { credentials: 'include' })
      const listJson = listRes.ok
        ? ((await listRes.json().catch(() => null)) as { anniversaries?: { date?: string }[] } | null)
        : null
      const dates = sortedLocalDayKeys(
        Array.isArray(listJson?.anniversaries) ? listJson.anniversaries : [],
      )
      if (!alive) return
      setLock(dates.length > 0 ? { state: 'set', date: dates[0], source: 'record' } : { state: 'unset' })
    }

    read().catch(() => {
      if (alive) setLock({ state: 'error' })
    })
    return () => {
      alive = false
    }
  }, [])

  /**
   * 外观 · 深夜模式。
   *
   * 这个开关**不是新造的状态**：甜途本来就有全站明暗主题（`html.dark` +
   * `localStorage.theme`）—— 首屏由 app/layout.tsx 的内联脚本恢复，
   * Navbar / SocialThemeToggle 也写同一处。此前它只藏在顶栏图标里，
   * 「设置」里反而没有入口；这里接上 BoardUI 的 Switch（真装源码，
   * components/base/switch/switch.tsx，react-aria-components 驱动），
   * 写的是同一个 key、同一份 class，所以改完立刻全站生效
   * （ThemeColorSync 会顺手同步 meta theme-color）。
   */
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  useEffect(() => {
    const root = document.documentElement
    const read = () => setTheme(root.classList.contains('dark') ? 'dark' : 'light')
    read()
    const observer = new MutationObserver(read)
    observer.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])

  const changeTheme = (next: 'light' | 'dark') => {
    setTheme(next)
    // BoardUI Switch 只负责「请求切换」，全站状态（html.dark / colorScheme /
    // localStorage.theme）由这里统一落地 —— 与 Navbar / SocialThemeToggle 同一套语义。
    const root = document.documentElement
    root.classList.toggle('dark', next === 'dark')
    root.style.colorScheme = next
    try {
      localStorage.setItem('theme', next)
    } catch {
      // 隐私模式下 localStorage 不可写：主题本次会话仍然生效，只是不记忆
    }
    void hapticLight()
  }

  /**
   * react-aria 的 Switch 用原生 <input type=checkbox role="switch"> 的 checked
   * 表达开关态（这也符合 ARIA 规范），但甜途规范与冒烟自测都要求 role=switch 上
   * 同时能读到 aria-checked。react-aria 会过滤掉外部传入的 aria-checked，
   * 所以挂载/切换后把当前状态同步到原生 input 上，读屏与自动化口径一致。
   */
  const themeSwitchRef = useRef<HTMLLabelElement | null>(null)
  // 不写依赖数组：开关本身是数据到位后才挂载的（首屏先是骨架屏），
  // 只在 [theme] 变化时同步会漏掉「首帧浅色 + 开关后挂载」这一种情况。
  useEffect(() => {
    const input = themeSwitchRef.current?.querySelector<HTMLInputElement>('input[role="switch"]')
    input?.setAttribute('aria-checked', theme === 'dark' ? 'true' : 'false')
  })

  const lockDescription =
    lock.state === 'loading'
      ? '纪念相册（像素 / 银河）口令 · 读取中…'
      : lock.state === 'set'
        ? lock.source === 'settings'
          ? `纪念相册（像素 / 银河）口令：${lock.date}`
          : `纪念相册（像素 / 银河）口令：${lock.date}（取自纪念日记录）`
        : lock.state === 'unset'
          ? '纪念相册（像素 / 银河）未设口令 · 点此设置'
          : '纪念相册口令读取失败 · 点此查看与设置'

  const save = async () => {
    setSaving(true)
    setError('')
    try {
      const res = await fetch(apiUrl('/api/me/profile'), {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nickname, bio }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json?.error || '保存失败')
      toast.success('已保存')
      reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  /**
   * 退出登录（M-1 / P1-22）：清理顺序与"为什么必须先清本地"见
   * lib/client/logout.ts（与「我的」tab 抽屉的退出入口共用同一实现）。
   */
  const logout = async () => {
    await performLogout()
    router.push('/login')
  }

  const resetDeleteSheet = () => {
    setDeleteOpen(false)
    setDeletePassword('')
    setDeleteConfirm('')
    setDeleteError('')
  }

  /** 注销账号（App Store 5.1.1(v)）：先校验密码与确认文字，成功后清本地并回登录页。 */
  const deleteAccount = async () => {
    if (deleting) return
    if (!deletePassword) {
      setDeleteError('请输入当前密码')
      return
    }
    if (deleteConfirm.trim() !== '注销') {
      setDeleteError('请输入「注销」两个字确认')
      return
    }
    setDeleting(true)
    setDeleteError('')
    try {
      const res = await fetch(apiUrl('/api/me/account'), {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: deletePassword, confirm: '注销' }),
      })
      const json = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) throw new Error(json?.error || '注销失败，请稍后重试')
      toast.success('账号已注销')
      await performLogout()
      router.replace('/login')
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : '注销失败，请稍后重试')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="min-h-dvh bg-[var(--ui-social-bg)] pb-[calc(96px+env(safe-area-inset-bottom))] text-[var(--ui-social-text)]">
      {/* 左缘右滑返回由全局壳（LayoutContent）提供，页面不再重复挂载（一滑退两层 bug） */}
      <div className="pointer-events-none fixed inset-x-0 top-0 h-[320px] bg-[radial-gradient(55%_60%_at_50%_-10%,rgba(232,179,106,0.09),transparent_65%)]" />
      <div className="m-safe-top-16 relative mx-auto max-w-2xl px-4 pb-8 sm:px-6 sm:py-8">
        <LargeTitle title="账号设置" eyebrow="甜途 · 设置" subtitle="资料、安全与账号" back="/me" />

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-20 text-[var(--ui-social-muted)]">
            <Icon icon={Loader2} size="md" className="animate-spin" />
            <span className="text-sm">加载中…</span>
          </div>
        ) : (
          <>
            {/* 资料 */}
            <section className="mt-6 rounded-[1.4rem] bg-[var(--ui-social-surface)] p-5 ring-1 ring-[var(--ui-social-line)]">
              <div className="flex items-center gap-2">
                <Icon icon={User} size="sm" tone="accent" />
                <h2 className="text-sm font-semibold">资料</h2>
              </div>

              <div className="mt-4 space-y-1">
                <p className="text-xs text-[var(--ui-social-muted)]">账号名（不可在此修改）</p>
                <p className="text-sm">@{info?.username}</p>
                {info?.accountId && (
                  <p className="text-xs text-[var(--ui-social-muted)]">ID {info.accountId}</p>
                )}
              </div>

              <label className="mt-4 block text-xs text-[var(--ui-social-muted)]">昵称</label>
              <input
                value={nickname}
                onChange={(e) => {
                  formTouchedRef.current = true
                  setNickname(e.target.value)
                }}
                maxLength={24}
                placeholder="输入 1-24 位昵称"
                className="mt-1.5 w-full rounded-xl bg-[var(--ui-social-bg)] px-4 py-3 text-sm outline-none ring-1 ring-[var(--ui-social-line)] focus-visible:ring-[var(--ui-social-accent)]"
              />

              <label className="mt-4 block text-xs text-[var(--ui-social-muted)]">个性签名</label>
              <input
                value={bio}
                onChange={(e) => {
                  formTouchedRef.current = true
                  setBio(e.target.value)
                }}
                maxLength={120}
                placeholder="写一句话，成为你的旅行签名"
                className="mt-1.5 w-full rounded-xl bg-[var(--ui-social-bg)] px-4 py-3 text-sm outline-none ring-1 ring-[var(--ui-social-line)] focus-visible:ring-[var(--ui-social-accent)]"
              />

              {error && <p className="mt-3 text-sm text-[var(--danger-soft)]">{error}</p>}

              <button
                type="button"
                onClick={save}
                disabled={saving || !nickname.trim()}
                className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[var(--ui-social-accent)] text-sm font-semibold text-[var(--ui-social-on-accent)] transition active:scale-[0.98] disabled:opacity-50"
              >
                {saving ? <Icon icon={Loader2} size="sm" className="animate-spin" /> : <Icon icon={Save} size="sm" />}
                {saving ? '保存中…' : '保存资料'}
              </button>
            </section>

            {/* 安全 */}
            <ListSection title="安全" className="mt-6">
              <ListRow icon={KeyRound} tone="sun" title="修改密码" description="定期更换更安全" href="/admin/change-password" />
              <ListRow icon={Mail} tone="clay" title="邮箱" description={info?.email || '未绑定（用于找回密码）'} href="/admin/settings" />
            </ListSection>

            {/* 相册与纪念日：纪念相册（像素 / 银河）的解锁口令 = 纪念日 */}
            <ListSection title="相册与纪念日" className="mt-6">
              <ListRow
                icon={Heart}
                tone="blush"
                title="纪念日与相册锁"
                description={lockDescription}
                href="/me/album-lock"
              />
            </ListSection>

            {/* 外观：全站明暗主题的真实开关（同一个 localStorage.theme / html.dark） */}
            <ListSection title="外观" className="mt-6">
              <ListRow
                icon={Moon}
                tone="accent"
                title="深夜模式"
                description="深色界面，夜里看不刺眼（全站生效）"
                showChevron={false}
                trailing={
                  // BoardUI Switch：react-aria Switch（role="switch" + aria-checked），
                  // min-h-11 / min-w-11 保证 44px 触控目标；语义 token 由
                  // app/boardui-scope.css 的 .boardui-scope 容器提供（不影响全站 token）。
                  <Switch
                    ref={themeSwitchRef}
                    aria-label="深夜模式"
                    size="md"
                    isSelected={theme === 'dark'}
                    onChange={(selected) => changeTheme(selected === true ? 'dark' : 'light')}
                    className="boardui-scope min-h-11 min-w-11 shrink-0 justify-end"
                  />
                }
              />
            </ListSection>

            {/* 内容与数据 */}
            <ListSection title="内容与数据" className="mt-6">
              <ListRow icon={Bell} tone="accent" title="通知" description="评论、点赞与关注" href="/me/notifications" />
              <ListRow
                icon={Download}
                tone="clay"
                title="导出记忆档案"
                description="旅行 / 回忆 / 碎碎念 / 照片打包下载"
                onClick={async () => {
                  try {
                    const res = await fetch(apiUrl('/api/export/archive'), { credentials: 'include' })
                    if (!res.ok) throw new Error('导出失败')
                    const blob = await res.blob()
                    const url = URL.createObjectURL(blob)
                    const a = document.createElement('a')
                    a.href = url
                    a.download = 'tiantu-archive.zip'
                    document.body.appendChild(a)
                    a.click()
                    a.remove()
                    URL.revokeObjectURL(url)
                  } catch {
                    toast.error('导出失败，请稍后重试')
                  }
                }}
              />
              {/* 管理后台只在 Web 构建里存在（原生壳没打包 /admin） */}
              {info?.capabilities?.isOwner && !native && (
                <ListRow icon={ShieldCheck} tone="accent" title="管理后台" description="内容、成员与审计日志" href="/admin" />
              )}
            </ListSection>

            <ListSection title="隐私与协议" className="mt-6">
              <ListRow icon={ShieldCheck} tone="blush" title="隐私政策" description="我们收集哪些信息、如何使用与删除" href="/privacy" />
              <ListRow icon={FileText} tone="sun" title="用户协议" description="账号、社区规范与内容规则" href="/terms" />
              <ListRow icon={LifeBuoy} tone="accent" title="帮助与联系" description="常见问题、举报与客服邮箱" href="/support" />
            </ListSection>

            {/*
              关于：应用商店（小米《APP备案编号的应用内展示指南》/ 华为 / OPPO / vivo / 应用宝）
              要求 App 在「设置 - 关于」这类显著位置展示 App 备案编号，且编号可跳转工信部备案系统。
            */}
            <ListSection title="关于" className="mt-6">
              <div className="px-4 py-3.5">
                <div className="flex items-center justify-between gap-4 text-sm">
                  <span className="text-[var(--ui-social-muted)]">版本</span>
                  <span className="font-medium">甜途 v{APP_VERSION}（build {APP_BUILD_NUMBER}）</span>
                </div>
                <div className="mt-3 border-t border-[var(--ui-social-line)] pt-3">
                  <IcpLicense
                    className="text-xs text-[var(--ui-social-muted)]"
                    numberClassName="text-[var(--ui-social-muted)] hover:text-[var(--ui-social-accent)]"
                    linkClassName="text-[var(--ui-social-muted)] hover:text-[var(--ui-social-accent)]"
                  />
                </div>
              </div>
            </ListSection>

            <button
              type="button"
              onClick={logout}
              className="mt-6 flex w-full items-center justify-center gap-2 rounded-[1.4rem] bg-[var(--ui-social-surface)] py-3.5 text-sm font-medium text-[var(--ui-social-muted)] ring-1 ring-[var(--ui-social-line)] transition active:scale-[0.99]"
            >
              <Icon icon={LogOut} size="sm" />
              退出登录
            </button>

            <button
              type="button"
              onClick={() => setDeleteOpen(true)}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-[1.4rem] py-3 text-[13px] font-medium text-[var(--danger-soft)] transition active:scale-[0.99]"
            >
              <Icon icon={Trash2} size="sm" />
              注销账号
            </button>
            <p className="mt-2 text-center text-[11px] leading-5 text-[var(--ui-social-faint)]">
              注销后账号无法登录，个人数据将删除或匿名化；共享空间中的内容可能以「已注销用户」保留。
            </p>

            <BottomSheet open={deleteOpen} onClose={resetDeleteSheet} title="注销账号" scrim="strong">
              <div className="space-y-4 pb-[calc(env(safe-area-inset-bottom)+8px)]">
                <div className="flex gap-3 rounded-[14px] bg-[color-mix(in_srgb,var(--danger-soft)_8%,var(--ui-social-surface))] p-3.5">
                  <Icon icon={TriangleAlert} size="sm" className="mt-0.5 shrink-0 text-[var(--danger-soft)]" />
                  <div className="min-w-0 text-[13px] leading-5 text-[var(--ui-social-muted)]">
                    <p className="font-semibold text-[var(--ui-social-text)]">此操作不可撤销</p>
                    <p className="mt-1">账号、登录状态、推送 token、社交关系将被清理；你创建的独立空间会被删除，共享空间会转移给其他成员。</p>
                  </div>
                </div>

                <label className="block">
                  <span className="text-[12px] font-medium text-[var(--ui-social-muted)]">当前密码</span>
                  <input
                    type="password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    autoComplete="current-password"
                    placeholder="用于确认是你本人"
                    className="mt-1.5 h-12 w-full rounded-xl bg-[var(--ui-social-bg)] px-4 text-[16px] outline-none ring-1 ring-[var(--ui-social-line)] focus-visible:ring-[var(--ui-social-accent)]"
                  />
                </label>

                <label className="block">
                  <span className="text-[12px] font-medium text-[var(--ui-social-muted)]">输入「注销」确认</span>
                  <input
                    value={deleteConfirm}
                    onChange={(e) => setDeleteConfirm(e.target.value)}
                    placeholder="注销"
                    className="mt-1.5 h-12 w-full rounded-xl bg-[var(--ui-social-bg)] px-4 text-[16px] outline-none ring-1 ring-[var(--ui-social-line)] focus-visible:ring-[var(--ui-social-accent)]"
                  />
                </label>

                {deleteError && (
                  <p role="alert" className="rounded-xl bg-[color-mix(in_srgb,var(--danger-soft)_10%,transparent)] px-3 py-2 text-[12px] leading-5 text-[var(--danger-soft)]">
                    {deleteError}
                  </p>
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={resetDeleteSheet}
                    className="m-pressable h-12 flex-1 rounded-full bg-[var(--ui-social-surface)] text-[14px] font-medium text-[var(--ui-social-muted)] ring-1 ring-[var(--ui-social-line)]"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={deleteAccount}
                    disabled={deleting}
                    className="m-pressable h-12 flex-1 rounded-full bg-[var(--danger-soft)] text-[14px] font-semibold text-white disabled:opacity-50"
                  >
                    {deleting ? '注销中…' : '确认注销'}
                  </button>
                </div>
              </div>
            </BottomSheet>

          </>
        )}
      </div>
    </div>
  )
}
