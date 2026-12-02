import { describe, it, expect } from 'vitest'
import {
  canEnterMap,
  consumeSession,
  createSessionBudget,
  monthlyUsageKey,
  nextMonthlyUsage,
  parseMonthlyUsage,
  shouldDegrade,
} from '@/lib/map/quota-guard'

describe('createSessionBudget', () => {
  it('默认预算与方案 v2 §4.1 一致：init 1 / search 4 / regeo 1（一次选点检索合计 ≤5）', () => {
    const b = createSessionBudget()
    expect(b.limits).toEqual({ init: 1, search: 4, regeo: 1 })
    expect(b.limits.search + b.limits.regeo).toBeLessThanOrEqual(5)
    expect(b.used).toEqual({ init: 0, search: 0, regeo: 0 })
  })

  it('可覆盖部分额度', () => {
    const b = createSessionBudget({ search: 2 })
    expect(b.limits.search).toBe(2)
    expect(b.limits.init).toBe(1)
  })
})

describe('consumeSession', () => {
  it('额度内允许并递减', () => {
    const b = createSessionBudget({ search: 2 })
    const r1 = consumeSession(b, 'search')
    expect(r1.allowed).toBe(true)
    expect(r1.remaining).toBe(1)
    const r2 = consumeSession(r1.budget, 'search')
    expect(r2.remaining).toBe(0)
    const r3 = consumeSession(r2.budget, 'search')
    expect(r3.allowed).toBe(false)
    expect(r3.remaining).toBe(0)
  })

  it('纯函数：不修改入参', () => {
    const b = createSessionBudget({ search: 3 })
    consumeSession(b, 'search')
    expect(b.used.search).toBe(0)
  })

  it('不同 kind 互不影响', () => {
    const b = createSessionBudget()
    const r = consumeSession(b, 'init')
    expect(r.budget.used.init).toBe(1)
    expect(r.budget.used.search).toBe(0)
  })
})

describe('monthlyUsageKey', () => {
  it('按本地年月生成，跨月自然归零', () => {
    expect(monthlyUsageKey('search', new Date(2026, 11, 2))).toBe('tn:map:usage:search:2026-12')
    expect(monthlyUsageKey('search', new Date(2027, 0, 1))).toBe('tn:map:usage:search:2027-01')
  })
})

describe('parseMonthlyUsage / nextMonthlyUsage', () => {
  it('脏数据一律当 0', () => {
    expect(parseMonthlyUsage(null)).toBe(0)
    expect(parseMonthlyUsage('')).toBe(0)
    expect(parseMonthlyUsage('abc')).toBe(0)
    expect(parseMonthlyUsage('-3')).toBe(0)
    // 带尾巴的数字也算脏数据（旧实现 parseInt('12abc')=12，会把坏数据当用量）
    expect(parseMonthlyUsage('12abc')).toBe(0)
    expect(parseMonthlyUsage('12.5')).toBe(0)
  })

  it('正常累加', () => {
    expect(parseMonthlyUsage('12')).toBe(12)
    expect(nextMonthlyUsage('12', 3)).toBe(15)
    expect(nextMonthlyUsage(null, 1)).toBe(1)
    expect(nextMonthlyUsage('5', -3)).toBe(5)
  })
})

describe('shouldDegrade', () => {
  it('达到 80% 阈值即降级（默认）', () => {
    expect(shouldDegrade(0, 5000)).toBe(false)
    expect(shouldDegrade(3999, 5000)).toBe(false)
    expect(shouldDegrade(4000, 5000)).toBe(true)
    expect(shouldDegrade(5000, 5000)).toBe(true)
  })

  it('额度非法时安全降级', () => {
    expect(shouldDegrade(0, 0)).toBe(true)
    expect(shouldDegrade(Number.NaN, 5000)).toBe(true)
  })
})

describe('canEnterMap', () => {
  it('未配置 key → 不可进入并给出人话原因', () => {
    const r = canEnterMap({ keyConfigured: false, enabled: true })
    expect(r.ok).toBe(false)
    expect(r.reason).toContain('Key')
  })

  it('远端关闭 → 不可进入，原因透传', () => {
    const r = canEnterMap({ keyConfigured: true, enabled: false, degradeReason: '配额告急' })
    expect(r.ok).toBe(false)
    expect(r.reason).toBe('配额告急')
  })

  it('都就绪 → 可进入', () => {
    expect(canEnterMap({ keyConfigured: true, enabled: true }).ok).toBe(true)
  })
})