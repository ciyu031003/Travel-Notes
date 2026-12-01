'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { LargeTitle } from '@/components/mobile/LargeTitle'
import { Icon } from '@/components/mobile/Icon'
// 动效能力探测统一走 components/motion 的 M1 原语（reduced / low-end / 精确指针三线降级），
// 本组件不另写一套 matchMedia，避免两条降级线的判定口径漂移。
import { useMotionEnv } from '@/components/motion/use-motion-env'
import { RefreshCw, Sparkles } from '@/lib/mobile/icon-system'
import { Timeline3DCard } from './Timeline3DCard'
import {
  buildTimeline3DRows,
  timelineStats,
  type Timeline3DYear,
} from './timeline-3d-data'

/**
 * 移动端「3D 悬浮卡片」时间线（M2）
 * ===========================================================================
 * 移植来源：Web 端「旅行的丝线」（components/web/timeline/WebTimeline.tsx）的视觉语言
 * —— 一根线贯穿、卡片挂在线上、日期/序号/封面/元信息。参考文档：
 * docs/design/web-timeline-reference.md（绳/挂钩/卡片比例）与
 * docs/design/open-source-motion-picks.md 第 2 条（apple-cards-carousel → scroll-snap 纵向轨道）。
 *
 * 移动端落点差异（为什么不是照搬 Web）：
 *   · Web 是「左右交替 + 鼠标 hover 倾斜」的桌面皮肤；移动端没有 hover，也放不下两侧交替，
 *     所以把「悬挂」改成**纵向 scroll-snap 轨道**：卡片经过视口中心时正立（rotateX 0 /
 *     translateZ 0 / scale 1 / opacity 1），离开中心按距离衰减出 3D 深度（rotateX ≤10°、
 *     translateZ ≤ -130px、scale 0.92、opacity 0.55），形成"悬浮在一叠纸片上方"的纵深；
 *   · 串联线改成轨道左侧的绝对定位竖线 + 每张卡的节点；当前卡的节点高亮，线身用
 *     scaleY 跟随当前卡（只动 transform），这就是 Web「丝线 + 黄铜针」的移动端转译。
 *
 * 性能铁律（本文件的核心约束）：
 *   1. 只用 transform / opacity 写 style；不碰 top/left/width/height/filter；
 *   2. 布局只在 measure() 里读一次（rect 批量读 → 无写），滚动帧只读 scrollTop 与缓存的
 *      centerY，绝不在滚动里 getBoundingClientRect；
 *   3. scroll 监听 { passive: true } + rAF 节流；停止滚动即不再排帧（无常驻 rAF）；
 *   4. 只更新视口附近的卡（±0.9 屏，落点已在屏幕外），一帧内参与动画的对象 2~4 个（≤6）；
 *   5. prefers-reduced-motion：不写任何 transform/opacity（全静态 + CSS 淡入）；
 *      html.low-end：深度减半（k=0.5），并去掉装饰性模糊（见 timeline-3d.css）；
 *      两条降级线由 components/motion 的 useMotionEnv 统一判定；
 *   6. 卸载时解绑 scroll/resize/ResizeObserver 并取消 rAF。
 */

/** 深度饱和点：卡片中心离视口中心 0.58 屏时达到最大深度（正好是相邻 snap 位的距离） */
const DEPTH_SPAN = 0.58
/** 最大 rotateX（°）—— 参考文档要求 8–12°，取 10 */
const ROTATE_MAX = 10
/** 最大 translateZ（px）—— 参考文档要求 -80 ~ -140，取 -130 */
const DEPTH_Z = -130
/** 最大缩放收缩（1 - 0.08 = 0.92） */
const SCALE_LOSS = 0.08
/** 最大透明度衰减（1 - 0.45 = 0.55） */
const OPACITY_LOSS = 0.45
/**
 * 超出这个屏数就不写 style（视口外的卡保持静止，避免无谓的样式写入）。
 * 0.9 屏 ≈ 760px，已经大于视口半高（844/2 = 422），即被剔除的卡一定在屏幕外，
 * 因此复位不可见；反过来同一帧最多只有 3~4 张卡在写 style（任务要求 ≤6）。
 */
const CULL_SCREENS = 0.9
/** 停止滚动多久后摘掉 is-scrolling（滚动中的线身跟随不要补间，否则"追不上"卡片） */
const SCROLL_IDLE_MS = 140
/** 归一化进度低于该值视为「已到中心」，清掉内联样式回到 CSS 静息态 */
const REST_EPSILON = 0.008

interface Timeline3DProps {
  years: Timeline3DYear[]
  loading?: boolean
  /** 重新拉取（原页面的下拉刷新由页头刷新按钮替代：轨道是独立滚动容器） */
  onRefresh?: () => void
}

export default function MobileTimeline3D({ years, loading, onRefresh }: Timeline3DProps) {
  const rows = useMemo(() => buildTimeline3DRows(loading ? [] : years), [years, loading])
  const stats = useMemo(() => timelineStats(loading ? [] : years), [years, loading])

  const scrollerRef = useRef<HTMLDivElement | null>(null)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const fillRef = useRef<HTMLSpanElement | null>(null)
  const yearBarRef = useRef<HTMLDivElement | null>(null)
  /** 年份跳转用的是程序化 smooth scroll：期间不要开启吸附，否则 Chrome 会中途改吸到前一张卡 */
  const suppressSnapUntil = useRef(0)
  const [spinning, setSpinning] = useState(false)
  /** reduced / low-end 由动效原语统一判定（挂载后才读真实值，SSR 首帧为静态） */
  const { reduced, lowEnd } = useMotionEnv()

  const handleRefresh = () => {
    if (!onRefresh) return
    setSpinning(true)
    onRefresh()
  }

  // 数据回来了就停掉刷新图标（reload 内部会置 loading；快照命中时可能不置）
  useEffect(() => {
    if (!loading) setSpinning(false)
  }, [loading])

  /* ── 滚动引擎 ─────────────────────────────────────────────────────────── */
  useEffect(() => {
    const scroller = scrollerRef.current
    const track = trackRef.current
    if (!scroller || !track || loading) return

    /** 深度系数：低端机减半（任务要求）；reduce 时整段跳过，不写任何 transform/opacity */
    const depthScale = lowEnd ? 0.5 : 1

    interface Metric {
      index: number
      year: number
      /** 该行中心在滚动内容坐标系里的位置（measure 时缓存，滚动帧不再读 rect） */
      centerY: number
      frame: HTMLElement | null
      node: HTMLElement | null
      card: HTMLElement | null
    }

    let metrics: Metric[] = []
    let trackTop = 0
    let trackHeight = 1
    let raf = 0
    let measureRaf = 0
    let idleTimer = 0
    let activeIndex = -1
    /** 当前处于「已被写过 style」状态的下标，用于离开视口时精确复位 */
    const dirty = new Set<number>()
    /**
     * 吸附是「首帧之后再开」的：
     * 页面第一次渲染时若就带 scroll-snap-type，Chrome 会在布局完成后把 scrollTop 从 0
     * 补到最近的吸附点（实测跳到 122px，大标题被顶掉半截，是可见的加载抖动）。
     * 因此初始 scroll-snap-type: none，等用户真正开始滚动（第一个 scroll 事件）再挂
     * .is-snapping；吸附只在这个滚动过程结束时生效 → 用户滚完自然停在卡片中心。
     */
    let snapping = false

    /** 复位一张卡：清掉内联 transform/opacity，并摘掉 will-change（is-live） */
    const restFrame = (m: Metric) => {
      if (!m.frame) return
      m.frame.style.transform = ''
      m.frame.style.opacity = ''
      m.frame.classList.remove('is-live')
    }

    const setActive = (index: number) => {
      if (index === activeIndex) return
      const prev = metrics[activeIndex]
      if (prev) {
        prev.node?.classList.remove('is-active')
        prev.card?.classList.remove('is-active')
      }
      activeIndex = index
      const next = metrics[index]
      if (!next) return
      next.node?.classList.add('is-active')
      next.card?.classList.add('is-active')

      const bar = yearBarRef.current
      if (bar) {
        const chips = bar.querySelectorAll<HTMLElement>('[data-tl3d-year]')
        chips.forEach((chip) => {
          const on = Number(chip.dataset.tl3dYear) === next.year
          chip.classList.toggle('is-active', on)
          if (on) chip.setAttribute('aria-current', 'true')
          else chip.removeAttribute('aria-current')
        })
      }

      const fill = fillRef.current
      if (fill) {
        // 线身只做 scaleY（transform），origin 在顶部 → 从轨道顶"长"到当前节点
        const ratio = Math.max(0, Math.min(1, (next.centerY - trackTop) / trackHeight))
        fill.style.transform = 'scaleY(' + ratio.toFixed(4) + ')'
      }
    }

    const update = () => {
      const viewport = scroller.clientHeight || 1
      const scrollTop = scroller.scrollTop
      const center = scrollTop + viewport / 2
      let bestIndex = -1
      let bestAbs = Number.POSITIVE_INFINITY

      for (let i = 0; i < metrics.length; i += 1) {
        const m = metrics[i]
        const delta = (m.centerY - center) / viewport
        const abs = delta < 0 ? -delta : delta
        if (abs < bestAbs) {
          bestAbs = abs
          bestIndex = m.index
        }

        // 视口外：复位一次，之后不再写
        if (abs > CULL_SCREENS) {
          if (dirty.delete(m.index)) restFrame(m)
          continue
        }

        const n = Math.min(1, abs / DEPTH_SPAN)
        if (reduced || n <= REST_EPSILON) {
          if (dirty.delete(m.index)) restFrame(m)
          continue
        }

        // 卡片在视口中心下方（delta > 0）时绕 X 轴"后仰"，上方则"前倾"，
        // 两侧对称 → 视觉上像一叠沿纵向弧面排开的纸片（不是整卡乱转）。
        const dir = delta > 0 ? 1 : -1
        const rx = (-ROTATE_MAX * n * dir * depthScale).toFixed(2)
        const tz = (DEPTH_Z * n * depthScale).toFixed(1)
        const sc = (1 - SCALE_LOSS * n * depthScale).toFixed(3)
        // 低端机再减一档透明度衰减：少一点"远处的卡几乎看不见"的观感损失
        const opLoss = lowEnd ? OPACITY_LOSS * 0.7 : OPACITY_LOSS
        const op = (1 - opLoss * n).toFixed(3)

        if (m.frame) {
          m.frame.style.transform =
            'rotateX(' + rx + 'deg) translateZ(' + tz + 'px) scale(' + sc + ')'
          m.frame.style.opacity = op
          // will-change 只在"正在参与动画"的卡上，离开即摘（禁止常驻）
          if (!dirty.has(m.index)) m.frame.classList.add('is-live')
          dirty.add(m.index)
        }
      }

      // 中心 ±半屏内才认「当前卡」；落在年份分隔行时保持上一张的高亮，避免闪烁
      if (bestAbs <= 0.5) setActive(bestIndex)
    }

    const measure = () => {
      const scrollerRect = scroller.getBoundingClientRect()
      const trackRect = track.getBoundingClientRect()
      trackTop = trackRect.top - scrollerRect.top + scroller.scrollTop
      trackHeight = Math.max(1, trackRect.height)

      const els = track.querySelectorAll<HTMLElement>('[data-tl3d-row]')
      const next: Metric[] = []
      els.forEach((row, index) => {
        const rect = row.getBoundingClientRect()
        next.push({
          index,
          year: Number(row.dataset.year || 0),
          centerY: trackTop + (rect.top - trackRect.top) + rect.height / 2,
          frame: row.querySelector<HTMLElement>('[data-tl3d-frame]'),
          node: row.querySelector<HTMLElement>('[data-tl3d-node]'),
          card: row.querySelector<HTMLElement>('[data-tl3d-card]'),
        })
      })
      metrics = next
      update()
    }

    /** 布局变化（图片加载/旋转屏/字体替换）合并到一帧里重量 */
    const scheduleMeasure = () => {
      if (measureRaf) return
      measureRaf = requestAnimationFrame(() => {
        measureRaf = 0
        measure()
      })
    }

    const onScroll = () => {
      if (!snapping && !reduced && Date.now() > suppressSnapUntil.current) {
        snapping = true
        scroller.classList.add('is-snapping')
      }
      track.classList.add('is-scrolling')
      if (idleTimer) window.clearTimeout(idleTimer)
      idleTimer = window.setTimeout(() => {
        idleTimer = 0
        track.classList.remove('is-scrolling')
        // 兜底补一帧：scroll-snap 的收尾位移有时不产生 trailing scroll 事件，
        // 不补这一帧会停在「上一位置」的深度上（实测：吸附回中心后卡还歪着）。
        update()
      }, SCROLL_IDLE_MS)

      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        update()
      })
    }

    measure()

    scroller.addEventListener('scroll', onScroll, { passive: true })
    // scrollend（Chrome 114+）是吸附收尾的唯一可靠信号；不支持时靠上面的 idle 兜底
    const onScrollEnd = () => update()
    if ('onscrollend' in scroller) scroller.addEventListener('scrollend', onScrollEnd)
    window.addEventListener('resize', scheduleMeasure)
    window.addEventListener('orientationchange', scheduleMeasure)

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleMeasure) : null
    ro?.observe(track)

    // 字体替换会改变卡片高度（衬线标题换行），replace 后再校一次
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(scheduleMeasure).catch(() => undefined)
    }

    return () => {
      scroller.removeEventListener('scroll', onScroll)
      if ('onscrollend' in scroller) scroller.removeEventListener('scrollend', onScrollEnd)
      window.removeEventListener('resize', scheduleMeasure)
      window.removeEventListener('orientationchange', scheduleMeasure)
      ro?.disconnect()
      if (raf) cancelAnimationFrame(raf)
      if (measureRaf) cancelAnimationFrame(measureRaf)
      if (idleTimer) window.clearTimeout(idleTimer)
      track.classList.remove('is-scrolling')
      scroller.classList.remove('is-snapping')
      // 卸载 / 降级重开时清掉内联样式与 will-change
      // （组件可能因为切桌面分支、换路由、用户在系统里开了"减少动态"而整体消失）
      metrics.forEach((m) => restFrame(m))
    }
  }, [loading, rows.length, reduced, lowEnd])

  /* ── 年份跳转：把该年第一张卡滚到视口中心（snap 会接管落点） ───────────── */
  const jumpToYear = (year: number) => {
    const scroller = scrollerRef.current
    const track = trackRef.current
    if (!scroller || !track) return
    const target =
      track.querySelector<HTMLElement>('[data-tl3d-row][data-year="' + year + '"]') ??
      track.querySelector<HTMLElement>('[data-tl3d-year-anchor="' + year + '"]')
    if (!target) return
    const scrollerRect = scroller.getBoundingClientRect()
    const rect = target.getBoundingClientRect()
    const top = rect.top - scrollerRect.top + scroller.scrollTop + rect.height / 2 - scroller.clientHeight / 2
    // 1s 内不开吸附：smooth 滚动途中切换 snap-type 会让浏览器按当前位置重新吸附，
    // 结果停在目标的前一张卡上（实测跳 2026 却停在 2027 最后一张）。
    suppressSnapUntil.current = Date.now() + 1000
    scroller.scrollTo({
      top: Math.max(0, top),
      behavior: reduced ? 'auto' : 'smooth',
    })
  }

  const yearGroups = useMemo(() => (loading ? [] : years.filter((y) => y.entries.length > 0)), [years, loading])

  return (
    <div className="tl3d-page m-safe-top" ref={scrollerRef} aria-busy={loading ? true : undefined}>
      <LargeTitle
        title="走过的时光"
        eyebrow="甜途 · 时光"
        subtitle={
          loading
            ? '正在把线理顺…'
            : stats.years > 0
              ? stats.travels + ' 段旅程 · ' + stats.memories + ' 段回忆 · ' + stats.years + ' 年'
              : '按年份回顾每一段旅行与回忆'
        }
        back="/me"
        trailing={
          onRefresh ? (
            <button
              type="button"
              className="m-nav-icon"
              onClick={handleRefresh}
              aria-label="刷新时间线"
            >
              <Icon icon={RefreshCw} size="md" className={spinning ? 'tl3d-spin' : undefined} />
            </button>
          ) : undefined
        }
      />

      {yearGroups.length > 0 ? (
        <div className="tl3d-years" ref={yearBarRef} role="group" aria-label="按年份跳转">
          {yearGroups.map((group) => (
            <button
              key={group.year}
              type="button"
              className="tl3d-year-chip"
              data-tl3d-year={group.year}
              onClick={() => jumpToYear(group.year)}
              aria-label={'跳到 ' + group.year + ' 年'}
            >
              {group.year}
              <span aria-hidden="true">{group.entries.length}</span>
            </button>
          ))}
        </div>
      ) : null}

      {loading ? (
        <div className="tl3d-track tl3d-track-skeleton" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div className="tl3d-row" key={i}>
              <div className="tl3d-frame">
                <div className="tl3d-card">
                  <div className="tl3d-poster tl3d-sk-poster" data-art={i} />
                  <div className="tl3d-body">
                    <span className="tl3d-sk-line tl3d-sk-line-date" />
                    <span className="tl3d-sk-line tl3d-sk-line-title" />
                    <span className="tl3d-sk-line tl3d-sk-line-desc" />
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="tl3d-empty">
          <span className="tl3d-empty-glyph" aria-hidden="true">
            <Icon icon={Sparkles} size="lg" tone="accent" />
          </span>
          <p className="tl3d-empty-title">时间线上还没有故事</p>
          <p className="tl3d-empty-text">从第一段旅行开始，把日子一段段挂到线上。</p>
          <Link href="/travel/new" className="tl3d-empty-cta">
            记录第一段旅程
          </Link>
        </div>
      ) : (
        <div className="tl3d-track" ref={trackRef}>
          <span className="tl3d-rail" aria-hidden="true">
            <span className="tl3d-rail-fill" ref={fillRef} />
          </span>

          {rows.map((row) =>
            row.kind === 'year' ? (
              <div className="tl3d-yearRow" key={row.key} data-tl3d-year-anchor={row.year}>
                <span className="tl3d-year-bead" aria-hidden="true" />
                <h2 className="tl3d-year-label">
                  {row.year}
                  <span>{row.count} 段</span>
                </h2>
                <span className="tl3d-year-rule" aria-hidden="true" />
              </div>
            ) : (
              <article
                className="tl3d-row"
                // key 带流水号：数据源里 TimelineItem 与 Memory 可能给出同 id 同日的记录
                // （/api/timeline 合并两表时产生），只用 type+id+date 会撞 key。
                key={row.serial + '-' + row.key}
                data-tl3d-row
                data-year={row.year}
                aria-label={row.serial + ' · ' + row.entry.title}
              >
                <span className="tl3d-node" data-tl3d-node aria-hidden="true" />
                <div className="tl3d-frame" data-tl3d-frame>
                  <Timeline3DCard entry={row.entry} serial={row.serial} art={row.art} />
                </div>
              </article>
            ),
          )}

          <div className="tl3d-end" aria-hidden="true">
            <span className="tl3d-end-line" />
            <span className="tl3d-end-text">未完待续</span>
          </div>
        </div>
      )}
    </div>
  )
}
