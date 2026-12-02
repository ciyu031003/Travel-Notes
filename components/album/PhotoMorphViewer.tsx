'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, MessageCircle, MapPin } from '@/lib/mobile/icon-system'
import { Icon } from '@/components/mobile/Icon'
import MorphSlider from './morphslider/MorphSlider'
import { useModalLayer } from '@/hooks/use-modal-layer'

interface PhotoMorphViewerProps {
  images: string[]
  initialIndex: number
  onClose: () => void
  onChat?: (image: string, index: number) => void
  cityName?: string
}

/**
 * 同城 Morph 查看器：
 * - 基于 MorphSlider（WebGL/GSAP）实现形变切换
 * - 打开时自动"连锁"到同一个城市的所有图片（images = 该城市的全部照片）
 * - 保留留言入口：点击"留言"携带当前照片进入现有聊天视图
 * - 顶部关闭 / 底部计数 + 城市标识 + 留言按钮
 *
 * 2026-12-02 真机层级/几何修复（与旅行档案同源，详见 archive/ArchiveOverlayShell.tsx）
 * ----------------------------------------------------------------------------
 * 此前是 `fixed inset-0 z-[100]`，但渲染在像素页 `relative z-10` 堆叠上下文里、
 * 且祖先动画残留 transform 成为 fixed 包含块：实测面板 rect h=1268（视口 844），
 * 顶部关闭键靠「浮层整体被推到页头下方」侥幸可点，但底部「给这张照片留言」
 * 落在视口外约 500px，真机根本够不到。现在 createPortal 到 body（z-145），
 * fixed 重新相对视口定位；顶部关闭键 / 底部操作条分别让开系统状态栏与底部
 * 安全区（`m-safe-inset-top-10` / `env(safe-area-inset-bottom)`）。
 */
export default function PhotoMorphViewer({
  images,
  initialIndex,
  onClose,
  onChat,
  cityName,
}: PhotoMorphViewerProps) {
  const [current, setCurrent] = useState(initialIndex)

  // P2-B2：统一弹层基座（焦点圈定/恢复、背景 inert、滚动锁、ESC/返回键）
  // portal 到 body 需要等客户端挂载（本组件是 dynamic ssr:false，但保持与
  // BottomSheet 相同的 mounted 约定，避免首次渲染时 document 尚不可用）。
  const panelRef = useRef<HTMLDivElement>(null)
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    setMounted(true)
  }, [])
  useModalLayer({
    open: mounted,
    onClose: onClose,
    panelRef,
  })

  // 稳定 items，避免 MorphSlider 在 index 变化时重建 WebGL 引擎
  const items = useMemo(
    () => images.map((image, i) => ({ image, caption: `${cityName || '相册'} · ${i + 1}` })),
    [images, cityName],
  )

  const goChat = useCallback(() => {
    const image = images[current]
    if (image) onChat?.(image, current)
  }, [current, images, onChat])

  if (!mounted) return null

  return createPortal(
    <div
      className="fixed inset-0 z-[145] bg-black/95 flex items-center justify-center p-3 sm:p-6"
      ref={panelRef} tabIndex={-1} role="dialog"
      aria-modal="true"
      aria-label={cityName ? `${cityName} 照片查看器` : '照片查看器'}
      data-modal-layer="photo-morph-viewer"
      onClick={onClose}
    >
      {/* 顶部：关闭 */}
      <div
        className="absolute right-3 m-safe-inset-top-10 z-20 flex items-center gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-album-text1 border border-white/15 hover:bg-white/20 transition-colors"
          aria-label="关闭"
        >
          <Icon icon={X} size="sm" />
        </button>
      </div>

      {/* 底部：城市 + 计数 + 留言 */}
      <div
        className="absolute inset-x-0 bottom-[max(16px,env(safe-area-inset-bottom))] z-20 flex flex-col items-center gap-2 px-4 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        {cityName && (
          <p className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-bold tracking-wider text-album-text1 border border-white/15">
            <Icon icon={MapPin} size="sm" />
            {cityName}
          </p>
        )}
        <p className="text-sm tabular-nums text-album-text1">
          {(current >= 0 ? current + 1 : 1)} / {images.length}
        </p>
        <button
          type="button"
          onClick={goChat}
          className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-4 py-1.5 text-xs font-bold text-album-text1 hover:bg-white/20 transition-colors"
        >
          <Icon icon={MessageCircle} size="sm" />
          给这张照片留言
        </button>
      </div>

      {/* 主体：MorphSlider 形变切换 */}
      <div
        className="relative h-[86vh] max-h-[88vh] w-full max-w-[92vw] overflow-hidden rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <MorphSlider
          items={items}
          startIndex={initialIndex}
          transition="melt"
          showCaptions={false}
          showIndicators={true}
          showControls={true}
          radius={16}
          onIndexChange={setCurrent}
        />
      </div>
    </div>,
    document.body,
  )
}
