/**
 * 地图配额守卫（方案 v2 §4）
 * ============================================================================
 * 高德配额里唯一紧张的是「基础搜索服务 5,000 次/月」，所以策略是：
 *  · 会话级预算：一次选点最多 **检索 16 次（search 4 + regeo 12）**；init 是「每页 1 次」的地图初始化，
 *    单独计数、不占预算（与 DEFAULT_SESSION_LIMITS 一致）；
 *  · 月度计数：localStorage 记录当月用量（仅用于 UI 提前降级与观测，不是权威；
 *    权威计数在服务端 /api/map/usage，超限由服务端 429 兜底）；
 *  · 阈值降级：用量到 80% 时关掉「输入提示」，只留显式搜索。
 *
 * 这里全部是纯函数（除 storage 读写），便于单测与 SSR 安全。
 */

export type QuotaKind = 'init' | 'search' | 'regeo'

/**
 * 一次交互会话（如打开一次选点抽屉）的调用上限。
 * 与方案 v2 §4.1 对齐并做 P0 调整：**一次选点最多 16 次检索调用**
 * （输入提示/周边 4 次 + 逆地理 12 次）。逆地理从 1 次提到 12 次的原因：
 * 用户会在一次打开里连续选多个景区/拖动微调；只给 1~3 次会在第二、三个落点就
 * 提示「定位次数用完」。12 次仍远低于月度 150k 的逆地理额度。
 * init 是「每页 1 次」的地图初始化，单独计数、不占这 7 次。
 */
export const DEFAULT_SESSION_LIMITS: Record<QuotaKind, number> = {
  init: 1,
  search: 4,
  regeo: 12,
}

/** 月度额度（个人认证，保守口径；服务端以控制台为准） */
export const DEFAULT_MONTHLY_LIMITS: Record<QuotaKind, number> = {
  init: 1_500_000,
  search: 5_000,
  regeo: 150_000,
}

export interface SessionBudget {
  limits: Record<QuotaKind, number>
  used: Record<QuotaKind, number>
}

export interface ConsumeResult {
  allowed: boolean
  remaining: number
  budget: SessionBudget
}

export function createSessionBudget(
  limits: Partial<Record<QuotaKind, number>> = {},
): SessionBudget {
  const merged = { ...DEFAULT_SESSION_LIMITS, ...limits }
  return {
    limits: { ...merged },
    used: { init: 0, search: 0, regeo: 0 },
  }
}

/** 消耗一次会话预算（纯函数：返回新 budget，不修改入参） */
export function consumeSession(budget: SessionBudget, kind: QuotaKind): ConsumeResult {
  const limit = budget.limits[kind]
  const used = budget.used[kind]
  if (used >= limit) {
    return { allowed: false, remaining: 0, budget }
  }
  const nextUsed = used + 1
  return {
    allowed: true,
    remaining: Math.max(0, limit - nextUsed),
    budget: { ...budget, used: { ...budget.used, [kind]: nextUsed } },
  }
}

/** 月度计数 key（按本地月份，跨月自动归零） */
export function monthlyUsageKey(kind: QuotaKind, now: Date = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  return 'tn:map:usage:' + kind + ':' + y + '-' + m
}

/** 解析 localStorage 里的当月用量（脏数据一律当 0，绝不抛；'12abc' 也算脏数据） */
export function parseMonthlyUsage(raw: string | null): number {
  if (!raw) return 0
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) return 0
  const n = Number(trimmed)
  return Number.isFinite(n) && n >= 0 ? n : 0
}

/** 计算累加后的用量（raw 允许传数字，便于调用方直接用读数累加） */
export function nextMonthlyUsage(raw: string | number | null, delta: number): number {
  const base = typeof raw === 'number' ? (Number.isFinite(raw) && raw > 0 ? Math.trunc(raw) : 0) : parseMonthlyUsage(raw)
  return Math.max(0, base + Math.max(0, Math.trunc(delta)))
}

/** 是否到达降级阈值（默认 80%，达到即降级） */
export function shouldDegrade(used: number, limit: number, threshold = 0.8): boolean {
  if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) return true
  return used / limit >= threshold
}

/** 读当月用量（浏览器环境；SSR/异常返回 0） */
export function readMonthlyUsage(kind: QuotaKind, now: Date = new Date()): number {
  if (typeof window === 'undefined') return 0
  try {
    return parseMonthlyUsage(window.localStorage.getItem(monthlyUsageKey(kind, now)))
  } catch {
    return 0
  }
}

/** 写当月用量（失败静默：配额计数不该影响主流程） */
export function recordMonthlyUsage(kind: QuotaKind, delta = 1, now: Date = new Date()): number {
  if (typeof window === 'undefined') return 0
  const next = nextMonthlyUsage(readMonthlyUsage(kind, now), delta)
  try {
    window.localStorage.setItem(monthlyUsageKey(kind, now), String(next))
  } catch {
    // 忽略
  }
  return next
}

/** 综合判断：地图能力是否可以放开（供组件在渲染前决定是否加载 SDK） */
export function canEnterMap(options: {
  keyConfigured: boolean
  enabled: boolean
  degradeReason?: string
}): { ok: boolean; reason?: string } {
  if (!options.keyConfigured) return { ok: false, reason: options.degradeReason || '尚未配置高德地图 Key' }
  if (!options.enabled) return { ok: false, reason: options.degradeReason || '地图服务暂时不可用' }
  return { ok: true }
}