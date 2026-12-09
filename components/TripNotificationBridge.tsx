'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { registerTripNotificationTap } from '@/lib/mobile/trip-notifications'

/**
 * 本地行程通知点击桥（V3 P1）：App 启动/前台时注册一次，
 * 点通知直接打开对应计划详情，不依赖计划页是否已挂载。
 */
export default function TripNotificationBridge() {
  const router = useRouter()
  useEffect(() => {
    let cleanup: (() => void) | null = null
    let alive = true
    void registerTripNotificationTap((link) => {
      router.push(link)
    }).then((fn) => {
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
