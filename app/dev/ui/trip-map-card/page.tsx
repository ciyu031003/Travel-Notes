import { notFound } from 'next/navigation'
import TripMapCardPreview from './TripMapCardPreview'

export const metadata = {
  title: '旅行地图卡预览 · DEV',
  robots: { index: false, follow: false },
}

/**
 * 地图卡预览台（/dev/ui/trip-map-card）
 * ============================================================================
 *  · 视觉验收（有 key / 无 key 两种形态、暗色、低端机）；
 *  · E2E 的可测宿主：带「卸载/重新挂载」开关，用于验证每挂载点只初始化 1 次；
 *  · 生产构建一律 404（与其它 /dev/ui 页面同一守则）。
 */
export default function DevTripMapCardPage() {
  if (process.env.NODE_ENV === 'production' && process.env.DEV_UI !== '1') {
    notFound()
  }
  return <TripMapCardPreview />
}
