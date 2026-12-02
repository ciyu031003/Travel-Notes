'use client'

import { useState, useEffect, useCallback, useRef, type ReactNode } from 'react'
import dynamicImport from 'next/dynamic'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import ErrorBoundary from '@/components/ErrorBoundary'
import AlbumCoverBanner from '@/components/album/AlbumCoverBanner'
import TravelBook from '@/components/album/travel-book/TravelBook'
import AlbumHeader from '@/components/album/AlbumHeader'
import AlbumBookshelf from '@/components/album/AlbumBookshelf'
import AlbumGalleryGrid from '@/components/album/AlbumGalleryGrid'
import AlbumPhotoWall from '@/components/album/AlbumPhotoWall'
import type { AlbumViewMode } from '@/components/album/AlbumModeSwitch'
import type { SpaceChatPhoto } from '@/components/album/AlbumSpaceMode'
import AlbumWallBoot, { AlbumWallError } from '@/components/web/album/AlbumWallBoot'
import { useDesktopViewport } from '@/components/web/album/useDesktopViewport'
import { useAlbumData } from '@/hooks/use-album-data'
import { formatDotDate } from '@/lib/modules/album/presentation'
import { readAlbumViewDeepLink } from '@/lib/album-deep-link'
import { isNativePlatform } from '@/lib/modules/offline/platform'

/**
 * 渲染器加载占位（与页面自身的「正在翻开相册…」骨架同形，避免加载态闪变/高度跳变）
 */
function ModeLoading({ label }: { label: string }) {
  return (
    <div className="m2-screen flex min-h-dvh items-center justify-center bg-[var(--m-bg)]">
      <div className="m2-card flex items-center gap-3 px-5 py-4 text-[13px] font-semibold text-[var(--m-muted)]">
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-[var(--m-line-strong)] border-t-[var(--m-accent)]" />
        {label}
      </div>
    </div>
  )
}

/*
 * 非默认模式的渲染器全部按需加载（移动端性能专项 D，2026-11-21）
 * ---------------------------------------------------------------------------
 * 相册默认模式是「旅行画册」（book），像素/银河/档案/星图这些渲染器在首屏**根本不渲染**，
 * 此前却是静态 import：打开相册就要先下载 three 场景、像素桌面、照片聊天、阅读器主题等
 * 一大坨代码。真机反馈「打开相册特别卡」= 首屏 JS 体积 + 主线程编译时间。
 * 现在全部改成 ssr:false 动态导入：首屏只留 book 模式必需件，其余在真正进入该模式时再拉。
 */
// v3.1 M3-D2：Canvas/WebGL 重组件按需加载（首屏不打包；渲染时才拉取）
const PhotoMorphViewer = dynamicImport(() => import('@/components/album/PhotoMorphViewer'), { ssr: false })
// 银河模式（three 场景 + HUD/雷达）
const AlbumSpaceMode = dynamicImport(() => import('@/components/album/AlbumSpaceMode'), {
  ssr: false,
  loading: () => <ModeLoading label="正在进入银河空间…" />,
})
// 像素模式整页视图（像素桌面背景 + 照片聊天）
const PixelDeskBackground = dynamicImport(() => import('@/components/album/PixelDeskBackground'), { ssr: false })
const PixelPhotoChat = dynamicImport(() => import('@/components/album/PixelPhotoChat'), {
  ssr: false,
  loading: () => <ModeLoading label="正在打开照片留言…" />,
})
// 未解锁皮肤（只在像素/银河模式且未解锁时出现）
const AlbumUnlockScreen = dynamicImport(() => import('@/components/album/AlbumUnlockScreen'), {
  ssr: false,
  loading: () => <ModeLoading label="正在检查相册…" />,
})
// 点击后才出现的浮层：加载占位保持 null，避免给已渲染页面插入闪烁元素
const TravelArchiveView = dynamicImport(() => import('@/components/album/TravelArchiveView'), { ssr: false, loading: () => null })
const AlbumStarMapOverlay = dynamicImport(() => import('@/components/album/AlbumStarMapOverlay'), { ssr: false, loading: () => null })
const AlbumComposer = dynamicImport(() => import('@/components/album/AlbumComposer'), { ssr: false, loading: () => null })
// 桌面画册墙（Web W2）：只有 ≥1024 才挂载。代码块 + web-album.css（~40KB）因此全部留在
// 桌面侧，移动端首屏不再为它下载/编译（P1-4）。ssr:false：它在服务端没有可用信息
// （data 全在客户端取），加载期间先显示与画册墙同形的骨架，避免高度跳变。
const WebAlbumWall = dynamicImport(() => import('@/components/web/album/WebAlbumWall'), {
  ssr: false,
  loading: () => <AlbumWallBoot />,
})


/**
 * 相册页（P2-32 拆分后）：只保留「模式编排 + 动态渲染器装配 + 浮层编排」。
 *
 * 取数/派生   → hooks/use-album-data.ts
 * 模式切换按钮 → components/album/AlbumModeSwitch.tsx
 * 顶部导航     → components/album/AlbumHeader.tsx
 * 左侧书架     → components/album/AlbumBookshelf.tsx
 * 未解锁皮肤   → components/album/AlbumUnlockScreen.tsx
 * 纪念相册区   → components/album/AlbumGalleryGrid.tsx
 *
 * 行为契约（与拆分前一致）：
 * - 默认 book 模式；URL ?book= 深链只读一次；localStorage 仅恢复 pixel（space 不恢复）；
 * - 5 个重型渲染器继续 dynamic({ssr:false}) + ErrorBoundary 包裹；
 * - 模式切换写 localStorage、WebGL 失败降级到 pixel。
 *
 * 体验层（2026-12-02 修订）：三种模式（画册 / 像素 / 银河）之间的切换是「整屏交叉淡入」
 * （motion AnimatePresence mode="wait"，只动 opacity，进入 240ms / 退出 160ms）。
 *
 * ⚠️ 为什么**不再**做 scale / translate 的整屏位移：动画写入的 transform（以及此前
 * .album-mode-scene 上常驻的 will-change: transform）会让这一层成为 fixed 后代的包含块，
 * 于是像素页里的全屏浮层（旅行档案、星图、照片查看器）不再是「相对视口」——
 * 实测档案面板 rect.h=1193 而视口只有 844，安全区/滚动全部错位（真机反馈「档案顶栏点不到、
 * 内容不能滑」的根因之一）。场景容器现在只做 opacity 过渡，浮层改为 portal 到 body。
 * 场景切换时**保留当前位置**：
 *   · 画册：记住"上次读到哪一屏"（BookReader 上报），回到画册模式自动续读；
 *   · 像素 / 银河：选中的城市（selectedCity）与照片浏览下标（viewerIndex）本来就存在本页面，
 *     不随模式卸载而丢失。
 */
export default function AlbumPage() {
  /**
   * 首屏固定「旅行画册」（book）——相册模块的首页是画册目录，不是像素/银河。
   * 2026-12-02 真机反馈：输入纪念日解锁后直接落进像素页，用户找不到画册首页。
   * 因此不再从 localStorage 恢复上次模式（像素/银河是「进去看一看」的目的地，
   * 每次由用户在当前会话里显式选择），SSR 与客户端首帧也就天然一致，无 hydration 风险。
   */
  const [viewMode, setViewMode] = useState<AlbumViewMode>('book')
  /** 桌面视口（≥1024px）：决定相册页渲染 Web 版画册墙还是原有移动端旅行画册 */
  const isDesktop = useDesktopViewport()
  // 性能（2026-11-21）：默认的 book 模式不需要相册解锁数据，首屏就不请求 /api/album，
  // 只有真正切到像素/银河模式时才拉 —— 打开相册少一次接口往返。
  const {
    cities,
    albums,
    loading,
    checkingLock,
    isUnlocked,
    selectedCity,
    setSelectedCity,
    refresh,
    reload,
    totalPhotos,
    totalDays,
    starCities,
  } = useAlbumData({ enabled: viewMode !== 'book' })

  const [showUnlockModal, setShowUnlockModal] = useState(false)
  const [showArchive, setShowArchive] = useState(false)
  const [showStarMap, setShowStarMap] = useState(false)
  const [chatPhoto, setChatPhoto] = useState<SpaceChatPhoto | null>(null)
  const [view, setView] = useState<'gallery' | 'chat'>('gallery')
  const [viewerIndex, setViewerIndex] = useState<number | null>(null)
  // 深链直达：/album?book=<bookKey>（首页画册目录 → 直开某城市画册）
  const [initialBookKey, setInitialBookKey] = useState<string | null>(null)
  /**
   * 深链（2026-12-02 · 遗留点 P2-7「相册深链未支持」）：
   *   /album?mode=pixel|space|book  直开某个模式
   *   /album?city=大理 或 ?city=<postSlug>  像素模式 + 选中该城市
   *   /album?city=大理&archive=1     再直接打开该城市的旅行档案（空间相册一键跳到某次旅行的档案）
   * 只读一次（与 ?book= 同一约定）；不带参数时仍是「画册」首页。
   */
  const [deepLink, setDeepLink] = useState<{ city?: string; archive?: boolean } | null>(null)
  const deepLinkAppliedRef = useRef(false)
  useEffect(() => {
    const link = readAlbumViewDeepLink(window.location.search)
    if (link.bookKey) setInitialBookKey(link.bookKey)
    if (link.mode) setViewMode(link.mode)
    else if (link.city || link.archive) setViewMode('pixel')
    if (link.city || link.archive) setDeepLink({ city: link.city ?? undefined, archive: link.archive })
  }, [])

  /** 深链目标城市落地：等 cities 到位后按名字/ slug 命中，选中并可选直接开档案（只跑一次） */
  useEffect(() => {
    if (!deepLink || deepLinkAppliedRef.current) return
    if (cities.length === 0) return
    deepLinkAppliedRef.current = true
    const target = deepLink.city
      ? cities.find((c) => c.name === deepLink.city || c.postSlug === deepLink.city)
      : cities[0]
    if (!target) return
    setSelectedCity(target)
    if (deepLink.archive) setShowArchive(true)
  }, [cities, deepLink, setSelectedCity])

  /**
   * 画册续读锚点（U3）：BookReader 每次翻页上报「哪本书 / 第几屏」。
   * 用 ref 而不是 state 是刻意的 —— 翻页是高频动作，让它触发整页 re-render
   * 会把 page-flip 的动画帧挤掉；这里只在"切模式"这类低频动作发生时被读取。
   */
  const bookAnchorRef = useRef<{ bookKey: string; spread: number } | null>(null)
  const handleBookProgress = useCallback((next: { bookKey: string; spread: number; total: number } | null) => {
    // 合书（next === null）**不清**锚点：用户的阅读位置还在，"切到像素/银河看一眼再回来"
    // 应该接着读，而不是被扔回画册墙。只有真正换一本书才会被新的上报覆盖。
    if (next) bookAnchorRef.current = { bookKey: next.bookKey, spread: next.spread }
  }, [])

  const changeMode = useCallback((next: AlbumViewMode) => {
    setViewMode(next)
  }, [])

  const toggleViewMode = useCallback(() => {
    changeMode(viewMode === 'space' ? 'pixel' : 'space')
  }, [changeMode, viewMode])

  /**
   * 解锁成功（输入纪念日）→ 回「画册」首页，不再直接落进像素页。
   * reload() 仍要跑：画册之外的模式（像素/银河）需要 /api/album 数据，
   * 用户随后点「像素 / 银河」时数据已经在手，不再等一次往返。
   */
  const handleUnlockSuccess = useCallback(() => {
    setShowUnlockModal(false)
    changeMode('book')
    reload()
  }, [changeMode, reload])

  // 星图点选城市 -> 打开该城市旅行档案
  const handleStarMapSelect = useCallback(
    (city: { name: string }) => {
      const full = cities.find((c) => c.name === city.name)
      if (!full) return
      setSelectedCity(full)
      setShowStarMap(false)
      setShowArchive(true)
    },
    [cities, setSelectedCity],
  )

  const handleWebGLFail = useCallback(() => setViewMode('pixel'), [])

  const reduceMotion = useReducedMotion()

  /**
   * 当前场景（把原来的多个 early-return 收成一个可切换的节点）。
   * key 参与 AnimatePresence 的进出场判定：只有三种"模式场景"走过渡动画，
   * 骨架 / 加载 / 解锁 / 留言这些中间态保持瞬时切换（它们本来就没有空间关系）。
   */
  let sceneKey: string
  let sceneNode: ReactNode
  let isModeScene = false

  if (viewMode === 'book') {
    // Web 相册（桌面专属，W2）：≥1024px 走 3D 卡片画册墙，<1024 保持原有移动端旅行画册。
    //
    // 首帧契约（P0 修复）：
    //  · isDesktop === null（SSR / 水合首帧，matchMedia 还没有值）→ 只渲染中性骨架。
    //    这一帧**不能**再押某一侧：押移动端要靠 .wa-hide-on-desktop 藏起来，而那个类
    //    只在 @media (min-width:1024px) 里 display:none —— 桌面首帧就是整页空白
    //    （禁用 JS 时永久空白）。骨架是纯 CSS、不依赖断点，任何宽度都有东西可看。
    //  · wa-hide-on-desktop 只在确定是移动端时加（防御：真跑在 <1024 时不留残影）；
    //    桌面分支外面包 ErrorBoundary —— 画册墙渲染期抛错只降级成一块提示，
    //    不会把整页卸载成白屏（与页面里其它重渲染器的约定一致）。
    if (isDesktop === null) {
      sceneKey = 'boot'
      sceneNode = <AlbumWallBoot key="mode-book-boot" />
    } else if (isDesktop) {
      sceneKey = 'book-web'
      isModeScene = true
      sceneNode = (
        <div key="mode-book-web" className="wa-hide-on-mobile">
          <ErrorBoundary label="WebAlbumWall" fallback={<AlbumWallError />}>
            <WebAlbumWall onModeChange={changeMode} initialBookKey={initialBookKey} />
          </ErrorBoundary>
        </div>
      )
    } else {
      sceneKey = 'book-mobile'
      isModeScene = true
      // 续读：如果上次在画册里读到某一屏、并且中间切去过别的模式，回来直接接着读
      const anchor = bookAnchorRef.current
      sceneNode = (
        <div key="mode-book" className="wa-hide-on-desktop">
          <TravelBook
            onModeChange={changeMode}
            initialBookKey={anchor?.bookKey ?? initialBookKey}
            initialSpread={anchor?.spread ?? 0}
            onProgress={handleBookProgress}
          />
        </div>
      )
    }
  } else if (checkingLock) {
    // 非 book 模式才需要相册解锁状态：此时再等 checkingLock
    sceneKey = 'lock-check'
    sceneNode = <ModeLoading label="正在翻开相册…" />
  } else if (!isUnlocked) {
    sceneKey = 'unlock'
    sceneNode = (
      <AlbumUnlockScreen
        viewMode={viewMode}
        showUnlockModal={showUnlockModal}
        onOpenUnlock={() => setShowUnlockModal(true)}
        onCloseUnlock={() => setShowUnlockModal(false)}
        onUnlockSuccess={handleUnlockSuccess}
        onSelectPixel={() => changeMode('pixel')}
      />
    )
  } else if (view === 'chat' && chatPhoto && viewMode === 'pixel') {
    // 像素模式：书卷留言整页视图
    sceneKey = 'pixel-chat'
    sceneNode = (
      <PixelPhotoChat
        image={chatPhoto.url}
        imageKey={chatPhoto.key}
        cityName={chatPhoto.cityName}
        date={chatPhoto.date}
        onBack={() => {
          setView('gallery')
          setChatPhoto(null)
        }}
      />
    )
  } else if (viewMode === 'space') {
    // 银河模式：360° 全景唱片空间（留言页作为覆盖层叠在上方，返回无需重建场景）
    sceneKey = 'space'
    isModeScene = true
    sceneNode = (
      <AlbumSpaceMode
        cities={cities}
        chatPhoto={chatPhoto}
        view={view}
        onTogglePixel={toggleViewMode}
        onSelectMode={changeMode}
        onOpenChat={(photo) => {
          setChatPhoto(photo)
          setView('chat')
        }}
        onCloseChat={() => {
          setView('gallery')
          setChatPhoto(null)
        }}
        onWebGLFail={handleWebGLFail}
        onExitMode={() => changeMode('book')}
      />
    )
  } else {
    sceneKey = 'pixel'
    isModeScene = true
    sceneNode = (
      <div className="min-h-dvh album-pixel-root bg-album-bg1 relative overflow-hidden">
        {/* 像素木屋桌面背景 */}
        <PixelDeskBackground />

        <AlbumHeader
          viewMode={viewMode}
          onSelectMode={changeMode}
          onOpenStarMap={() => setShowStarMap(true)}
          /* 新建相册（原生壳；Web 走后台 /admin/albums）作为顶栏内正常按钮参与排布，
             不再用 fixed 挂在顶栏外侧 —— 真机上后者会压住星图/更多两枚按钮。 */
          composerSlot={
            isNativePlatform() && isUnlocked ? <AlbumComposer onCreated={refresh} /> : undefined
          }
        />

        <div className="album-scene-content-enter relative z-10 pt-4 pb-[max(48px,env(safe-area-inset-bottom))] min-h-dvh md:pb-12">
          {/* 相册封面横幅 */}
          <AlbumCoverBanner cityCount={cities.length} photoCount={totalPhotos} />

          <div className="max-w-6xl mx-auto px-4 grid lg:grid-cols-[280px_1fr] gap-5 items-start">
            {/* 左侧：旅行书架 */}
            <AlbumBookshelf
              cities={cities}
              selectedCity={selectedCity}
              loading={loading}
              onSelectCity={setSelectedCity}
            />

            {/* 右侧：拍立得照片墙 */}
            <main className="min-w-0">
              <AlbumPhotoWall
                city={selectedCity}
                onOpenArchive={() => setShowArchive(true)}
                onOpenViewer={setViewerIndex}
              />
            </main>
          </div>

          {/* 纪念相册：后台 Album 实体（Stage 1.3 合并进前台唯一入口）。
              2026-12-02：始终渲染 —— 0 册时也要能看到「新建相册」入口（此前整块不渲染，
              新建入口只剩顶栏那颗被悬浮件盖住的按钮）。 */}
          <AlbumGalleryGrid
            albums={albums}
            onRefresh={refresh}
            action={
              isNativePlatform() && isUnlocked ? <AlbumComposer onCreated={refresh} variant="pill" /> : undefined
            }
          />

          {/* 旅行档案视图（Stage 1.4） */}
          {showArchive && selectedCity && (
            <TravelArchiveView
              city={{
                name: selectedCity.name,
                province: selectedCity.province,
                images: selectedCity.images,
                /* 分日数据（DAY 01/02/03）——档案按天分组渲染，缺了就退化成单天 */
                days: selectedCity.days,
                date: formatDotDate(selectedCity.date),
              }}
              onClose={() => setShowArchive(false)}
            />
          )}

          {/* 旅行星图（Stage 1.4） */}
          {showStarMap && (
            <AlbumStarMapOverlay
              cities={starCities}
              stats={{ cities: starCities.length, days: totalDays, photos: totalPhotos }}
              onSelectCity={handleStarMapSelect}
              onClose={() => setShowStarMap(false)}
            />
          )}
          {viewerIndex !== null && selectedCity && (
            <ErrorBoundary label="PhotoMorphViewer">
              <PhotoMorphViewer
                images={selectedCity.images}
                initialIndex={viewerIndex}
                onClose={() => setViewerIndex(null)}
                cityName={selectedCity.name}
                onChat={(url) => {
                  setChatPhoto({ url, key: url, cityName: selectedCity.name, date: formatDotDate(selectedCity.date) })
                  setView('chat')
                }}
              />
            </ErrorBoundary>
          )}
        </div>
      </div>
    )
  }

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={sceneKey}
        className="album-mode-scene"
        /* 只动 opacity：任何 transform/will-change 都会把这一层变成 fixed 后代的包含块，
           像素页的全屏浮层（档案/星图/查看器）就会丢失「相对视口」语义。 */
        initial={isModeScene ? { opacity: 0 } : false}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: reduceMotion ? 0.12 : isModeScene ? 0.2 : 0, ease: [0.22, 1, 0.36, 1] }}
      >
        {sceneNode}
      </motion.div>
    </AnimatePresence>
  )
}