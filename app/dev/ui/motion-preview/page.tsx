import { notFound } from 'next/navigation'
import MotionPreview from './MotionPreview'

export const metadata = {
  title: '动效原语预览 · DEV',
  robots: { index: false, follow: false },
}

/**
 * 动效原语预览台（/dev/ui/motion-preview）
 *
 * 与其它 /dev/ui 页面同样的守则：生产构建下一律 404，避免开发工具暴露到线上。
 * 页面只做原语演示，不接业务数据。
 */
export default function DevMotionPreviewPage() {
  if (process.env.NODE_ENV === 'production' && process.env.DEV_UI !== '1') {
    notFound()
  }
  return <MotionPreview />
}
