'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useModalLayer } from '@/hooks/use-modal-layer'
import { MOBILE_OVERLAY_TRANSITION } from '@/lib/mobile/motion'

/**
 * 相册全屏浮层基座（旅行档案 / 旅行星图 共用）
 * ============================================================================
 * 为什么必须 createPortal 到 document.body（2026-12-02 真机三阻塞问题）
 * ----------------------------------------------------------------------------
 * 此前 TravelArchiveView / AlbumStarMapOverlay / PhotoMorphViewer 都是
 * `fixed inset-0 z-[1xx]`，但渲染在像素场景内层
 * `<div class="album-scene-content-enter relative z-10">` 里：
 *   ① 该层有 z-index:10 → 形成堆叠上下文，内部 z-[110] 只能和同层元素比大小，
 *      而像素页 `<header class="sticky top-0 z-40">` 是它的兄弟节点 →
 *      页头实际盖在浮层顶栏之上，「返回相册」按钮 elementFromPoint 命中的是页头
 *      （实测命中 `DIV.flex items-center gap-2.5`，即像素页 header）。
 *   ② 该层还带过 `animation: album-scene-content-in ... both`（translate3d +
 *      fill-mode both）→ 动画结束后仍保留 identity transform，于是它成了所有
 *      fixed 后代的**包含块**：实测档案面板 rect.h=1268 / y=123（视口 844），
 *      安全区、滚动容器、底部内容全部错位。该动画的 fill-mode 已由 lead 另修，
 *      但这层 z-10 堆叠上下文仍在，所以 portal 不是「可选优化」而是必须：
 *      只有挂到 body，z-index 才直接与页头（40）比较，fixed 才相对视口定位。
 *
 * 层级（与 BottomSheet 注释里的全站层级表对齐）：
 *   页面内容 < 90 < SideDrawer 115 < 页面级编辑器 130 < BottomSheet 135
 *   < AppUpdatePrompt 140 < 本基座 145 < Toast 150 < 解锁弹窗 200
 * 比像素页顶栏（40）/ 原生新建相册悬浮件（120）/ BottomSheet（135）都高，
 * 比 Toast（150）与解锁弹窗（200）低。
 *
 * 结构契约（真机验收项）：
 *   · fixed inset-0 flex flex-col —— 撑满视口，不再依赖内容高度；
 *   · 顶栏 flex-none + `.m-safe-top-8`（= --m-system-top + 8px，消费
 *     --m-status-bar-height / env(safe-area-inset-top)，不写死 px）；
 *   · 内容区 flex-1 min-h-0 overflow-y-auto overscroll-contain —— 只有内容在滚，
 *     滚到顶/底不把整页带着反弹；底部含 env(safe-area-inset-bottom)；
 *   · 进出场只动 transform/opacity；prefers-reduced-motion 时只留淡入淡出。
 *   · useModalLayer 保留：返回键 / ESC / 焦点圈定恢复 / 背景 inert / 滚动锁。
 *
 * 退场：被调用方条件挂载（`{showArchive && <TravelArchiveView/>}`），直接调
 * onClose 会立刻卸载、退出动画来不及播。所以这里先置 closing 播退场，动画结束
 * 再回调 onClose 交给调用方卸载。
 */

/**
 * 全屏浮层层级：高于像素页顶栏（40），低于 Toast（150）。
 * ⚠️ Tailwind 需要静态类名才能生成样式，所以样式里写死 `z-[145]`；
 * 调整层级时两处必须一起改。
 */
export const ARCHIVE_OVERLAY_Z = 145

export default function ArchiveOverlayShell({
  ariaLabel,
  dataLayer,
  onClose,
  canClose,
  renderBar,
  overlay,
  children,
}: {
  ariaLabel: string
  /** 调试/测试用标记，写到 data-modal-layer 上 */
  dataLayer: string
  onClose: () => void
  /**
   * 关闭前置守卫：返回 false 则忽略本次关闭请求。
   * 用于「浮层内还有一层（如 PhotoViewer）」时，外层不被内层的关闭/ESC 连带关掉。
   */
  canClose?: () => boolean
  /** 顶栏内容（安全区之下那一行）；回调是「带退场动画的关闭」 */
  renderBar: (requestClose: () => void) => ReactNode
  /** 顶栏与滚动内容之外的浮层（如 PhotoViewer），不会被内容区的滚动裁剪 */
  overlay?: ReactNode
  children: ReactNode
}) {
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [mounted, setMounted] = useState(false)
  const [closing, setClosing] = useState(false)
  const reduceMotion = useReducedMotion()

  useEffect(() => {
    setMounted(true)
  }, [])

  const requestClose = useCallback(() => {
    if (canClose && !canClose()) return
    setClosing(true)
  }, [canClose])

  // mounted 之后 panelRef 才有值：useModalLayer 的 inert/焦点圈定依赖面板已在 DOM 里
  useModalLayer({ open: mounted, onClose: requestClose, panelRef })

  useEffect(() => {
    if (!closing) return
    // 与 MOBILE_OVERLAY_TRANSITION 的 220ms 对齐；reduce-motion 时淡出更快
    const wait = reduceMotion ? 140 : 220
    const timer = window.setTimeout(() => onClose(), wait)
    return () => window.clearTimeout(timer)
  }, [closing, onClose, reduceMotion])

  if (!mounted) return null

  return createPortal(
    <AnimatePresence>
      {!closing && (
        <motion.div
          key="archive-overlay"
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          data-modal-layer={dataLayer}
          tabIndex={-1}
          className="fixed inset-0 z-[145] flex flex-col bg-album-bg0 text-album-text1 outline-none"
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 28 }}
          animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 28 }}
          transition={MOBILE_OVERLAY_TRANSITION}
        >
          {/* 顶栏：flex-none 不参与滚动；m-safe-top-8 让开系统状态栏（真机 --m-status-bar-height） */}
          <div className="flex-none m-safe-top-8 border-b border-white/10 bg-black/40 backdrop-blur-md">
            <div className="flex h-14 items-center justify-between gap-3 px-4 md:px-8">
              {renderBar(requestClose)}
            </div>
          </div>

          {/* 内容区：唯一的滚动容器。min-h-0 必须写（flex 子项默认 min-height:auto 会撑开、滚不动） */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pb-[max(24px,env(safe-area-inset-bottom))]">
            {children}
          </div>

          {overlay}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}