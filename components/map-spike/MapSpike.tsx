'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isAmapConfigured, loadAmap, type AmapMapLike, type AmapNamespace } from '@/lib/map/amap-loader'

/** 验收门槛（与方案 v2 §8 P0.5 一致：**首开总量** = 脚本加载 + 图面初始化） */
const THRESHOLD = {
  firstOpenMs: 2500,
  dragFpsP50: 45,
  /** 3 秒采样内至少要有这么多次拖动事件，样本才有效（不拖时 rAF 恒 60fps，会误判 PASS） */
  minDragEvents: 20,
}

interface FpsSample {
  /** 拖动期间瞬时帧率的中位数 */
  median: number
  /** 慢帧侧：5% 分位瞬时帧率（越低越卡） */
  p5: number
  /** 最慢的一帧对应的瞬时帧率 */
  worst: number
  frames: number
  dragEvents: number
  /** 拖动事件不够 → 样本无效，不能拿来判定 */
  valid: boolean
}

interface PerfResult {
  loadMs: number | null
  readyMs: number | null
  /** complete 事件未触发、由 6s 兜底置为就绪：不计入门槛 */
  readyByFallback: boolean
  fps: FpsSample | null
}

/** 真正的中位/分位：对「瞬时帧率数组」取分位，而不是对帧间隔取倒数 */
function medianOf(sorted: number[]): number {
  if (sorted.length === 0) return 0
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

/**
 * 采样 3 秒：统计瞬时帧率分布 + 拖动事件数。
 * 拖动事件来自容器上的 pointermove/touchmove（WebView 里 pointer 事件可用；touch 兜底）。
 */
function sampleDrag(container: HTMLElement, durationMs = 3000): Promise<FpsSample> {
  return new Promise((resolve) => {
    const fpsList: number[] = []
    let dragEvents = 0
    let last = performance.now()
    const started = last

    const onMove = () => {
      dragEvents += 1
    }
    container.addEventListener('pointermove', onMove, { passive: true })
    container.addEventListener('touchmove', onMove, { passive: true })

    const cleanup = () => {
      container.removeEventListener('pointermove', onMove)
      container.removeEventListener('touchmove', onMove)
    }

    const tick = (now: number) => {
      const delta = now - last
      last = now
      if (delta > 0) fpsList.push(1000 / delta)
      if (now - started < durationMs) {
        requestAnimationFrame(tick)
        return
      }
      cleanup()
      const sorted = fpsList.slice().sort((a, b) => a - b)
      const p5 = sorted.length ? sorted[Math.floor(sorted.length * 0.05)] : 0
      resolve({
        median: Math.round(medianOf(sorted)),
        p5: Math.round(p5),
        worst: Math.round(sorted[0] || 0),
        frames: sorted.length,
        dragEvents,
        valid: dragEvents >= THRESHOLD.minDragEvents && sorted.length > 0,
      })
    }
    requestAnimationFrame(tick)
  })
}

/**
 * P0.5 Spike 面板：加载高德 JS API、测量「首开总量」与「拖动帧率」。
 * 口径（评审后修正）：
 *  · 首开 = 脚本加载 + 图面初始化（只测 ready 会漏掉 1–3s 的脚本下载）；
 *  · 帧率 = 拖动期间瞬时帧率的中位数（不是平均帧率，也不是帧间隔倒数）；
 *  · 不拖动 / complete 未触发的样本会显式标记为无效，不参与 Go/No-Go。
 */
export default function MapSpike() {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<AmapMapLike | null>(null)
  const fallbackTimerRef = useRef<number | null>(null)
  const mountedRef = useRef(true)
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle')
  const [reason, setReason] = useState('')
  const [sampling, setSampling] = useState(false)
  const [perf, setPerf] = useState<PerfResult>({ loadMs: null, readyMs: null, readyByFallback: false, fps: null })
  const [copied, setCopied] = useState(false)
  const keyReady = useMemo(() => isAmapConfigured(), [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (fallbackTimerRef.current !== null) window.clearTimeout(fallbackTimerRef.current)
      try {
        mapRef.current?.destroy()
      } catch {
        // 忽略
      }
      mapRef.current = null
    }
  }, [])

  const createMap = useCallback(async () => {
    const container = containerRef.current
    if (!container) return
    if (fallbackTimerRef.current !== null) window.clearTimeout(fallbackTimerRef.current)
    setStatus('loading')
    setReason('')
    setPerf({ loadMs: null, readyMs: null, readyByFallback: false, fps: null })

    const loadStarted = performance.now()
    const loaded = await loadAmap()
    if (!mountedRef.current) return
    const loadMs = Math.round(performance.now() - loadStarted)
    if (!loaded.amap) {
      setStatus('failed')
      setReason(loaded.reason || '加载失败')
      setPerf((p) => ({ ...p, loadMs }))
      return
    }

    try {
      mapRef.current?.destroy()
    } catch {
      // 忽略
    }
    mapRef.current = null

    const amap: AmapNamespace = loaded.amap
    const createStarted = performance.now()
    try {
      const map = new amap.Map(container, {
        zoom: 12,
        center: [116.397477, 39.908692],
        viewMode: '2D',
        resizeEnable: true,
      })
      mapRef.current = map
      let settled = false
      const markReady = (byFallback: boolean) => {
        if (settled || !mountedRef.current) return
        settled = true
        if (fallbackTimerRef.current !== null) window.clearTimeout(fallbackTimerRef.current)
        fallbackTimerRef.current = null
        setPerf((p) => ({
          ...p,
          loadMs,
          readyMs: Math.round(performance.now() - createStarted),
          readyByFallback: byFallback,
        }))
        setStatus('ready')
      }
      map.on('complete', () => markReady(false))
      fallbackTimerRef.current = window.setTimeout(() => markReady(true), 6000)
    } catch (error) {
      if (!mountedRef.current) return
      setStatus('failed')
      setReason(error instanceof Error ? error.message : '地图初始化失败')
      setPerf((p) => ({ ...p, loadMs }))
    }
  }, [])

  const startSampling = useCallback(async () => {
    const container = containerRef.current
    if (!mapRef.current || !container) return
    setSampling(true)
    const fps = await sampleDrag(container, 3000)
    if (!mountedRef.current) return
    setPerf((p) => ({ ...p, fps }))
    setSampling(false)
  }, [])

  const summary = useMemo(() => {
    const loadMs = perf.loadMs
    const readyMs = perf.readyMs
    const total = loadMs !== null && readyMs !== null ? loadMs + readyMs : null
    const fps = perf.fps
    const passFirstOpen = total !== null && !perf.readyByFallback && total <= THRESHOLD.firstOpenMs
    const passFps = fps !== null && fps.valid && fps.median >= THRESHOLD.dragFpsP50
    const canJudge = total !== null && !perf.readyByFallback && fps !== null && fps.valid
    return [
      'P0.5 Spike 结果',
      '- key 已配置: ' + (keyReady ? 'yes' : 'no')
      ,'- 脚本加载: ' + (loadMs === null ? '-' : loadMs + ' ms'),
      '- 图面初始化: ' + (readyMs === null ? '-' : readyMs + ' ms') + (perf.readyByFallback ? '（complete 未触发，6s 兜底，样本无效）' : ''),
      '- 首开总量: ' + (total === null ? '-' : total + ' ms') + '（门槛 ≤' + THRESHOLD.firstOpenMs + 'ms: ' + (total === null || perf.readyByFallback ? 'INVALID' : passFirstOpen ? 'PASS' : 'FAIL') + '）',
      '- 拖动帧率中位: ' + (fps === null ? '-' : fps.median + ' fps') + '（门槛 ≥' + THRESHOLD.dragFpsP50 + 'fps: ' + (fps === null ? '-' : !fps.valid ? 'INVALID（拖动事件 ' + fps.dragEvents + ' < ' + THRESHOLD.minDragEvents + '）' : passFps ? 'PASS' : 'FAIL') + '）',
      '- 慢帧（p5/最差）: ' + (fps === null ? '-' : fps.p5 + ' / ' + fps.worst + ' fps，样本 ' + fps.frames + ' 帧，拖动事件 ' + fps.dragEvents),
      '- 环境: ' + (typeof navigator === 'undefined' ? '-' : navigator.userAgent),
      '- 结论: ' + (!canJudge ? '样本不完整/无效，请刷新页面后重测（冷启动样本需刷新，热缓存不算）' : passFirstOpen && passFps ? '可以走 JS API（继续 P1）' : '建议转原生 SDK（P4）'),
    ].join('\n')
  }, [keyReady, perf])

  const copySummary = useCallback(async () => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(summary)
      } else {
        // 手机浏览器访问内网 http://IP 时不是安全上下文，clipboard 不可用：用 textarea 兜底
        const area = document.createElement('textarea')
        area.value = summary
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        document.execCommand('copy')
        document.body.removeChild(area)
      }
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }, [summary])

  return (
    <main className="m2-screen mx-auto min-h-dvh max-w-2xl px-4 py-6">
      <h1 className="text-[18px] font-bold text-[var(--m-text)]">高德地图接入 Spike（P0.5）</h1>
      <p className="mt-2 text-[13px] leading-[20px] text-[var(--m-muted)]">
        口径：首开总量 = 脚本加载 + 图面初始化；帧率 = 拖动期间瞬时帧率中位数（不拖动样本无效）。
        操作手册见 docs/design/高德地图-P0.5-Spike-操作手册.md（第 4 节为真机/壳内验证）。
      </p>

      {!keyReady && (
        <p className="mt-4 rounded-[14px] bg-[var(--m-tone-clay-bg)] px-4 py-3 text-[13px] leading-[20px] text-[var(--m-danger)]">
          未检测到 NEXT_PUBLIC_AMAP_JS_KEY。请先在 .env.local 配置 key + 安全密钥后重启 dev（见操作手册第 2 节），
          否则本页只能验证降级路径。
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={createMap}
          disabled={status === 'loading'}
          className="m-btn-primary h-11 rounded-full px-5 text-[15px] font-semibold disabled:opacity-50"
        >
          {status === 'loading' ? '加载中…' : status === 'ready' ? '重新创建地图（热缓存，不算冷启动）' : '加载并创建地图'}
        </button>
        <button
          type="button"
          onClick={startSampling}
          disabled={status !== 'ready' || sampling}
          className="m-btn-secondary h-11 rounded-full px-5 text-[15px] font-semibold disabled:opacity-50"
        >
          {sampling ? '采样中（请持续拖动地图）…' : '采样 3 秒帧率'}
        </button>
      </div>

      <div className="mt-3 text-[13px] leading-[20px] text-[var(--m-muted)]">
        状态：{status}
        {reason ? '（' + reason + '）' : ''}
      </div>

      <div
        ref={containerRef}
        role="img"
        aria-label="高德地图测试容器（可拖动）"
        style={{ touchAction: 'none' }}
        className="mt-3 h-[320px] w-full overflow-hidden rounded-[16px] border border-[var(--m-line)] bg-[var(--m-surface-solid)]"
      />

      <pre className="mt-4 overflow-x-auto rounded-[14px] bg-[var(--m-surface-solid)] p-3 text-[13px] leading-[20px] text-[var(--m-text)]">
        {summary}
      </pre>
      <button
        type="button"
        onClick={copySummary}
        className="m-btn-secondary mt-2 h-10 rounded-full px-4 text-[13px] font-semibold"
      >
        {copied ? '已复制' : '复制结论'}
      </button>
    </main>
  )
}
