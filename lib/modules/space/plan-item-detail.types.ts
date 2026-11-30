/**
 * 计划块的「交通 / 票务」明细（SpacePlanItem.detail JSON 列的**纯类型与归一化**）。
 *
 * 为什么单独一份纯文件（不 import prisma / service）：
 *   · 服务端（空间计划服务、转旅行记录）与浏览器（计划详情页的块编辑器）都要用同一套
 *     字段名与文案，放 lib/modules/space 下与 space-overview.types.ts 同一约定：
 *     类型与实现分离，客户端 import type 不会把 prisma 拖进 bundle；
 *   · 没新增列以前票务信息只能塞进 note（拼字符串），既不能按字段编辑，也无法在转换
 *     旅行记录时结构化取出。P2 修复按「只加可空列」处理：SpacePlanItem.detail Json?，
 *     老数据（无 detail）读出 null，行为不变。
 *
 * 字段语义（都按用户填的**原始文案**保存，不做枚举外校验，前端按 mode 显示对应输入框）：
 *   mode        交通方式：飞机 / 高铁 / 火车 / 自驾 / 混合
 *   carrierNo   航班号或车次（如 MU5101 / G7301 / D3125）
 *   fromStation 出发机场 / 车站
 *   toStation   到达机场 / 车站
 *   seat        座位（如 12A / 二等座 5车12F）
 *   route       自驾路线（如 上海 → 莫干山，走申嘉湖高速）
 *   mileageKm   自驾里程（公里）
 *
 * 时间用块自己的 startAt/endAt（出发/到达时间），票价用块自己的 costCents（花销），
 * 不再重复存一份 —— 避免「票面和花销对不上」的第二真相。
 */

/** 交通方式：飞机 / 高铁 / 火车 / 自驾 / 混合（高铁与火车分开，票面字段相同、文案不同） */
export type PlanTransportMode = 'FLIGHT' | 'HSR' | 'TRAIN' | 'DRIVE' | 'MIXED'

export const PLAN_TRANSPORT_MODES: PlanTransportMode[] = ['FLIGHT', 'HSR', 'TRAIN', 'DRIVE', 'MIXED']

export const PLAN_TRANSPORT_MODE_LABEL: Record<PlanTransportMode, string> = {
  FLIGHT: '飞机',
  HSR: '高铁',
  TRAIN: '火车',
  DRIVE: '自驾',
  MIXED: '混合',
}

/** 每种方式下「编号 / 车站」两个字段的叫法（编辑器与卡片共用，文案只写一次） */
export const PLAN_TRANSPORT_FIELD_LABEL: Record<
  PlanTransportMode,
  { carrierNo: string; fromStation: string; toStation: string; showSeat: boolean }
> = {
  FLIGHT: { carrierNo: '航班号', fromStation: '出发机场', toStation: '到达机场', showSeat: true },
  HSR: { carrierNo: '车次', fromStation: '出发站', toStation: '到达站', showSeat: true },
  TRAIN: { carrierNo: '车次', fromStation: '出发站', toStation: '到达站', showSeat: true },
  DRIVE: { carrierNo: '路线名称', fromStation: '出发地', toStation: '到达地', showSeat: false },
  MIXED: { carrierNo: '航班号 / 车次', fromStation: '出发站', toStation: '到达站', showSeat: true },
}

export interface PlanItemDetail {
  mode?: PlanTransportMode
  carrierNo?: string
  fromStation?: string
  toStation?: string
  seat?: string
  route?: string
  mileageKm?: number
}

export function planTransportModeOf(value: unknown): PlanTransportMode | null {
  const text = String(value ?? '').trim().toUpperCase()
  return (PLAN_TRANSPORT_MODES as string[]).includes(text) ? (text as PlanTransportMode) : null
}

function text(value: unknown, max: number): string | undefined {
  if (value == null) return undefined
  const trimmed = String(value).trim()
  return trimmed ? trimmed.slice(0, max) : undefined
}

function mileage(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return undefined
  // 里程保留一位小数（392.5 km），上限防脏数据
  return Math.min(Math.round(n * 10) / 10, 100_000)
}

/**
 * 任意输入 → 干净的 detail（未知/空 → null）。
 * 容错：JSON 列走 jsonStrings 适配器时读出可能是字符串，这里统一 parse。
 */
export function normalizePlanItemDetail(value: unknown): PlanItemDetail | null {
  let raw: unknown = value
  if (typeof raw === 'string') {
    const text = raw.trim()
    if (!text) return null
    try {
      raw = JSON.parse(text)
    } catch {
      return null
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const input = raw as Record<string, unknown>
  const mode = planTransportModeOf(input.mode) ?? undefined
  // 自驾与公共交通的字段互斥：切换方式后不保留上一种方式的残留值
  // （从自驾改成高铁，里程/路线要被清掉；反过来航班号/座位也不该留在自驾块上）
  const isDrive = mode === 'DRIVE'
  const detail: PlanItemDetail = {
    mode,
    carrierNo: isDrive ? undefined : text(input.carrierNo, 60),
    fromStation: isDrive ? undefined : text(input.fromStation, 120),
    toStation: isDrive ? undefined : text(input.toStation, 120),
    seat: isDrive ? undefined : text(input.seat, 60),
    route: isDrive ? text(input.route, 200) : undefined,
    mileageKm: isDrive ? mileage(input.mileageKm) : undefined,
  }
  const hasValue = Object.values(detail).some((v) => v !== undefined)
  return hasValue ? detail : null
}

/** detail 是否等价（Y.Doc / 行比较用；字段顺序无关） */
export function samePlanItemDetail(a: PlanItemDetail | null | undefined, b: PlanItemDetail | null | undefined): boolean {
  return detailKey(a) === detailKey(b)
}

export function detailKey(detail: PlanItemDetail | null | undefined): string {
  const safe = normalizePlanItemDetail(detail)
  return safe ? JSON.stringify(safe) : ''
}

/** 交通块的票面摘要（卡片 / 旅行记录 notes 共用）：'高铁 G7301 · 上海虹桥 → 杭州东 · 二等座 5车12F' */
export function planItemTicketSummary(detail: PlanItemDetail | null | undefined): string {
  const safe = normalizePlanItemDetail(detail)
  if (!safe) return ''
  const parts: string[] = []
  if (safe.mode) parts.push(PLAN_TRANSPORT_MODE_LABEL[safe.mode])
  if (safe.carrierNo) parts.push(safe.carrierNo)
  const from = safe.fromStation
  const to = safe.toStation
  if (from && to) parts.push(`${from} → ${to}`)
  else if (from) parts.push(`${from} 出发`)
  else if (to) parts.push(`到 ${to}`)
  if (safe.route) parts.push(safe.route)
  if (safe.seat) parts.push(safe.seat)
  if (safe.mileageKm != null) parts.push(`约 ${safe.mileageKm} km`)
  return parts.join(' · ')
}
