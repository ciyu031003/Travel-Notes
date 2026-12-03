'use client'

import { useEffect, useState } from 'react'

/**
 * 地图显示模式：跟随全局 class 主题（html.dark）与低端机标记（html.low-end）。
 * 抽成共享 hook：地图卡与地点选择抽屉都要「暗色切地图样式 / 低端机锁 2D」。
 */
export function useMapDisplayMode(): { dark: boolean; liteMode: boolean } {
  const [mode, setMode] = useState({ dark: false, liteMode: false })

  useEffect(() => {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    const read = () =>
      setMode({
        dark: root.classList.contains('dark'),
        liteMode: root.classList.contains('low-end'),
      })
    read()
    const observer = new MutationObserver(read)
    observer.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])

  return mode
}
