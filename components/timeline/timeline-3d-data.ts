/**
 * 移动端时间线 3D 悬浮卡片（M2）· 行模型与文案
 * ===========================================================================
 * 数据源：GET /api/timeline → { years: [{ year, entries }] }（不改 API）。
 * 这里只做「年份 → 行」的扁平化：年份分隔行 + 条目行，供 scroll-snap 轨道顺序渲染。
 *
 * 与 Web 端「旅行的丝线」（components/web/timeline/WebTimeline.tsx）共用同一份
 * 视觉语言（串联线 / 序号 / 日期 / 封面），但排布换成了移动端纵向轨道：
 *   · 序号沿用 Web 的全局流水号 #01…#33（影集页码感）；
 *   · 日期沿用 Web 的「06.04 – 06.10」紧凑写法（年份在分隔行里，卡上不重复）；
 *   · 封面缺失时不给灰块，改走 4 档暖色海报（art 变体），由 CSS 用 token 上色。
 */

export interface Timeline3DEntry {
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

export interface Timeline3DYear {
  year: number
  entries: Timeline3DEntry[]
}

export type Timeline3DRow =
  | { kind: 'year'; key: string; year: number; count: number }
  | {
      kind: 'entry'
      key: string
      entry: Timeline3DEntry
      year: number
      /** 全局流水号（从 1 开始），卡面显示为 #01 */
      serial: number
      /** 无封面海报的 4 档配色变体（0..3） */
      art: number
    }

/** 无封面海报的配色档数：与 app/timeline-3d.css 的 [data-art] 一一对应 */
export const TIMELINE_ART_VARIANTS = 4

function pad2(n: number): string {
  return n < 10 ? '0' + n : String(n)
}

/** 06.04（跨年时补年份：2023.06.04）—— 与 Web 端卡片同一口径 */
function compactDate(iso: string, withYear: boolean): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const body = pad2(d.getMonth() + 1) + '.' + pad2(d.getDate())
  return withYear ? d.getFullYear() + '.' + body : body
}

/**
 * 卡片日期：单日 → 06.04；跨日 → 06.04 – 06.10；跨年 → 2023.06.04 – 2023.06.10。
 * 跨年的判断用起始日期的年份和结束日期年份比较，不依赖“今年”。
 */
export function timelineDateLabel(entry: Timeline3DEntry): string {
  const start = new Date(entry.date)
  if (Number.isNaN(start.getTime())) return '—'
  const end = entry.endDate ? new Date(entry.endDate) : null
  if (!end || Number.isNaN(end.getTime())) return compactDate(entry.date, false)
  const crossYear = start.getFullYear() !== end.getFullYear()
  const a = compactDate(entry.date, crossYear)
  const b = compactDate(entry.endDate as string, crossYear)
  if (a === b) return a
  return a + ' – ' + b
}

/** 海报主体日期：只取起始日（06.04）—— 跨年区间写在正文里，海报要短 */
export function timelinePosterDate(entry: Timeline3DEntry): string {
  return compactDate(entry.date, false)
}

/** 卡面「共几天」：接口给 1 表示当日往返，不展示 */
export function timelineDayLabel(entry: Timeline3DEntry): string | null {
  const days = entry.dayCount
  if (!days || days <= 1) return null
  return days + ' 天'
}

/** 照片数：0 / 缺省不展示 */
export function timelinePhotoLabel(entry: Timeline3DEntry): string | null {
  const count = entry.photoCount
  if (!count || count <= 0) return null
  return count + ' 张'
}

/** 封面：Travel.cover → 相册封面（与 Web 端同一优先级） */
export function timelineCoverOf(entry: Timeline3DEntry): string | null {
  return entry.cover || entry.albumCover || null
}

/**
 * 年份倒序、年内按日期正序（接口已排好，这里不再重排，只扁平化）。
 * 每个年份前插一行「年份分隔行」，同时给出该年的条目数。
 */
export function buildTimeline3DRows(years: Timeline3DYear[]): Timeline3DRow[] {
  const rows: Timeline3DRow[] = []
  let serial = 0
  for (const group of years) {
    if (!group.entries.length) continue
    rows.push({ kind: 'year', key: 'y-' + group.year, year: group.year, count: group.entries.length })
    for (const entry of group.entries) {
      serial += 1
      rows.push({
        kind: 'entry',
        key: 'e-' + entry.type + '-' + entry.id + '-' + entry.date,
        entry,
        year: group.year,
        serial,
        art: serial % TIMELINE_ART_VARIANTS,
      })
    }
  }
  return rows
}

/** 统计条：N 段旅程 · M 段回忆 · K 年（与 Web 端 legend 同源口径） */
export function timelineStats(years: Timeline3DYear[]): { travels: number; memories: number; years: number } {
  let travels = 0
  let memories = 0
  for (const group of years) {
    for (const entry of group.entries) {
      if (entry.type === 'travel') travels += 1
      else memories += 1
    }
  }
  return { travels, memories, years: years.length }
}
