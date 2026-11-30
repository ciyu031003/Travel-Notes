'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { BottomSheet } from '@/components/mobile/BottomSheet'
import { Button } from '@/components/mobile/Button'
import { Icon } from '@/components/mobile/Icon'
import { hapticLight } from '@/lib/mobile/haptics'
import { MOBILE_OVERLAY_TRANSITION } from '@/lib/mobile/motion'
import { evaluateDateRange, parseLocalDate } from '@/lib/modules/travel/draft'
import { cn } from '@/lib/utils'

/**
 * 日期区间选择器（2026-10-13 重做视觉与交互；2026-11-30 加年/月快选）
 *
 * 为什么不用两个原生 `<input type="date">`：安卓 WebView 里原生日期控件样式不可控、
 * 点击区域小、体验割裂；两个独立控件也无法表达「这是一个区间」。
 *
 * 2026-10-13 重做的三点（真机反馈「这个圆形弹窗做得挺丑的」）：
 *  ① 换用品牌化 BottomSheet：弹簧入场、可下拉关闭、接管系统返回，
 *     不再是裸 fixed 层「凭空出现」；
 *  ② 日期格：原先每格是**孤立圆圈**，区间表达很弱；改为「连续色带 + 两端圆角」，
 *     一眼能看出从哪天到哪天；
 *  ③ 顶部加常用区间快捷项（今天 / 明天 / 本周末 / 三天 / 一周），
 *     绝大多数行程一次点击就选好，不用翻月份。
 *
 * 2026-11-30 加的第 ④ 点（真机反馈「纪念日只能一个月一个月滑，太慢」）：
 *  ④ 头部「YYYY 年 M 月」拆成**两个可点按钮**：点年份 → 12 年一页的年份面板
 *     （1900–2100，可左右翻页 12 年），点月份 → 月份面板。
 *     面板只是「跳到某个月」的快捷入口，选完立刻回到月视图；
 *     **区间两段式选择逻辑一行没动**（先点开始再点结束、pending 提示、预设、今天/清除、
 *     单日 DateField 模式、日格的 aria 与键盘可达都保持原样）。
 *     为什么不改成「年→月→日」三级下钻：那会把「选一个月」从 1 步变成 3 步，
 *     而绝大多数场景（纪念日、行程）本就落在「今年/去年」的某个月里。
 *
 * 交互：点一天 = 设开始；再点 = 设结束（点在开始之前则重设开始，符合"区间两端"直觉）。
 */

const WEEK_LABELS = ["一", "二", "三", "四", "五", "六", "日"]

/** 年/月快选的范围与分页：一页 12 年（3 列 × 4 行），页首对齐 1900 + 12k */
const YEAR_MIN = 1900
const YEAR_MAX = 2100
const YEARS_PER_PAGE = 12
/** 最后一页的页首（2092 → 2092–2100 共 9 年，末页留空位保持网格整齐） */
const LAST_YEAR_PAGE = YEAR_MIN + Math.floor((YEAR_MAX - YEAR_MIN) / YEARS_PER_PAGE) * YEARS_PER_PAGE

const MONTH_LABELS = Array.from({ length: 12 }, (_, i) => `${i + 1} 月`)

/** 把任意年份换算成它所在分页的页首（1900/1912/…/2092），并夹在 1900–2100 内 */
function yearPageOf(year: number): number {
  const clamped = Math.min(YEAR_MAX, Math.max(YEAR_MIN, year))
  return YEAR_MIN + Math.floor((clamped - YEAR_MIN) / YEARS_PER_PAGE) * YEARS_PER_PAGE
}

function toKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

function addDays(base: Date, days: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + days)
}

function startOfMonthGrid(year: number, month: number): Date {
  const first = new Date(year, month, 1)
  // 周一为一周之首：周日(0) → 6
  const offset = (first.getDay() + 6) % 7
  return new Date(year, month, 1 - offset)
}

export default function DateRangePicker({
  open,
  startDate,
  endDate,
  onChange,
  onClose,
  single = false,
}: {
  /** 由父级控制显隐：保持挂载才能播完 BottomSheet 的弹簧退场动画 */
  open: boolean
  startDate: string
  endDate: string
  onChange: (next: { startDate: string; endDate: string }) => void
  onClose: () => void
  /**
   * 单日模式（2026-10-14）：花销「日期」这类只需一天的场景。
   * 点一天即选中并回填（start = end），不显示区间色带与区间快捷项 ——
   * 也因此不再使用原生 <input type="date">（Android 上同样是系统弹窗，与设计割裂）。
   */
  single?: boolean
}) {
  const initial = parseLocalDate(startDate) ?? new Date()
  const [viewYear, setViewYear] = useState(initial.getFullYear())
  const [viewMonth, setViewMonth] = useState(initial.getMonth())
  // 第一段已选、等待第二段
  const [pendingStart, setPendingStart] = useState<string | null>(null)
  /** 年/月快选面板：null = 月视图 */
  const [panel, setPanel] = useState<'year' | 'month' | null>(null)
  /** 年份面板当前这一页的页首（1900 + 12k） */
  const [yearPage, setYearPage] = useState(() => yearPageOf(initial.getFullYear()))
  const reduceMotion = useReducedMotion()
  const idBase = useId()
  const yearPanelId = `${idBase}-year-panel`
  const monthPanelId = `${idBase}-month-panel`

  const panelBoxRef = useRef<HTMLDivElement | null>(null)
  const yearTriggerRef = useRef<HTMLButtonElement | null>(null)
  const monthTriggerRef = useRef<HTMLButtonElement | null>(null)
  /** 面板里「当前视图年/月」那颗按钮，打开时把焦点送上去（键盘用户不用连按 Tab） */
  const activeYearRef = useRef<HTMLButtonElement | null>(null)
  const activeMonthRef = useRef<HTMLButtonElement | null>(null)
  /** 刚打开的是哪个面板：关闭后焦点要回到对应的触发器 */
  const lastOpenedRef = useRef<'year' | 'month'>('year')
  /** 给 BottomSheet 的 onClose 用：面板开着时，Esc/点遮罩/下拉只关面板 */
  const panelOpenRef = useRef(false)

  useEffect(() => {
    panelOpenRef.current = panel !== null
  }, [panel])

  const today = useMemo(() => {
    const t = new Date()
    return toKey(new Date(t.getFullYear(), t.getMonth(), t.getDate()))
  }, [])
  const todayYear = Number(today.slice(0, 4))
  const todayMonth = Number(today.slice(5, 7)) - 1

  /** 常用入口：区间模式给区间；单日模式只给单日（花销基本就是今天/昨天） */
  const presets = useMemo(() => {
    const base = new Date()
    if (single) {
      return [
        { label: "今天", start: toKey(base), end: toKey(base) },
        { label: "昨天", start: toKey(addDays(base, -1)), end: toKey(addDays(base, -1)) },
        { label: "前天", start: toKey(addDays(base, -2)), end: toKey(addDays(base, -2)) },
      ]
    }
    // 本周六：getDay() 0=周日；距离下一个周六的天数
    const dow = base.getDay()
    const toSat = (6 - dow + 7) % 7
    const sat = addDays(base, toSat)
    return [
      { label: "今天", start: toKey(base), end: toKey(base) },
      { label: "明天", start: toKey(addDays(base, 1)), end: toKey(addDays(base, 1)) },
      { label: "本周末", start: toKey(sat), end: toKey(addDays(sat, 1)) },
      { label: "三天", start: toKey(base), end: toKey(addDays(base, 2)) },
      { label: "一周", start: toKey(base), end: toKey(addDays(base, 6)) },
    ]
  }, [single])

  const cells = useMemo(() => {
    const first = startOfMonthGrid(viewYear, viewMonth)
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i)
      return { key: toKey(d), day: d.getDate(), inMonth: d.getMonth() === viewMonth }
    })
  }, [viewYear, viewMonth])

  const rangeStart = pendingStart ?? startDate
  const rangeEnd = pendingStart ? "" : endDate
  const info = evaluateDateRange(rangeStart, rangeEnd)

  const isInRange = (key: string) => {
    if (!rangeStart || !rangeEnd) return false
    return key > rangeStart && key < rangeEnd
  }

  const shiftMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1)
    setViewYear(d.getFullYear())
    setViewMonth(d.getMonth())
  }

  /**
   * 关闭快选面板。
   * restoreFocus：只有「在面板里选完」「Esc」这类关闭需要把焦点送回触发器；
   * 点面板外部关闭时**不能**抢焦点（会把焦点从用户刚点的控件上拽走）。
   */
  const closePanel = useCallback((restoreFocus = false) => {
    setPanel(null)
    if (!restoreFocus) return
    const trigger = lastOpenedRef.current === 'year' ? yearTriggerRef.current : monthTriggerRef.current
    window.requestAnimationFrame(() => {
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    })
  }, [])

  // 抽屉整层关闭后，下次打开回到月视图
  useEffect(() => {
    if (!open) setPanel(null)
  }, [open])

  // 面板打开后把焦点送到当前年/月，键盘用户可以直接回车确认或方向 Tab 相邻年份
  useEffect(() => {
    if (!panel) return
    const frame = window.requestAnimationFrame(() => {
      const target = panel === 'year' ? activeYearRef.current : activeMonthRef.current
      target?.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [panel])

  /** 点面板外部关闭（遮罩留给 BottomSheet 自己的关闭回调，避免一次点击把抽屉也关掉） */
  useEffect(() => {
    if (!panel) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (panelBoxRef.current?.contains(target)) return
      if (yearTriggerRef.current?.contains(target) || monthTriggerRef.current?.contains(target)) return
      if (target.closest('.m-sheet-backdrop')) return
      closePanel()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [panel, closePanel])

  /** 键盘 Tab 走出面板（含面板外层其它控件）时收起面板，不让它盖着日历却不可见地悬着 */
  useEffect(() => {
    if (!panel) return
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (panelBoxRef.current?.contains(target)) return
      if (target === yearTriggerRef.current || target === monthTriggerRef.current) return
      if (target.closest('.m-sheet-backdrop')) return
      closePanel()
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [panel, closePanel])

  const toggleYearPanel = () => {
    void hapticLight()
    lastOpenedRef.current = 'year'
    if (panel === 'year') {
      closePanel(true)
      return
    }
    // 每次打开都先对齐到「当前视图年」所在的 12 年页
    setYearPage(yearPageOf(viewYear))
    setPanel('year')
  }

  const toggleMonthPanel = () => {
    void hapticLight()
    lastOpenedRef.current = 'month'
    if (panel === 'month') {
      closePanel(true)
      return
    }
    setPanel('month')
  }

  /** 翻 12 年一页，夹在 1900–2100 */
  const shiftYearPage = (direction: 1 | -1) => {
    void hapticLight()
    setYearPage((current) => {
      const next = current + direction * YEARS_PER_PAGE
      if (next < YEAR_MIN) return YEAR_MIN
      return next > LAST_YEAR_PAGE ? LAST_YEAR_PAGE : next
    })
  }

  const chooseYear = (year: number) => {
    void hapticLight()
    setViewYear(year)
    closePanel(true)
  }

  const chooseMonth = (month: number) => {
    void hapticLight()
    setViewMonth(month)
    closePanel(true)
  }

  /**
   * Esc / 点遮罩 / 下拉关闭：面板开着时只收面板（再按一次才关抽屉）。
   * useModalLayer 的 Esc 监听挂在 window 捕获阶段、先于组件内的处理，
   * 所以只能在这里做「先关面板」的分流，不能靠 stopPropagation。
   */
  const handleSheetClose = () => {
    if (panelOpenRef.current) {
      closePanel(true)
      return
    }
    onClose()
  }

  const pick = (key: string) => {
    void hapticLight()
    // 单日模式：点一天即完成，直接回填（start = end），不做两段式
    if (single) {
      onChange({ startDate: key, endDate: key })
      return
    }
    // 还没有开始 → 这次点击就是开始
    if (!pendingStart && !startDate) {
      setPendingStart(key)
      return
    }
    // 已在选第二段
    if (pendingStart) {
      if (key < pendingStart) {
        setPendingStart(key)
        return
      }
      onChange({ startDate: pendingStart, endDate: key })
      setPendingStart(null)
      return
    }
    // 已有完整区间：重新开始选
    setPendingStart(key)
  }

  const applyPreset = (start: string, end: string) => {
    void hapticLight()
    onChange({ startDate: start, endDate: end })
    setPendingStart(null)
    setPanel(null)
    const d = parseLocalDate(start)
    if (d) {
      setViewYear(d.getFullYear())
      setViewMonth(d.getMonth())
    }
  }

  const clear = () => {
    setPendingStart(null)
    setPanel(null)
    onChange({ startDate: "", endDate: "" })
  }

  const confirm = () => {
    if (pendingStart) {
      // 只选了一天：当作单日旅行
      onChange({ startDate: pendingStart, endDate: pendingStart })
      setPendingStart(null)
      return
    }
    onClose()
  }

  return (
    <BottomSheet open={open} onClose={handleSheetClose} title="选择日期">
      <div className="space-y-3.5">
        {/* 实时状态：天数 / 下一步提示 */}
        <div className="flex items-center gap-2 text-[13px]">
          <Icon icon={CalendarDays} size="sm" tone="accent" />
          {single ? (
            <span className={rangeStart ? "font-medium text-[var(--m-accent-strong)]" : "text-[var(--m-muted)]"}>
              {rangeStart || "点一天作为日期"}
            </span>
          ) : info.error ? (
            <span className="text-[var(--m-danger)]">{info.error}</span>
          ) : rangeStart && rangeEnd ? (
            <span className="font-medium text-[var(--m-accent-strong)]">
              共 {info.days} 天 {info.nights} 晚
            </span>
          ) : pendingStart ? (
            <span className="text-[var(--m-muted)]">再点一天作为结束日</span>
          ) : (
            <span className="text-[var(--m-muted)]">点一天作为开始日</span>
          )}
        </div>

        {/* 常用区间 */}
        <div className="flex flex-wrap gap-2">
          {presets.map((p) => {
            const active = startDate === p.start && endDate === p.end
            return (
              <button
                key={p.label}
                type="button"
                onClick={() => applyPreset(p.start, p.end)}
                aria-pressed={active}
                className={cn(
                  "m-press min-h-[36px] rounded-full px-3.5 text-[13px] font-medium transition-colors",
                  active
                    ? "bg-[var(--m-cta-bg)] text-[var(--m-on-accent)]"
                    : "bg-[var(--m-surface-2)] text-[var(--m-muted)]",
                )}
              >
                {p.label}
              </button>
            )
          })}
        </div>

        {/*
          月份切换 + 年/月快选入口（2026-11-30）
          原先这里是一整串「2026 年 11 月」文本，用户只能一个月一个月滑；
          现在拆成两颗按钮：年份 → 12 年页面板，月份 → 12 月面板。
        */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            aria-label="上个月"
            className="m-pressable flex h-10 w-10 items-center justify-center rounded-full text-[var(--m-text)]"
          >
            <Icon icon={ChevronLeft} size="sm" />
          </button>
          <div className="flex items-center gap-1">
            <button
              type="button"
              ref={yearTriggerRef}
              onClick={toggleYearPanel}
              aria-label={`选择年份，当前 ${viewYear} 年`}
              aria-expanded={panel === 'year'}
              aria-controls={panel === 'year' ? yearPanelId : undefined}
              aria-haspopup="dialog"
              className={cn(
                "m-pressable flex min-h-[36px] items-center justify-center rounded-full px-2.5 text-[15px] font-semibold tabular-nums transition-colors",
                panel === 'year'
                  ? "bg-[var(--m-accent-soft)] text-[var(--m-accent-strong)]"
                  : "bg-[var(--m-surface-2)] text-[var(--m-text)]",
              )}
            >
              {viewYear} 年
            </button>
            <button
              type="button"
              ref={monthTriggerRef}
              onClick={toggleMonthPanel}
              aria-label={`选择月份，当前 ${viewMonth + 1} 月`}
              aria-expanded={panel === 'month'}
              aria-controls={panel === 'month' ? monthPanelId : undefined}
              aria-haspopup="dialog"
              className={cn(
                "m-pressable flex min-h-[36px] items-center justify-center rounded-full px-2.5 text-[15px] font-semibold tabular-nums transition-colors",
                panel === 'month'
                  ? "bg-[var(--m-accent-soft)] text-[var(--m-accent-strong)]"
                  : "bg-[var(--m-surface-2)] text-[var(--m-text)]",
              )}
            >
              {viewMonth + 1} 月
            </button>
          </div>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            aria-label="下个月"
            className="m-pressable flex h-10 w-10 items-center justify-center rounded-full text-[var(--m-text)]"
          >
            <Icon icon={ChevronRight} size="sm" />
          </button>
        </div>

        {/* 日历区：面板叠加在它上面（尺寸不变，抽屉高度不跳） */}
        <div className="relative">
          {/* 面板打开时日历不可点、不可 Tab、读屏隐藏，避免「看得见摸不着」 */}
          <div
            aria-hidden={panel ? true : undefined}
            inert={panel ? true : undefined}
            className={cn('transition-opacity', panel ? 'pointer-events-none opacity-0' : 'opacity-100')}
          >
            {/* 星期表头 */}
            <div className="grid grid-cols-7">
              {WEEK_LABELS.map((w) => (
                <span key={w} className="py-1 text-center text-[11px] text-[var(--m-faint)]">{w}</span>
              ))}
            </div>

            {
              /*
                日期网格：每格是**整列宽**的按钮（承载连续色带），内层 span 才是圆。
                这样区间会连成一条带，而不是一串孤立圆圈 —— 视觉上一眼看出起止。
              */
            }
            <div className="grid grid-cols-7 gap-y-0.5">
              {cells.map((c) => {
                const isStart = c.key === rangeStart
                const isEnd = c.key === rangeEnd
                const inRange = isInRange(c.key)
                const isToday = c.key === today
                // 注意：不要命名为 single —— 会遮蔽外层的 single prop（单日模式）。
                const isSingleDay = isStart && isEnd
                const showBand = isSingleDay || isStart || isEnd || inRange
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => pick(c.key)}
                    aria-pressed={isStart || isEnd}
                    aria-label={c.key}
                    className={cn(
                      "relative flex h-11 items-center justify-center",
                      // 连续色带：起点右侧圆角收边、终点左侧收边、中间不留缝
                      showBand && !isSingleDay && inRange && "bg-[var(--m-accent-soft)]",
                      showBand && !isSingleDay && isStart && "rounded-l-full bg-[var(--m-accent-soft)]",
                      showBand && !isSingleDay && isEnd && "rounded-r-full bg-[var(--m-accent-soft)]",
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-10 w-10 items-center justify-center rounded-full text-[14px] tabular-nums transition-colors",
                        isStart || isEnd
                          ? "bg-[var(--m-accent)] font-semibold text-[var(--m-on-accent)]"
                          : inRange
                            ? "text-[var(--m-accent-strong)]"
                            : c.inMonth
                              ? "text-[var(--m-text)]"
                              : "text-[var(--m-faint)]",
                      )}
                    >
                      {c.day}
                    </span>
                    {isToday && !(isStart || isEnd) && (
                      <span className="absolute bottom-1 h-1 w-1 rounded-full bg-[var(--m-accent)]" aria-hidden="true" />
                    )}
                  </button>
                )
              })}
            </div>
          </div>

          {/*
            年 / 月快选面板：绝对定位盖在日历区上，尺寸与日历一致（抽屉高度不跳）。
            动效取 lib/mobile/motion 的浮层 token；系统减动效时直接切、不留缩放。
          */}
          <AnimatePresence initial={false}>
            {panel === 'year' && (
              <motion.div
                key="year"
                id={yearPanelId}
                ref={panelBoxRef}
                role="dialog"
                aria-label="选择年份"
                className="absolute inset-0 z-20"
                initial={reduceMotion ? false : { opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={reduceMotion ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.98 }}
                transition={reduceMotion ? { duration: 0 } : MOBILE_OVERLAY_TRANSITION}
              >
                <div className="m-card flex h-full flex-col justify-center gap-0.5 p-2.5">
                  {/* 12 年一页的翻页 */}
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => shiftYearPage(-1)}
                      disabled={yearPage <= YEAR_MIN}
                      aria-label="向前翻 12 年"
                      className="m-pressable flex h-9 w-9 items-center justify-center rounded-full text-[var(--m-text)] disabled:opacity-30"
                    >
                      <Icon icon={ChevronLeft} size="sm" />
                    </button>
                    <span className="text-[13px] font-medium tabular-nums text-[var(--m-muted)]" aria-live="polite">
                      {yearPage} – {Math.min(yearPage + YEARS_PER_PAGE - 1, YEAR_MAX)}
                    </span>
                    <button
                      type="button"
                      onClick={() => shiftYearPage(1)}
                      disabled={yearPage >= LAST_YEAR_PAGE}
                      aria-label="向后翻 12 年"
                      className="m-pressable flex h-9 w-9 items-center justify-center rounded-full text-[var(--m-text)] disabled:opacity-30"
                    >
                      <Icon icon={ChevronRight} size="sm" />
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {/* 末页不足 12 年（2092–2100 只有 9 个）时按实际数量渲染，不留空占位 */}
                    {Array.from({ length: YEARS_PER_PAGE }, (_, i) => yearPage + i)
                      .filter((year) => year <= YEAR_MAX)
                      .map((year) => (
                        <button
                          key={year}
                          type="button"
                          ref={year === viewYear ? activeYearRef : undefined}
                          onClick={() => chooseYear(year)}
                          aria-label={`${year} 年`}
                          aria-current={year === viewYear ? 'true' : undefined}
                          className={cn(
                            "m-pressable relative flex h-12 items-center justify-center rounded-full text-[15px] tabular-nums transition-colors",
                            year === viewYear
                              ? "bg-[var(--m-accent)] font-semibold text-[var(--m-on-accent)]"
                              : "text-[var(--m-text)]",
                          )}
                        >
                          {year}
                          {year === todayYear && year !== viewYear && (
                            <span className="absolute bottom-1.5 h-1 w-1 rounded-full bg-[var(--m-accent)]" aria-hidden="true" />
                          )}
                        </button>
                      ))}
                  </div>
                </div>
              </motion.div>
            )}

            {panel === 'month' && (
              <motion.div
                key="month"
                id={monthPanelId}
                ref={panelBoxRef}
                role="dialog"
                aria-label="选择月份"
                className="absolute inset-0 z-20"
                initial={reduceMotion ? false : { opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={reduceMotion ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.98 }}
                transition={reduceMotion ? { duration: 0 } : MOBILE_OVERLAY_TRANSITION}
              >
                <div className="m-card flex h-full flex-col justify-center gap-0.5 p-2.5">
                  <p className="text-center text-[13px] font-medium tabular-nums text-[var(--m-muted)]" aria-live="polite">
                    {viewYear} 年
                  </p>
                  <div className="grid grid-cols-3 gap-1">
                    {MONTH_LABELS.map((label, month) => (
                      <button
                        key={label}
                        type="button"
                        ref={month === viewMonth ? activeMonthRef : undefined}
                        onClick={() => chooseMonth(month)}
                        aria-label={`${month + 1} 月`}
                        aria-current={month === viewMonth ? 'true' : undefined}
                        className={cn(
                          "m-pressable relative flex h-12 items-center justify-center rounded-full text-[15px] tabular-nums transition-colors",
                          month === viewMonth
                            ? "bg-[var(--m-accent)] font-semibold text-[var(--m-on-accent)]"
                            : "text-[var(--m-text)]",
                        )}
                      >
                        {label}
                        {month === todayMonth && month !== viewMonth && (
                          <span className="absolute bottom-1.5 h-1 w-1 rounded-full bg-[var(--m-accent)]" aria-hidden="true" />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 底部操作 */}
        <div className="flex gap-3 pt-1">
          <Button variant="secondary" onClick={clear}>清除</Button>
          <Button
            block
            size="lg"
            className="flex-1"
            disabled={!rangeStart && !pendingStart}
            onClick={confirm}
          >
            {pendingStart ? "确定（单日）" : "确定"}
          </Button>
        </div>
      </div>
    </BottomSheet>
  )
}
/**
 * 单日日期字段（2026-10-14）
 *
 * 用于花销「日期」这类只需要一天的场景：外观与 Field 一致，点击拉起品牌化日历
 * （单日模式），**不再使用原生 <input type="date">** —— Android 上原生会弹出
 * 系统日期对话框，与全站设计语言割裂。
 */
export function DateField({
  label,
  value,
  onChange,
  className,
  placeholder = "选择日期",
}: {
  label?: string
  value: string
  onChange: (next: string) => void
  className?: string
  placeholder?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <div className={className}>
        {label && <p className="m-field-label">{label}</p>}
        <button
          type="button"
          onClick={() => { void hapticLight(); setOpen(true) }}
          className="m-field-control m-pressable mt-2 flex min-h-[46px] w-full items-center gap-2 px-4 text-left"
        >
          <Icon icon={CalendarDays} size="sm" tone="muted" />
          <span className={cn("m-body min-w-0 flex-1 truncate", value ? "text-[var(--m-text)]" : "text-[var(--m-faint)]")}>
            {value || placeholder}
          </span>
        </button>
      </div>
      <DateRangePicker
        open={open}
        single
        startDate={value}
        endDate={value}
        onChange={({ startDate }) => onChange(startDate)}
        onClose={() => setOpen(false)}
      />
    </>
  )
}