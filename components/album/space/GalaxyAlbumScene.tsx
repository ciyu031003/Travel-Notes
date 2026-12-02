'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { MessageCircle, Sparkles, RotateCcw } from 'lucide-react'
import { GalaxyAlbumEngine } from './galaxyEngine'
import type { CityData } from './particlePhoto'
import SpaceAlbumHUD from './SpaceAlbumHUD'
import SpaceTopBar from './SpaceTopBar'
import SpaceRadar from './SpaceRadar'
import GlassPanel from './GlassPanel'
import { Icon } from '@/components/mobile/Icon'
import { useCloseOnBack } from '@/hooks/use-close-on-back'
import type { AlbumModeKey } from '@/lib/album-modes'
import { cn } from '@/lib/utils'
import s from './spaceHud.module.css'

export interface SpaceChatPhoto {
  url: string
  key: string
  cityName: string
  date: string
}

interface GalaxyAlbumSceneProps {
  cities: CityData[]
  onTogglePixel: () => void
  /** 三模式切换（lead 在 app/album/page.tsx 传入）；未传时按旧行为回退 */
  onSelectMode?: (mode: AlbumModeKey) => void
  onOpenChat: (photo: SpaceChatPhoto) => void
  onWebGLFail: () => void
  /** 硬件返回键的出口：银河是 fixed 全屏接管（下层是书墙模式），返回应先退出模式而非整页 */
  onExitMode?: () => void
}

function formatDotDate(dateStr: string) {
  try {
    const d = new Date(dateStr)
    return d.getFullYear() + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + String(d.getDate()).padStart(2, '0')
  } catch {
    return dateStr
  }
}

/** closeup 面板退场动画时长（与 spaceHud.module.css 的 panelOut 对齐） */
const PANEL_EXIT_MS = 160

/**
 * 银河全景唱片相册（Three.js）：
 * - 挂载引擎画布，管理 HUD / 雷达 / 玻璃信息面板 / 加载态
 * - 场景级视觉：唱片暗角 + 暖色光晕（静态层，不参与逐帧绘制）
 * - 进场：外层由页面做整体交叉淡入，这里再做 HUD 分层（顶栏自上 / 胶囊自下）
 */
export default function GalaxyAlbumScene({
  cities,
  onTogglePixel,
  onSelectMode,
  onOpenChat,
  onWebGLFail,
  onExitMode,
}: GalaxyAlbumSceneProps) {
  const mountRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<GalaxyAlbumEngine | null>(null)
  const [ready, setReady] = useState(false)
  const [progress, setProgress] = useState(0)
  const [index, setIndex] = useState(0)
  const [hovered, setHovered] = useState<number | null>(null)
  const [closeup, setCloseup] = useState(false)
  const [failed, setFailed] = useState(false)
  /** closeup 玻璃面板的进出场：hidden → in → out → hidden（退场动画结束后再卸载） */
  const [panelPhase, setPanelPhase] = useState<'hidden' | 'in' | 'out'>('hidden')

  // 硬件返回键：先退出银河模式回书墙（未传 onExitMode 时保持默认导航）
  useCloseOnBack(true, onExitMode ?? (() => {}), !!onExitMode)

  useEffect(() => {
    const mount = mountRef.current
    if (!mount || cities.length === 0) return
    const engine = new GalaxyAlbumEngine(mount, {
      onSelect: (i) => setIndex(i),
      onCloseup: (c) => setCloseup(c),
      onHover: (i) => setHovered(i),
      onProgress: (done, total) => setProgress(total ? Math.round((done / total) * 100) : 100),
      onReady: () => setReady(true),
    })
    engineRef.current = engine
    engine.load(cities).catch((err) => {
      console.error('[GalaxyAlbum] load failed', err)
      setFailed(true)
    })
    return () => {
      engine.dispose()
      engineRef.current = null
      setReady(false)
      setProgress(0)
      setCloseup(false)
    }
  }, [cities])

  useEffect(() => {
    if (failed) onWebGLFail()
  }, [failed, onWebGLFail])

  // closeup 面板：进场立即挂载，退场等动画跑完再卸载（否则玻璃面板是硬出现/硬消失）
  useEffect(() => {
    if (closeup) {
      setPanelPhase('in')
      return
    }
    setPanelPhase((p) => (p === 'in' ? 'out' : p))
    const timer = setTimeout(() => setPanelPhase((p) => (p === 'out' ? 'hidden' : p)), PANEL_EXIT_MS)
    return () => clearTimeout(timer)
  }, [closeup])

  /** 三模式切换：优先用页面传入的 onSelectMode，未传时退回旧入口（像素 / 返回书墙） */
  const handleSelectMode = useCallback(
    (mode: AlbumModeKey) => {
      if (mode === 'space') return
      if (onSelectMode) {
        onSelectMode(mode)
        return
      }
      if (mode === 'pixel') {
        onTogglePixel()
        return
      }
      if (onExitMode) onExitMode()
    },
    [onSelectMode, onTogglePixel, onExitMode],
  )

  const city = cities[index]

  const handleOpenChat = useCallback(
    (photoUrl: string) => {
      if (!city) return
      onOpenChat({
        url: photoUrl,
        key: photoUrl,
        cityName: city.name,
        date: formatDotDate(city.date),
      })
    },
    [city, onOpenChat],
  )

  if (cities.length === 0) {
    return (
      <div className="fixed inset-0 z-[90] flex flex-col overflow-hidden bg-album-bg0">
        {/* 空态也保留顶栏（返回首页 + 标题 + 三模式切换），与像素/画册模式同构，避免被困在空银河 */}
        <SpaceTopBar cityCount={0} photoCount={0} onSelectMode={handleSelectMode} enterClassName={s.enterTop} />
        <div
          className={cn('relative flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center', s.enterFade)}
          style={{ paddingTop: 'var(--m-safe-top-8)', paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          <div className={s.vignette} aria-hidden="true" />
          <Icon icon={Sparkles} size="lg" className="relative text-album-accent" />
          <p className="relative text-sm tracking-widest text-album-text2">银河中还没有旅行唱片</p>
          <p className="relative text-xs text-album-text3">等待新的旅行记忆被点亮...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-[90] overflow-hidden bg-album-bg0">
      {/* Three.js 画布 */}
      <div ref={mountRef} className="absolute inset-0" />

      {/* 场景级视觉层：暖色光晕 + 边缘暗角（静态绘制，不参与逐帧动画） */}
      {ready && !failed && (
        <div className={s.enterFade} aria-hidden="true">
          <div className={s.glow} />
          <div className={s.vignette} />
        </div>
      )}

      {/* 加载态 */}
      {!ready && !failed && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-album-bg0">
          <div className="relative h-16 w-16">
            <div className="absolute inset-0 rounded-full border border-white/15" />
            <div className="absolute inset-0 animate-spin rounded-full border-t-2 border-album-accent motion-reduce:animate-none" />
            <Icon icon={Sparkles} size="md" className="absolute inset-0 m-auto text-album-accent" />
          </div>
          <p className="text-sm tracking-widest text-album-text2">正在唤醒银河，装载旅行唱片...</p>
          <div className="h-1 w-48 overflow-hidden rounded-full bg-white/10">
            {/* 进度条只改 transform（scaleX），不逐帧改 width 触发布局 */}
            <div
              className="h-full w-full origin-left bg-gradient-to-r from-album-accentStrong to-album-accent transition-transform duration-300 motion-reduce:transition-none"
              style={{ transform: 'scaleX(' + Math.max(0.06, progress / 100) + ')' }}
            />
          </div>
          <p className="text-xs text-album-text2">{progress}%</p>
        </div>
      )}

      {ready && (
        <>
          <SpaceAlbumHUD
            cities={cities}
            index={index}
            hovered={hovered}
            closeup={closeup}
            onSelectMode={handleSelectMode}
            onPrev={() => engineRef.current?.stepCity(-1)}
            onNext={() => engineRef.current?.stepCity(1)}
            onZoomIn={() => engineRef.current?.zoomBy(0.85)}
            onZoomOut={() => engineRef.current?.zoomBy(1.18)}
            onExitCloseup={() => engineRef.current?.exitCloseup()}
          />

          <SpaceRadar
            cities={cities}
            currentIndex={index}
            onSelect={(i) => engineRef.current?.selectCity(i, { close: true })}
          />

          {/* 选中唱片：玻璃信息面板（进场/退场只动 transform + opacity） */}
          {panelPhase !== 'hidden' && city && (
            <div
              className={cn(
                'absolute inset-x-3 z-30 mx-auto w-[min(92vw,560px)]',
                panelPhase === 'out' ? s.panelOut : s.panelIn,
              )}
              style={{ top: 'calc(var(--m-safe-top-8) + 3.5rem + 8px)' }}
            >
              <GlassPanel className={cn('rounded-3xl p-4 sm:p-5', s.panelGlass)}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[10px] tracking-[0.3em] text-album-text3">当前唱片</p>
                    <h2 className="mt-0.5 truncate text-xl font-bold tracking-widest text-album-text1">
                      {city.name}
                    </h2>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-album-text2">
                      <span className="tabular-nums">{formatDotDate(city.date)}</span>
                      <span className="text-album-text3">·</span>
                      <span className="tabular-nums">{city.images.length} 张照片</span>
                      {city.province ? (
                        <>
                          <span className="text-album-text3">·</span>
                          <span>{city.province}</span>
                        </>
                      ) : null}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.exitCloseup()}
                    className="flex shrink-0 items-center gap-1.5 rounded-full space-glass-btn px-3 py-1.5 text-xs text-album-text1"
                  >
                    <Icon icon={RotateCcw} size="sm" />
                    返回银河
                  </button>
                </div>

                <p className="mt-3 flex items-center gap-1.5 text-[11px] text-album-text3">
                  <Icon icon={MessageCircle} size="sm" className="text-album-accent" />
                  点击照片 · 查看照片留言
                </p>

                <div className="mt-2 grid grid-cols-5 gap-2 sm:grid-cols-6">
                  {city.images.slice(0, 12).map((img, i) => (
                    <button
                      key={img + '-' + i}
                      type="button"
                      onClick={() => handleOpenChat(img)}
                      className="group relative aspect-square overflow-hidden rounded-xl border border-white/10"
                      title="点击查看照片并留言"
                      aria-label={'查看第 ' + (i + 1) + ' 张照片并留言'}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <Image
                        src={img}
                        alt={city.name + ' ' + (i + 1)}
                        fill
                        sizes="(max-width: 768px) 50vw, 25vw"
                        className="object-cover transition-transform duration-300 group-hover:scale-110"
                      />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover:bg-black/45">
                        <Icon
                          icon={MessageCircle}
                          size="sm"
                          className="text-album-accent opacity-0 transition-opacity group-hover:opacity-100"
                        />
                      </span>
                    </button>
                  ))}
                </div>
              </GlassPanel>
            </div>
          )}
        </>
      )}
    </div>
  )
}
