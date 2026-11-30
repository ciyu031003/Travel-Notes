'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, type CSSProperties } from 'react'
import { CalendarRange, Camera, MapPin } from 'lucide-react'
import RemoteImage from '@/components/mobile/RemoteImage'
import { travelDetailHref } from '@/lib/routes'

/**
 * Web 端「旅行的丝线」时间线（独立于移动端的时间线设计）。
 *
 * 设计：
 *  · 时间是一根从页首垂下的丝线（每个节点一段轻微 S 形 SVG，斜率和上一段连续 → 整根线是活的）；
 *  · 每段旅行 / 回忆是挂在这根线上的物件：黄铜针 → 线头 → 悬着的纸卡（左右交替）；
 *  · 卡片是 3D 悬浮的：静息时绕针做极小的钟摆摆动（CSS breeze），鼠标靠近时
 *    rotateX / rotateY 跟随（rAF 里按距离衰减写 --rx/--ry），离得远的卡不受影响；
 *  · 滚动进入视口时线被「缝」出来（stroke-dashoffset）+ 卡片上浮；
 *  · prefers-reduced-motion 全部退化为静态（见 web-timeline.css）。
 *
 * 只在 >=1024px 挂载（页面用 useIsWebViewport 判定），移动端继续走原来的移动设计。
 */

export interface WebTimelineEntry {
  id: number
  type: 'travel' | 'memory'
  title: string
  date: string
  description?: string
  location?: string | null
  slug?: string
  cover?: string | null
  travelTitle?: string
  mood?: string | null
  albumCover?: string | null
  albumTitle?: string | null
  photoCount?: number
  dayCount?: number
  endDate?: string | null
}

export interface WebTimelineYear {
  year: number
  entries: WebTimelineEntry[]
}

export interface WebTimelineProps {
  years: WebTimelineYear[]
  loading?: boolean
  error?: string
}

function pad2(n: number): string {
  return n < 10 ? '0' + n : String(n)
}

/** 当年日期显示为 06.04，跨年显示 2023.06.04 */
function startLabel(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const now = new Date()
  const mm = pad2(d.getMonth() + 1)
  const dd = pad2(d.getDate())
  return d.getFullYear() === now.getFullYear() ? mm + '.' + dd : d.getFullYear() + '.' + mm + '.' + dd
}

function rangeLabel(entry: WebTimelineEntry): string {
  const start = startLabel(entry.date)
  if (!entry.endDate) return start
  const end = startLabel(entry.endDate)
  return start === end ? start : start + ' – ' + end
}

function coverOf(entry: WebTimelineEntry): string | null {
  return entry.cover || entry.albumCover || null
}

type Row =
  | { kind: 'year'; key: string; year: number; count: number }
  | {
      kind: 'entry'
      key: string
      entry: WebTimelineEntry
      side: 'left' | 'right'
      serial: number
      feature: boolean
      stringLen: number
      breezeDur: number
      breezeDelay: number
    }

const SEG_PATH = 'M50 0 C64 30 36 70 50 100'
const STRING_LENS = [52, 74, 44, 64]
/** 静止角（°）：参考站实测 -2.2 / +1.5 / -1.1 / +2.0，正负交替 → 像被同一阵风吹过 */
const SWAY_BASE = [-2.2, 1.5, -1.1, 2.0]

function buildRows(years: WebTimelineYear[]): Row[] {
  const out: Row[] = []
  let serial = 0
  for (const y of years) {
    if (!y.entries.length) continue
    out.push({ kind: 'year', key: 'y-' + y.year, year: y.year, count: y.entries.length })
    y.entries.forEach((entry, i) => {
      serial += 1
      out.push({
        kind: 'entry',
        key: 'e-' + entry.type + '-' + entry.id + '-' + entry.date,
        entry,
        side: i % 2 === 0 ? 'left' : 'right',
        serial,
        // 每三张里有一张主图卡（更大、更竖），制造节奏起伏
        feature: serial % 3 === 2,
        // 线头长度轮换：卡片挂得有高有低，线才不像刻度尺
        stringLen: STRING_LENS[serial % STRING_LENS.length],
        // 取一位小数：SSR 与客户端必须逐字符一致，否则 <div style> 的自定义属性会
        // 报 hydration mismatch（浮点尾数在两端序列化不同，实测踩到）
        breezeDur: Math.round((8 + ((serial * 1.7) % 4)) * 10) / 10,
        breezeDelay: -Math.round(((serial * 2.3) % 7) * 10) / 10,
      })
    })
  }
  return out
}

export default function WebTimeline({ years, loading, error }: WebTimelineProps) {
  const flowRef = useRef<HTMLDivElement | null>(null)
  const rows = useMemo(() => buildRows(loading ? [] : years), [years, loading])

  const stats = useMemo(() => {
    const entries = years.flatMap((y) => y.entries)
    const travels = entries.filter((e) => e.type === 'travel').length
    return { travels, memories: entries.length - travels, years: years.length }
  }, [years])

  /* ── 入场：滚动到视口才「缝线 + 上浮」 ─────────────────────────────── */
  useEffect(() => {
    const root = flowRef.current
    if (!root) return
    const items = Array.from(root.querySelectorAll<HTMLElement>('[data-wtl-reveal]'))
    if (!items.length) return
    if (typeof IntersectionObserver === 'undefined') {
      items.forEach((el) => el.classList.add('is-in'))
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          entry.target.classList.add('is-in')
          io.unobserve(entry.target)
        }
      },
      { rootMargin: '0px 0px -10% 0px', threshold: 0.08 },
    )
    items.forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [rows.length])

  /* ── 鼠标：距离衰减的 3D 倾斜 + 跟随柔光 ────────────────────────────── */
  useEffect(() => {
    const root = flowRef.current
    if (!root) return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (mq.matches) return
    // 触屏/无精确指针设备不挂鼠标倾斜（只有 hover 才有意义，参考站同款取舍）
    if (typeof window.matchMedia === 'function' && !window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      return
    }

    interface Metric {
      card: HTMLElement
      hang: HTMLElement | null
      cx: number
      cy: number
      /** 目标角度（指针算出） */
      trx: number
      try_: number
      tsw: number
      /** 当前角度（逐帧 lerp 追目标） */
      crx: number
      cry: number
      csw: number
    }
    let metrics: Metric[] = []
    let loop = 0
    let pointerX = 0
    let pointerY = 0
    let inside = false

    const measure = () => {
      const rect = root.getBoundingClientRect()
      metrics = Array.from(root.querySelectorAll<HTMLElement>('[data-wtl-card]')).map((card) => {
        const r = card.getBoundingClientRect()
        const prev = metrics.find((m) => m.card === card)
        return {
          card,
          hang: card.parentElement,
          cx: r.left + r.width / 2 - rect.left,
          cy: r.top + r.height / 2 - rect.top,
          trx: 0,
          try_: 0,
          tsw: 0,
          crx: prev?.crx ?? 0,
          cry: prev?.cry ?? 0,
          csw: prev?.csw ?? 0,
        }
      })
    }

    const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

    /** 由指针位置算出每张卡的目标角度：越近越明显，远处完全不动 */
    const aim = () => {
      if (inside) {
        const rect = root.getBoundingClientRect()
        const px = pointerX - rect.left
        const py = pointerY - rect.top
        root.style.setProperty('--gx', px + 'px')
        root.style.setProperty('--gy', py + 'px')
        for (const m of metrics) {
          const dx = px - m.cx
          const dy = py - m.cy
          const influence = Math.max(0, 1 - Math.hypot(dx, dy) / 640)
          m.try_ = influence <= 0.02 ? 0 : clamp((dx / 9) * influence, -8, 8)
          m.trx = influence <= 0.02 ? 0 : clamp((-dy / 9) * influence, -6, 6)
          m.tsw = influence <= 0.02 ? 0 : clamp((dx / 16) * influence, -2.4, 2.4)
        }
      } else {
        for (const m of metrics) {
          m.trx = 0
          m.try_ = 0
          m.tsw = 0
        }
      }
    }

    /**
     * 逐帧 lerp（≈ 临界阻尼弹簧）：直接赋值会在高频 pointermove 下抖动，
     * 手感也像"贴鼠标"而不是"被气流推"。
     */
    const tick = () => {
      aim()
      let moving = false
      for (const m of metrics) {
        m.crx += (m.trx - m.crx) * 0.12
        m.cry += (m.try_ - m.cry) * 0.12
        m.csw += (m.tsw - m.csw) * 0.12
        if (Math.abs(m.trx - m.crx) > 0.01 || Math.abs(m.try_ - m.cry) > 0.01 || Math.abs(m.tsw - m.csw) > 0.01) {
          moving = true
        } else {
          m.crx = m.trx
          m.cry = m.try_
          m.csw = m.tsw
        }
        m.card.style.setProperty('--rx', m.crx.toFixed(2) + 'deg')
        m.card.style.setProperty('--ry', m.cry.toFixed(2) + 'deg')
        m.hang?.style.setProperty('--sway', m.csw.toFixed(2) + 'deg')
      }
      if (moving || inside) {
        loop = requestAnimationFrame(tick)
      } else {
        loop = 0
      }
    }

    const start = () => {
      if (!loop) loop = requestAnimationFrame(tick)
    }

    const onPointerMove = (event: PointerEvent) => {
      inside = true
      pointerX = event.clientX
      pointerY = event.clientY
      start()
    }
    const onPointerLeave = () => {
      inside = false
      start()
    }

    measure()
    // 图片加载会改变卡片高度 —— 进场后补测两次，避免倾斜中心偏移
    const t1 = window.setTimeout(measure, 600)
    const t2 = window.setTimeout(measure, 1800)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measure()) : null
    ro?.observe(root)

    root.addEventListener('pointermove', onPointerMove, { passive: true })
    root.addEventListener('pointerleave', onPointerLeave)
    return () => {
      window.clearTimeout(t1)
      window.clearTimeout(t2)
      ro?.disconnect()
      root.removeEventListener('pointermove', onPointerMove)
      root.removeEventListener('pointerleave', onPointerLeave)
      if (loop) cancelAnimationFrame(loop)
    }
  }, [rows.length])

  return (
    <div className="wtl-root">
      <header className="wtl-head">
        <p className="wtl-eyebrow">Time Line</p>
        <h1 className="wtl-title">
          走过的<em>时光</em>
        </h1>
        <p className="wtl-lede">
          时间是一根线，从很远的地方垂下来，经过我们每一次出发、每一次心动。
          每一段旅程都挂在这根线上，回来的时候，轻轻一碰就会晃。
        </p>
        <div className="wtl-legend">
          {loading ? (
            <span>正在把线理顺…</span>
          ) : (
            <>
              <span>{stats.travels} 段旅程</span>
              <i aria-hidden="true" />
              <span>{stats.memories} 段回忆</span>
              <i aria-hidden="true" />
              <span>{stats.years} 年</span>
            </>
          )}
        </div>
      </header>

      <div className="wtl-stage">
        <div className="wtl-flow" ref={flowRef}>
          <span className="wtl-glow" aria-hidden="true" />
          <div className="wtl-knot" aria-hidden="true">
            <span className="wtl-knot-dot" />
            <span className="wtl-knot-label">最初的线头</span>
          </div>

          {error ? (
            <div className="wtl-empty" role="alert">
              <b>时间线没能加载</b>
              <p>{error}</p>
            </div>
          ) : loading ? (
            <TimelineSkeleton />
          ) : rows.length === 0 ? (
            <div className="wtl-empty">
              <b>线上还什么都没有</b>
              <p>从第一段旅行开始，慢慢把日子挂上去。</p>
            </div>
          ) : (
            rows.map((row) =>
              row.kind === 'year' ? (
                <section key={row.key} className="wtl-year" data-wtl-reveal>
                  <Thread />
                  <span className="wtl-year-rule" aria-hidden="true" />
                  <span className="wtl-year-bead">
                    <b className="wtl-year-num">{row.year}</b>
                    <span className="wtl-year-count">{row.count} 段</span>
                  </span>
                  <span className="wtl-year-rule" aria-hidden="true" />
                </section>
              ) : (
                <EntryNode key={row.key} row={row} />
              ),
            )
          )}

          <div className="wtl-end" aria-hidden="true">
            <span className="wtl-end-line" />
            <span className="wtl-end-text">未完待续</span>
          </div>
        </div>
      </div>
    </div>
  )
}

/** 一段丝：viewBox 拉伸到节点高度，各段斜率在接缝处连续 → 整根线是一条会呼吸的曲线 */
function Thread() {
  return (
    <svg className="wtl-seg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path d={SEG_PATH} />
    </svg>
  )
}

function EntryNode({ row }: { row: Extract<Row, { kind: 'entry' }> }) {
  const entry = row.entry
  const isTravel = entry.type === 'travel'
  const nodeStyle = { '--wtl-string': row.stringLen + 'px' } as CSSProperties
  const breezeStyle = {
    '--breeze-dur': row.breezeDur + 's',
    '--breeze-delay': row.breezeDelay + 's',
    '--sway0': SWAY_BASE[row.serial % SWAY_BASE.length] + 'deg',
  } as CSSProperties

  const body = isTravel ? <TravelCard entry={entry} serial={row.serial} /> : <MemoryCard entry={entry} />
  const href = isTravel && entry.slug ? travelDetailHref(entry.slug) : null

  return (
    <article
      className="wtl-node"
      data-side={row.side}
      data-feature={row.feature ? '1' : '0'}
      data-wtl-reveal
      style={nodeStyle}
    >
      <Thread />
      <span className="wtl-pin" aria-hidden="true" />
      <span className="wtl-string" aria-hidden="true" />
      <div className="wtl-breeze" style={breezeStyle}>
        <div className="wtl-hang">
          {href ? (
            <Link href={href} className="wtl-card" data-wtl-card aria-label={entry.title}>
              {body}
            </Link>
          ) : isTravel ? (
            <div className="wtl-card" data-wtl-card>
              {body}
            </div>
          ) : (
            // 回忆是便签，本身就是被挂的物件（.wtl-note 自带 data-wtl-card），不再套一层纸卡
            body
          )}
        </div>
      </div>
    </article>
  )
}

function TravelCard({ entry, serial }: { entry: WebTimelineEntry; serial: number }) {
  const cover = coverOf(entry)
  return (
    <>
      <figure className="wtl-photo">
        {cover ? (
          <RemoteImage
            src={cover}
            alt={entry.title}
            variant="preview"
            fill
            priority={serial <= 2}
            className="object-cover"
          />
        ) : (
          <div className="wtl-photo-empty" aria-hidden="true">
            旅
          </div>
        )}
        <span className="wtl-photo-tag">旅行</span>
      </figure>
      <div className="wtl-caption">
        <div className="wtl-date">
          <span>{rangeLabel(entry)}</span>
          {entry.albumTitle ? <span>· {entry.albumTitle}</span> : null}
          <i aria-hidden="true" />
        </div>
        <h3 className="wtl-card-title">{entry.title}</h3>
        {entry.description ? <p className="wtl-card-desc">{entry.description}</p> : null}
        <div className="wtl-meta">
          {entry.location ? (
            <span>
              <MapPin />
              {entry.location}
            </span>
          ) : null}
          {entry.dayCount && entry.dayCount > 1 ? (
            <span>
              <CalendarRange />
              {entry.dayCount} 天
            </span>
          ) : null}
          {entry.photoCount && entry.photoCount > 0 ? (
            <span className="wtl-meta-accent">
              <Camera />
              {entry.photoCount} 张照片
            </span>
          ) : null}
        </div>
      </div>
      <span className="wtl-index" aria-hidden="true">
        {pad2(serial)}
      </span>
    </>
  )
}

function MemoryCard({ entry }: { entry: WebTimelineEntry }) {
  return (
    <div className="wtl-note" data-wtl-card>
      <div className="wtl-note-mark" aria-hidden="true">
        “
      </div>
      <h3 className="wtl-note-title">{entry.title}</h3>
      {entry.description ? <p className="wtl-note-text">{entry.description}</p> : null}
      <div className="wtl-note-foot">
        <span>
          {startLabel(entry.date)}
          {entry.travelTitle ? ' · ' + entry.travelTitle : ''}
        </span>
        {entry.mood ? <span className="wtl-mood">{entry.mood}</span> : null}
      </div>
    </div>
  )
}

function TimelineSkeleton() {
  return (
    <div aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <article
          key={i}
          className="wtl-node is-in"
          data-side={i % 2 === 0 ? 'left' : 'right'}
          style={{ '--wtl-string': 46 + i * 8 + 'px' } as CSSProperties}
        >
          <Thread />
          <span className="wtl-pin" />
          <span className="wtl-string" />
          <div className="wtl-breeze" style={{ animation: 'none' }}>
            <div className="wtl-hang">
              <div className="wtl-card">
                <figure className="wtl-photo">
                  <div className="wtl-photo-empty">·</div>
                </figure>
                <div className="wtl-caption">
                  <div className="wtl-date">
                    <span>正在加载</span>
                    <i />
                  </div>
                  <h3 className="wtl-card-title">把线理顺中…</h3>
                  <p className="wtl-card-desc">马上就能看到走过的每一段路。</p>
                </div>
              </div>
            </div>
          </div>
        </article>
      ))}
    </div>
  )
}
