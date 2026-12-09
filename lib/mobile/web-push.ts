import { Capacitor } from '@capacitor/core'
import { apiUrl } from '@/lib/api-base'

/**
 * 浏览器 Web Push 订阅（V3 P2）
 * ============================================================================
 * 仅 PWA/桌面：Service Worker + PushManager + VAPID。
 * 原生 App 不启用（WebView 不支持 Web Push；走 Capacitor 本地通知）。
 */

export type PushSubscribeResult = 'ok' | 'unsupported' | 'denied' | 'not-configured' | 'error'

export function supportsWebPush(): boolean {
  if (typeof window === 'undefined') return false
  if (Capacitor.isNativePlatform()) return false
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const output = new Uint8Array(raw.length)
  for (let index = 0; index < raw.length; index += 1) output[index] = raw.charCodeAt(index)
  return output
}

async function getPublicKey(): Promise<string | null> {
  try {
    const res = await fetch(apiUrl('/api/push/public-key'), { credentials: 'include' })
    if (!res.ok) return null
    const json = (await res.json()) as { publicKey?: string | null }
    return json.publicKey || null
  } catch {
    return null
  }
}

export async function subscribeWebPush(): Promise<PushSubscribeResult> {
  if (!supportsWebPush()) return 'unsupported'
  try {
    if (Notification.permission === 'denied') return 'denied'
    if (Notification.permission === 'default') {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') return 'denied'
    }
    const publicKey = await getPublicKey()
    if (!publicKey) return 'not-configured'
    const registration = await navigator.serviceWorker.ready
    const existing = await registration.pushManager.getSubscription()
    const subscription =
      existing ||
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
      }))
    const json = subscription.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } }
    if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) return 'error'
    const res = await fetch(apiUrl('/api/push/subscribe'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } }),
    })
    return res.ok ? 'ok' : 'error'
  } catch {
    return 'error'
  }
}

export async function unsubscribeWebPush(): Promise<boolean> {
  if (!supportsWebPush()) return false
  try {
    const registration = await navigator.serviceWorker.ready
    const subscription = await registration.pushManager.getSubscription()
    if (!subscription) return true
    await fetch(apiUrl('/api/push/subscribe'), {
      method: 'DELETE',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    }).catch(() => undefined)
    await subscription.unsubscribe()
    return true
  } catch {
    return false
  }
}

export async function isWebPushSubscribed(): Promise<boolean> {
  if (!supportsWebPush()) return false
  try {
    const registration = await navigator.serviceWorker.ready
    const subscription = await registration.pushManager.getSubscription()
    return Boolean(subscription)
  } catch {
    return false
  }
}
