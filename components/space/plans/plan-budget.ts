/**
 * 计划预算 vs 已排花销（纯函数，可单测）。
 *
 * 口径：
 *   · 预算 = plan.budget（**元**，历史字段；planMeta.budget 是兼容兜底）；
 *   · 已排 = 当天所有块 costCents（**分**）求和 —— 只算填了金额的块；
 *   · 差额 = 预算 - 已排；为负表示超预算。
 *
 * 单位换算只在这一层做：界面上预算显示成「¥2,600」，块花销显示成「¥128」，
 * 但比较、进度百分比全部用「分」算，避免浮点误差累积。
 */

export interface BudgetExecution {
  /** 预算（分）；计划没设预算时为 null */
  budgetCents: number | null
  /** 已排花销（分） */
  plannedCents: number
  /** 预算 - 已排（分，可为负）；没预算时为 null */
  diffCents: number | null
  /** 已排 > 预算 */
  over: boolean
  /** 已排 / 预算（0-100，向上取整到整数）；没预算时为 null */
  percent: number | null
  /** 填了金额的块数 */
  costedCount: number
  /** 有金额的块的平均单价（分，四舍五入）；没有时为 null */
  averageCents: number | null
}

/** 计划预算（元）→ 分。接受数字/数字字符串；非法或负数返回 null */
export function budgetYuanToCents(value: unknown): number | null {
  if (value == null || value === '') return null
  const yuan = Number(value)
  if (!Number.isFinite(yuan) || yuan < 0) return null
  return Math.round(yuan * 100)
}

/** 所有块 costCents 求和（null/非法值按 0；负值按 0，服务端已禁止负数） */
export function sumPlannedCents(items: ReadonlyArray<{ costCents?: number | null }>): number {
  let total = 0
  for (const item of items) {
    const cents = item.costCents
    if (typeof cents !== 'number' || !Number.isFinite(cents) || cents <= 0) continue
    total += Math.round(cents)
  }
  return total
}

/**
 * 已知「已排合计（分）」时直接算对比。
 *
 * Hero 用的是 store 的聚合值（stats.plannedCents，随文档变化增量重算），
 * 不必为了界面上的一行字去遍历所有块；costedCount 未知时传 0（平均单价不展示）。
 */
export function budgetExecutionFromPlannedCents(
  budget: unknown,
  plannedCents: number,
  costedCount = 0,
): BudgetExecution {
  const budgetCents = budgetYuanToCents(budget)
  const planned = Number.isFinite(plannedCents) && plannedCents > 0 ? Math.round(plannedCents) : 0
  const count = Number.isFinite(costedCount) && costedCount > 0 ? Math.trunc(costedCount) : 0
  const diffCents = budgetCents == null ? null : budgetCents - planned
  return {
    budgetCents,
    plannedCents: planned,
    diffCents,
    over: diffCents != null && diffCents < 0,
    percent: budgetCents == null || budgetCents === 0 ? null : Math.min(999, Math.round((planned / budgetCents) * 100)),
    costedCount: count,
    averageCents: count === 0 ? null : Math.round(planned / count),
  }
}

export function planBudgetExecution(
  budget: unknown,
  items: ReadonlyArray<{ costCents?: number | null }>,
): BudgetExecution {
  let costedCount = 0
  for (const item of items) {
    const cents = item.costCents
    if (typeof cents === 'number' && Number.isFinite(cents) && cents > 0) costedCount += 1
  }
  return budgetExecutionFromPlannedCents(budget, sumPlannedCents(items), costedCount)
}

/** 分 → '¥2,480' / '¥2,480.50'（与块花销的 moneyLabel 同一显示口径） */
export function fmtCnyFromCents(cents: number | null | undefined): string {
  if (cents == null || !Number.isFinite(cents)) return ''
  const value = cents / 100
  const text = Number.isInteger(value)
    ? value.toLocaleString('zh-CN')
    : value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return '¥' + text
}

/**
 * Hero 上的一句话对比：
 *   「预算 ¥2,600 · 已排 ¥2,480 · 差 ¥120」
 *   「预算 ¥2,600 · 已排 ¥2,740 · 超 ¥140」（超预算）
 *   「已排 ¥2,480 · 未设预算」（没预算）
 * 全都没填时返回空串（Hero 不占一行）。
 */
export function budgetExecutionText(exec: BudgetExecution): string {
  if (exec.budgetCents == null) {
    if (exec.plannedCents <= 0) return ''
    return '已排 ' + fmtCnyFromCents(exec.plannedCents) + ' · 未设预算'
  }
  const parts = ['预算 ' + fmtCnyFromCents(exec.budgetCents), '已排 ' + fmtCnyFromCents(exec.plannedCents)]
  if (exec.diffCents != null) {
    const diff = Math.abs(exec.diffCents)
    parts.push((exec.over ? '超 ' : '差 ') + fmtCnyFromCents(diff))
  }
  return parts.join(' · ')
}

/** 超预算时的提示文案（未超预算返回空串） */
export function budgetOverNote(exec: BudgetExecution): string {
  if (!exec.over || exec.diffCents == null) return ''
  return '已超预算 ' + fmtCnyFromCents(Math.abs(exec.diffCents)) + '，后面几天可以省一点'
}
