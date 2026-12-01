'use client'

import { useEffect, useState } from 'react'
import SpaceDetailClient from '@/components/space/SpaceDetailClient'
import { LargeTitle } from '@/components/mobile/LargeTitle'
import { LoaderBlock } from '@/components/mobile/Loader'
// 空间模块视觉层：Web 走 /space/[slug] 时由它的 layout 引入；移动端壳走本页
// （/space/detail?slug=），没有那层 layout —— 不补这一行，Bento 的 .space-cover
// 与 hero 的类型渐变在壳里都会丢（详情页的样式层在 SpaceDetail 里另行 import）。
import '../space.css'

/**
 * 空间详情的**查询参数**入口（`/space/detail?slug=...`）—— 移动端本地壳专用。
 *
 * 为什么需要它：Capacitor 壳是 `output: 'export'` 静态站点，只为
 * `generateStaticParams` 声明的参数产出 HTML；而空间 slug 是每个用户自己的数据，
 * 构建期无法枚举。若用户落到 `/space/<真实slug>`，静态站里没有这个文件，
 * WebView 取不到页面（真机表现就是"点进去没反应/跳回首页"）。
 * 与 `/travel/detail?slug=` 同一套办法：静态页 + 从 query 读 slug。
 *
 * Web 端仍走 `/space/[slug]`（服务端渲染），两边都由 SpaceDetailClient 取数。
 */
export default function SpaceDetailQueryPage() {
  const [slug, setSlug] = useState('')

  useEffect(() => {
    const s = new URLSearchParams(window.location.search).get('slug')
    if (s) setSlug(s)
  }, [])

  if (!slug) {
    return (
      // space-route：与 /space/[slug] 同一个安全区壳（状态栏 + 8px），
      // 否则原生壳里「加载中 / 无权限 / 404」平铺态会压到系统状态栏（真机反馈的同一个问题）
      <div className="space-route">
        <div className="m-gutter pt-2">
          <LargeTitle title="空间" eyebrow="甜途 · 空间" subtitle="正在读取空间信息" back="/space" />
          <LoaderBlock label="正在打开空间…" />
        </div>
      </div>
    )
  }

  return <SpaceDetailClient slugProp={slug} />
}
