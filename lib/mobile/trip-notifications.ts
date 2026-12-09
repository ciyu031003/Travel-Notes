import { Capacitor } from '@capacitor/core'
import { toYmd } from '@/lib/modules/trips/trip-phase'
import { addDaysYmd, planTimezoneOf, zonedWallTimeToUtc } from '@/lib/modules/trips/trip-time'

/**
 * 本地出发提醒（V3 P1）
 * ============================================================================
 * 在设备上预排 T-2 / T-1 / 出发日三条本地通知：
 *  · App 关闭也能响，不依赖服务器推送；
 *  · 计划页打开时按最新日期重排，避免改期后旧提醒还在；
 *  · Web/PWA 不支持时静默降级到站内通知（服务端已经写 Notification）。
 *
 * 注意：iOS 待发通知有 64 条上限，这里只排 3 条；其余（每日/收尾）走站内。
 */

const KIND_OFFSET = { T_MINUS_2: 1, T_MINUS_1: 2, START: 3 } as const
type LocalKind = keyof typeof KIND_OFFSET

export interface LocalTripPlanInput {
  planId: number
  title: string
  startDate: string | Date | null
  endDate?: string | Date | null
  planMeta?: unknown
  /** 空间 slug：点本地通知后能直接打开计划详情 */
  spaceSlug?: string | null
}

function notificationId(planId: number, kind: LocalKind): number {
  // 保持正整数且不溢出 32 位；planId 实际远小于 1e8
  return Math.max(1, planId) * 10 + KIND_OFFSET[kind]
}

export function tripLocalNotificationTimes(input: LocalTripPlanInput, nowMs: number = Date.now()): Array<{ kind: LocalKind; at: Date; title: string; body: string }> {
  const start = toYmd(input.startDate)
  if (!start) return []
  const timezone = planTimezoneOf({ planMeta: input.planMeta })
  const rows: Array<{ kind: LocalKind; ymd: string; hour: number; minute: number; title: string; body: string }> = [
    {
      kind: 'T_MINUS_2',
      ymd: addDaysYmd(start, -2),
      hour: 20,
      minute: 0,
      title: '2 天后出发 · ' + input.title,
      body: '检查证件、充电器和行前清单；点开计划再看看行程。',
    },
    {
      kind: 'T_MINUS_1',
      ymd: addDaysYmd(start, -1),
      hour: 20,
      minute: 0,
      title: '明天出发 · ' + input.title,
      body: '把行李收好，提前确认交通与入住信息。',
    },
    {
      kind: 'START',
      ymd: start,
      hour: 7,
      minute: 30,
      title: '今天出发 · ' + input.title,
      body: '打开计划进入记录模式，照片、花销、感受都可以随手记。',
    },
  ]
  const now = nowMs
  return rows
    .map((row) => ({
      kind: row.kind,
      at: zonedWallTimeToUtc(row.ymd, row.hour, row.minute, timezone),
      title: row.title,
      body: row.body,
    }))
    .filter((row) => row.at.getTime() > now)
}

async function ensurePermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    const current = await LocalNotifications.checkPermissions()
    if (current.display === 'granted') return true
    const next = await LocalNotifications.requestPermissions()
    return next.display === 'granted'
  } catch {
    return false
  }
}

/** 预排/重排一个计划的本地提醒；返回本次实际排了几条 */
export async function scheduleTripLocalNotifications(input: LocalTripPlanInput): Promise<number> {
  if (!Capacitor.isNativePlatform()) return 0
  const granted = await ensurePermission()
  if (!granted) return 0
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    await cancelTripLocalNotifications(input.planId)
    const rows = tripLocalNotificationTimes(input)
    if (rows.length === 0) return 0
    await LocalNotifications.schedule({
      notifications: rows.map((row) => ({
        id: notificationId(input.planId, row.kind),
        title: row.title,
        body: row.body,
        schedule: { at: row.at, allowWhileIdle: true },
        extra: {
          planId: input.planId,
          kind: row.kind,
          link:
            '/space/plans?plan=' +
            input.planId +
            (input.spaceSlug ? '&slug=' + encodeURIComponent(input.spaceSlug) : ''),
        },
      })),
    })
    return rows.length
  } catch {
    return 0
  }
}

/** 取消一个计划的本地提醒（归档/删除/关闭提醒时） */
export async function cancelTripLocalNotifications(planId: number): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    await LocalNotifications.cancel({
      notifications: (Object.keys(KIND_OFFSET) as LocalKind[]).map((kind) => ({ id: notificationId(planId, kind) })),
    })
  } catch {
    // 没排过/插件不可用时忽略
  }
}

/** 点击本地通知后的深链跳转（App 启动/前台时） */
export async function registerTripNotificationTap(onOpen: (link: string) => void): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) return () => undefined
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    const handle = await LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
      const extra = event.notification.extra as { planId?: number; link?: string } | undefined
      if (typeof extra?.link === 'string' && extra.link.startsWith('/')) {
        onOpen(extra.link)
        return
      }
      const planId = Number(extra?.planId)
      if (Number.isFinite(planId) && planId > 0) onOpen('/space/plans?plan=' + planId)
    })
    return () => {
      void handle.remove()
    }
  } catch {
    return () => undefined
  }
}
