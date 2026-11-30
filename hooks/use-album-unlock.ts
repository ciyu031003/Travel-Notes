'use client'

import { useState, useCallback } from 'react'
import { apiUrl } from '@/lib/api-base'

/**
 * 相册解锁状态机（1.21.0 收敛了三份同构逻辑）。
 *
 * 1.30.1 起「输入纪念日解锁」只剩一套现代界面（components/album/AlbumLockDialog，
 * 锁屏页 AlbumUnlockScreen 与其它入口共用），像素存档点 / 银河玻璃两套皮肤已整体移除；
 * 本 hook 的职责不变：口令 = 纪念日字符串，格式解析在 /api/verify-album-password。
 *
 * 2026-12-01 修复（相册锁打不开）：请求必须走 apiUrl() + credentials:'include'。
 * Web（同源）下相对路径可用，但 App 原生壳的页面源自 capacitor://localhost，
 * 相对路径会打到本地壳自身（永远 404）—— 表现为「设置好纪念日，进相册怎么输都失败」。
 * 跨源还需要带上 admin_session Cookie，才能按「当前登录用户」的纪念日校验。
 */
export function useAlbumUnlock(options: {
  onClose: () => void
  onSuccess: () => void
}) {
  const { onClose, onSuccess } = options
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [verifying, setVerifying] = useState(false)
  /** 服务端要求等待的秒数（失败退避 / 限流）；>0 时输入框与按钮给出倒计时 */
  const [retryAfterSeconds, setRetryAfterSeconds] = useState(0)

  const close = useCallback(() => {
    setPassword('')
    setError('')
    setRetryAfterSeconds(0)
    onClose()
  }, [onClose])

  const verify = useCallback(async (body: Record<string, unknown>, fallbackError: string) => {
    setVerifying(true)
    try {
      const res = await fetch(apiUrl('/api/verify-album-password'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (res.ok) {
        setPassword('')
        setError('')
        setRetryAfterSeconds(0)
        onClose()
        onSuccess()
      } else {
        const data = (await res.json().catch(() => null)) as { error?: string; retryAfterSeconds?: number } | null
        const wait = typeof data?.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0 ? Math.ceil(data.retryAfterSeconds) : 0
        setRetryAfterSeconds(wait)
        setError(data?.error || fallbackError)
      }
    } catch {
      setError('网络错误，请重试')
      setRetryAfterSeconds(0)
    } finally {
      setVerifying(false)
    }
  }, [onClose, onSuccess])

  /** 输入纪念日解锁 */
  const submit = useCallback(
    (e?: React.FormEvent) => {
      e?.preventDefault()
      void verify({ date: password }, '验证失败')
    },
    [verify, password],
  )

  /** 无纪念日用户直接进入（服务端无密码时放行）——仅旅行暖色壳暴露该入口 */
  const skip = useCallback(() => {
    void verify({ skip: true }, '无法进入相册')
  }, [verify])

  return { password, setPassword, error, verifying, submit, skip, close, retryAfterSeconds }
}
