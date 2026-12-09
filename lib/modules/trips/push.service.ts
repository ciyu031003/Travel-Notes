import { sendNotification, setVapidDetails } from 'web-push'
import { prisma } from '@/lib/db'
import { logger } from '@/lib/infrastructure/logger'

/**
 * Web Push（V3 P2）
 * ============================================================================
 * 仅 PWA/桌面浏览器使用；原生 App 用 Capacitor 本地通知。
 * 未配置 VAPID 时所有函数安全降级（返回 0 / false），不影响站内提醒。
 */

let vapidReady = false

export function isPushConfigured(): boolean {
  return Boolean(
    process.env.VAPID_PUBLIC_KEY &&
      process.env.VAPID_PRIVATE_KEY &&
      process.env.VAPID_SUBJECT,
  )
}

export function publicVapidKey(): string | null {
  return isPushConfigured() ? process.env.VAPID_PUBLIC_KEY || null : null
}

function ensureVapid(): boolean {
  if (!isPushConfigured()) return false
  if (vapidReady) return true
  try {
    setVapidDetails(
      process.env.VAPID_SUBJECT || 'mailto:admin@travel-notes.yuanabd.cn',
      process.env.VAPID_PUBLIC_KEY as string,
      process.env.VAPID_PRIVATE_KEY as string,
    )
    vapidReady = true
    return true
  } catch (error) {
    logger.error('push', 'vapid-init-failed', { message: (error as Error)?.message })
    return false
  }
}

export interface PushPayload {
  title: string
  body: string
  link?: string
  tag?: string
}

export async function savePushSubscription(params: {
  userId: number
  endpoint: string
  p256dh: string
  auth: string
  userAgent?: string | null
}): Promise<boolean> {
  const endpoint = params.endpoint.trim().slice(0, 500)
  const p256dh = params.p256dh.trim().slice(0, 255)
  const auth = params.auth.trim().slice(0, 64)
  if (!endpoint.startsWith('https://') || p256dh.length < 20 || auth.length < 8) return false
  await prisma.pushSubscription.upsert({
    where: { endpoint },
    create: {
      userId: params.userId,
      endpoint,
      p256dh,
      auth,
      userAgent: params.userAgent?.slice(0, 255) ?? null,
    },
    update: {
      userId: params.userId,
      p256dh,
      auth,
      userAgent: params.userAgent?.slice(0, 255) ?? null,
    },
  })
  return true
}

export async function deletePushSubscription(userId: number, endpoint: string): Promise<void> {
  await prisma.pushSubscription.deleteMany({ where: { userId, endpoint } }).catch(() => undefined)
}

/** 给一个用户的所有推送订阅发通知；失效订阅自动清理 */
export async function sendPushToUser(userId: number, payload: PushPayload): Promise<number> {
  if (!ensureVapid()) return 0
  const subscriptions = await prisma.pushSubscription.findMany({ where: { userId } }).catch(() => [])
  if (subscriptions.length === 0) return 0
  const body = JSON.stringify({
    title: payload.title,
    body: payload.body,
    link: payload.link || '/me/notifications',
    tag: payload.tag || 'trip',
  })
  let sent = 0
  await Promise.all(
    subscriptions.map(async (subscription) => {
      try {
        await sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          body,
          { TTL: 60 * 60 * 12, urgency: 'high' },
        )
        sent += 1
      } catch (error) {
        const statusCode = (error as { statusCode?: number })?.statusCode
        if (statusCode === 404 || statusCode === 410) {
          await prisma.pushSubscription.deleteMany({ where: { id: subscription.id } }).catch(() => undefined)
          return
        }
        logger.warn('push', 'send-failed', { userId, statusCode, message: (error as Error)?.message })
      }
    }),
  )
  return sent
}
