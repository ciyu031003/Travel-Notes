'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { registerNativePush } from '@/lib/mobile/native-push'

/** 原生 FCM/APNs 注册桥：构建开启且 Firebase 配置存在时才会真正申请权限。 */
export default function NativePushBridge() {
  const router = useRouter()
  useEffect(() => {
    let cleanup: (() => void) | null = null
    let alive = true
    void registerNativePush((link) => router.push(link)).then((fn) => {
      if (alive) cleanup = fn
      else fn()
    })
    return () => {
      alive = false
      cleanup?.()
    }
  }, [router])
  return null
}
