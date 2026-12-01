/**
 * O2 预算执行对比单测：预算（元）→ 分、已排花销求和、差额/超支/百分比与文案。
 */
import { describe, it, expect } from 'vitest'
import {
  budgetExecutionFromPlannedCents,
  budgetExecutionText,
  budgetOverNote,
  budgetYuanToCents,
  fmtCnyFromCents,
  planBudgetExecution,
  sumPlannedCents,
} from '@/components/space/plans/plan-budget'

describe('预算（元）→ 分', () => {
  it('整数/小数/字符串都按分取整；空与负数视为没填', () => {
    expect(budgetYuanToCents(2600)).toBe(260000)
    expect(budgetYuanToCents('2600.5')).toBe(260050)
    expect(budgetYuanToCents(0)).toBe(0)
    expect(budgetYuanToCents(null)).toBeNull()
    expect(budgetYuanToCents('')).toBeNull()
    expect(budgetYuanToCents(-1)).toBeNull()
    expect(budgetYuanToCents('abc')).toBeNull()
  })
})

describe('已排花销求和', () => {
  it('只算正数分；null / 非法 / 负数不计入', () => {
    expect(sumPlannedCents([{ costCents: 12800 }, { costCents: null }, { costCents: -500 }, { costCents: 100 }])).toBe(12900)
    expect(sumPlannedCents([])).toBe(0)
  })
})

describe('预算执行对比', () => {
  it('未超预算：差 ¥120、进度 95%', () => {
    const exec = planBudgetExecution(2600, [{ costCents: 128000 }, { costCents: 120000 }])
    expect(exec.budgetCents).toBe(260000)
    expect(exec.plannedCents).toBe(248000)
    expect(exec.diffCents).toBe(12000)
    expect(exec.over).toBe(false)
    expect(exec.percent).toBe(95)
    expect(budgetExecutionText(exec)).toBe('预算 ¥2,600 · 已排 ¥2,480 · 差 ¥120')
    expect(budgetOverNote(exec)).toBe('')
  })

  it('超预算：差额为负、标红文案换成「超 ¥140」', () => {
    const exec = planBudgetExecution(2600, [{ costCents: 274000 }])
    expect(exec.diffCents).toBe(-14000)
    expect(exec.over).toBe(true)
    expect(exec.percent).toBe(105)
    expect(budgetExecutionText(exec)).toBe('预算 ¥2,600 · 已排 ¥2,740 · 超 ¥140')
    expect(budgetOverNote(exec)).toBe('已超预算 ¥140，后面几天可以省一点')
  })

  it('没设预算：只报已排，不编造差额', () => {
    const exec = planBudgetExecution(null, [{ costCents: 248000 }])
    expect(exec.budgetCents).toBeNull()
    expect(exec.diffCents).toBeNull()
    expect(exec.over).toBe(false)
    expect(exec.percent).toBeNull()
    expect(budgetExecutionText(exec)).toBe('已排 ¥2,480 · 未设预算')
  })

  it('预算与花销都没填 → Hero 不占行（空串）', () => {
    expect(budgetExecutionText(planBudgetExecution(null, []))).toBe('')
  })

  it('Hero 用聚合值（stats.plannedCents）算对比，结果与逐块求和一致', () => {
    const items = [{ costCents: 128000 }, { costCents: 60000 }, { costCents: 60000 }]
    const byItems = planBudgetExecution(2600, items)
    const byTotal = budgetExecutionFromPlannedCents(2600, 248000, items.length)
    expect(byTotal).toEqual(byItems)
  })

  it('金额显示：整数不带小数，非整数两位小数', () => {
    expect(fmtCnyFromCents(248000)).toBe('¥2,480')
    expect(fmtCnyFromCents(248050)).toBe('¥2,480.50')
    expect(fmtCnyFromCents(null)).toBe('')
  })
})
