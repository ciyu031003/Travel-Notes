'use client'

import { useEffect, useState } from 'react'
import { Bell, BellOff } from 'lucide-react'
import { Button } from '@/components/mobile/Button'
import { toast } from '@/lib/mobile/toast-store'
import {
  isWebPushSubscribed,
  subscribeWebPush,
  supportsWebPush,
  unsubscribeWebPush,
} from '@/lib/mobile/web-push'

/**
 * 浏览器推送开关（V3 P2）：PWA/桌面开启后，出发提醒能走 Web Push；
 * 原生 App 不显示（本地通知已在计划页排期）。
 */
export default function PushNotificationToggle() {
  const [state, setState] = useState<'checking' | 'on' | 'off' | 'unsupported' | 'not-configured' | 'denied'>('checking')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    void (async () => {
      if (!supportsWebPush()) {
        if (alive) setState('unsupported')
        return
      }
      if (Notification.permission === 'denied') {
        if (alive) setState('denied')
        return
      }
      const subscribed = await isWebPushSubscribed()
      if (alive) setState(subscribed ? 'on' : 'off')
    })()
    return () => {
      alive = false
    }
  }, [])

  if (state === 'checking' || state === 'unsupported' || state === 'not-configured' || state === 'denied') return null

  const toggle = async () => {
    setBusy(true)
    try {
      if (state === 'on') {
        await unsubscribeWebPush()
        setState('off')
        toast.info('已关闭浏览器推送')
      } else {
        const result = await subscribeWebPush()
        if (result === 'ok') {
          setState('on')
          toast.success('已开启行程推送')
        } else if (result === 'denied') {
          setState('denied')
          toast.error('浏览器权限被拒绝，请在设置里允许通知')
        } else if (result === 'not-configured') {
          setState('not-configured')
          toast.error('服务器未配置推送密钥')
        } else {
          toast.error('开启失败，请稍后重试')
        }
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mb-4 flex items-center gap-3 rounded-[var(--m-radius-card)] border border-[var(--m-line)] bg-[var(--m-surface-solid)] px-4 py-3">
      <span className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-[var(--m-surface-2)] text-[var(--ui-social-accent)]">
        {state === 'on' ? <Bell size={18} /> : <BellOff size={18} />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold text-[var(--m-text)]">行程推送</p>
        <p className="text-[11px] text-[var(--m-muted)]">
          {state === 'on' ? '已开启：出发前提醒会推送到这台设备' : '开启后，出发提醒不用打开 App 也能收到'}
        </p>
      </div>
      <Button size="sm" variant={state === 'on' ? 'secondary' : 'primary'} loading={busy} onClick={() => void toggle()}>
        {state === 'on' ? '关闭' : '开启'}
      </Button>
    </div>
  )
}
