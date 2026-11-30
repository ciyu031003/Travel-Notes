'use client'

import { useEffect, useState } from 'react'
import MomentDetail from '@/components/moments/MomentDetail'

/**
 * 移动端本地壳可静态导出的碎碎念详情入口。
 * Web 与 App 共用 /moments/detail?id=...（静态壳 + 客户端取数），与 /travel/detail?slug= 同源。
 */
export default function MomentDetailQueryPage() {
  const [momentId, setMomentId] = useState('')

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('id')
    if (id) setMomentId(id)
  }, [])

  return <MomentDetail momentId={momentId} />
}
