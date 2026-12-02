'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { ArrowLeft, Lock, MapPin, Menu, Orbit, Settings2 } from '@/lib/mobile/icon-system'
import ManageEntry from '@/components/layout/ManageEntry'
import { Icon } from '@/components/mobile/Icon'
import AlbumModeSwitch, { type AlbumViewMode } from './AlbumModeSwitch'

/**
 * 像素模式顶部导航 + 桌面/移动两套操作组（P2-32 拆分自 app/album/page.tsx）。
 *
 * 2026-12-02 布局重做（真机反馈「没有做到很好的切换」「新建相册和下面两个组件重合」）
 * ---------------------------------------------------------------------------
 * ① 模式切换改成三段式直达（画册 / 像素 / 银河，见 AlbumModeSwitch）；
 * ② 移动端拆两行：第一行「返回 + 标题 + 更多」，第二行「模式切换 + 星图 + 新建相册」。
 *    此前所有按钮挤一行，390 宽下几乎顶到边；新建相册还被页面用 `fixed right-3 top-16`
 *    挂在顶栏外侧 —— 真机顶栏被安全区往下推之后，它正好压在星图/更多两枚按钮上。
 *    现在新建相册作为**顶栏内的正常按钮**（composerSlot）参与排布，几何上不可能重叠。
 * ③ 顶栏继续用 `pt-[max(10px,env(safe-area-inset-top))]`：原生壳由 Capacitor 注入
 *    safe-area，Web 下退化为 10px。
 */
export default function AlbumHeader({
  viewMode,
  onSelectMode,
  onOpenStarMap,
  composerSlot,
}: {
  viewMode: AlbumViewMode
  onSelectMode: (mode: AlbumViewMode) => void
  onOpenStarMap: () => void
  /** 原生壳的「新建相册」按钮（页面按 isNativePlatform && isUnlocked 决定是否给） */
  composerSlot?: ReactNode
}) {
  const [showMoreMenu, setShowMoreMenu] = useState(false)

  const iconBtn =
    'flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--m-line)] bg-[var(--m-surface-solid)] shadow-[var(--m-shadow-l1)] transition active:scale-95'

  return (
    /* pt 用 token（--m-safe-top-10 = max(env(safe-area-inset-top), --m-status-bar-height) + 10）：
       Android WebView 的 env() 在部分 ROM 上为 0，原生壳会把真实状态栏高度写进
       --m-status-bar-height（lib/mobile/status-bar.ts），只认 env() 的写法在真机就会
       把顶栏压到状态栏底下（点不到）。 */
    <header className="m-safe-top-10 m2-gutter sticky top-0 z-40 border-b border-[var(--m-line)] bg-[color-mix(in_srgb,var(--m-bg)_90%,transparent)] pb-2 backdrop-blur-xl">
      <div className="flex items-center gap-2.5">
        <Link
          href="/"
          aria-label="返回首页"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--m-line)] bg-[var(--m-surface-solid)] text-[var(--m-text)] shadow-[var(--m-shadow-l1)] transition active:scale-95"
        >
          <Icon icon={ArrowLeft} size="md" />
        </Link>

        <div className="min-w-0 flex-1">
          <p className="m2-eyebrow">TRAVEL ALBUM</p>
          <h1 className="mt-0.5 truncate text-[20px] font-bold tracking-[-0.02em] text-[var(--m-text)]">旅行相册</h1>
        </div>

        {/* 桌面（≥md）：单行放下全部操作 */}
        <div className="hidden shrink-0 items-center gap-1.5 md:flex">
          <AlbumModeSwitch viewMode={viewMode} onSelect={onSelectMode} className="w-[212px]" />
          <button type="button" onClick={onOpenStarMap} aria-label="查看旅行星图" title="旅行星图" className={iconBtn}>
            <Icon icon={Orbit} size="sm" />
          </button>
          {composerSlot}
          <button
            type="button"
            onClick={() => setShowMoreMenu((v) => !v)}
            aria-label="更多操作"
            aria-expanded={showMoreMenu}
            className={iconBtn}
          >
            <Icon icon={Menu} size="sm" />
          </button>
        </div>

        {/* 移动端：第一行只留「更多」，其余操作下沉到第二行 */}
        <div className="flex shrink-0 items-center gap-1.5 md:hidden">
          <button
            type="button"
            onClick={() => setShowMoreMenu((v) => !v)}
            aria-label="更多操作"
            aria-expanded={showMoreMenu}
            className={iconBtn}
          >
            <Icon icon={Menu} size="sm" />
          </button>
        </div>
      </div>

      {/* 移动端第二行：模式切换（占满剩余宽度，三枚等分 → 切换目标一眼可见）+ 星图 + 新建相册 */}
      <div className="mt-2 flex items-center gap-2 md:hidden">
        <AlbumModeSwitch viewMode={viewMode} onSelect={onSelectMode} className="min-w-0 flex-1" />
        <button type="button" onClick={onOpenStarMap} aria-label="查看旅行星图" title="旅行星图" className={iconBtn}>
          <Icon icon={Orbit} size="sm" />
        </button>
        {composerSlot}
      </div>

      {showMoreMenu && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setShowMoreMenu(false)} />
          <div className="m2-card absolute right-[18px] top-full z-50 mt-2 w-52 overflow-hidden bg-[var(--m-surface-solid)] p-1.5">
            <ManageEntry
              href="/admin/albums"
              label="管理相册"
              icon={<Icon icon={Settings2} size="sm" />}
              className="m2-list-row w-full justify-start rounded-[10px] px-3 py-2 text-left text-[13px] font-semibold text-[var(--m-text)]"
            />
            <button
              type="button"
              onClick={() => {
                onOpenStarMap()
                setShowMoreMenu(false)
              }}
              className="m2-list-row w-full justify-start rounded-[10px] px-3 py-2 text-left text-[13px] font-semibold text-[var(--m-text)]"
            >
              <Icon icon={Orbit} size="sm" />
              旅行星图
            </button>
            <Link
              href="/"
              onClick={() => setShowMoreMenu(false)}
              className="m2-list-row w-full justify-start rounded-[10px] px-3 py-2 text-left text-[13px] font-semibold text-[var(--m-text)]"
            >
              <Icon icon={MapPin} size="sm" />
              进入地图
            </Link>
            <button
              type="button"
              onClick={() => {
                // 清除相册解锁 cookie 并刷新，回到上锁态（原「返回登录」入口的正规语义）
                document.cookie = 'album_token=; Max-Age=0; path=/'
                window.location.reload()
              }}
              className="m2-list-row w-full justify-start rounded-[10px] px-3 py-2 text-left text-[13px] font-semibold text-[var(--m-danger)]"
            >
              <Icon icon={Lock} size="sm" />
              重新锁定相册
            </button>
          </div>
        </>
      )}
    </header>
  )
}