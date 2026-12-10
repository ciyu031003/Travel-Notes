import { Capacitor } from '@capacitor/core'
import { apiUrl } from '@/lib/api-base'

/**
 * 原生推送注册（V3 P2，FCM/APNs）
 * ============================================================================
 * 仅当构建时设置 NEXT_PUBLIC_NATIVE_PUSH_ENABLED=1 且原生工程存在
 * android/app/google-services.json 时启用；否则完全静默，不申请权限。
 * 服务端未配置 FCM_SERVICE_ACCOUNT_JSON 时同样不会真正下发。
 */

export function nativePushEnabled(): boolean {
  if (typeof window === 'undefined') return false
  if (!Capacitor.isNativePlatform()) return false
  return process.env.NEXT_PUBLIC_NATIVE_PUSH_ENABLED === '1'
}

export async function registerNativePush(onOpen: (link: string) => void): Promise<() => void> {
  if (!nativePushEnabled()) return () => undefined
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications')
    const permission = await PushNotifications.requestPermissions()
    if (permission.receive !== 'granted') return () => undefined
    const handles: Array<{ remove: () => Promise<void> }> = []
    handles.push(
      await PushNotifications.addListener('registration', (token) => {
        void fetch(apiUrl('/api/push/device-token'), {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: token.value, platform: Capacitor.getPlatform() }),
        }).catch(() => undefined)
      }),
    )
    handles.push(
      await PushNotifications.addListener('registrationError', () => {
        // 没有 google-services.json / Firebase 未初始化时静默
      }),
    )
    handles.push(
      await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
        const data = action.notification.data as { link?: string } | undefined
        if (typeof data?.link === 'string' && data.link.startsWith('/')) onOpen(data.link)
      }),
    )
    await PushNotifications.register()
    return () => {
      for (const handle of handles) void handle.remove()
    }
  } catch {
    return () => undefined
  }
}
