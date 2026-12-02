import { notFound } from 'next/navigation'
import MapSpike from './MapSpike'

export const metadata = {
  title: '高德地图接入 Spike · DEV',
  robots: { index: false, follow: false },
}

/**
 * P0.5 技术 Spike 页（/dev/ui/map-spike）
 * ============================================================================
 * 目的：在**真机 WebView** 里回答三个问题，决定走 JS API 还是原生 SDK：
 *  ① Capacitor 本地壳（https://localhost）能否加载高德 JS API（域名白名单 + CSP）；
 *  ② 地图就绪耗时（4G）与拖动帧率是否达标；
 *  ③ 检索代理链路是否通（P2 才接，这里只验证地图渲染）。
 *
 * 与其它 /dev/ui 页面同样守则：生产构建下一律 404。
 * 操作手册：docs/design/高德地图-P0.5-Spike-操作手册.md
 */
export default function DevMapSpikePage() {
  if (process.env.NODE_ENV === 'production' && process.env.DEV_UI !== '1') {
    notFound()
  }
  return <MapSpike />
}
