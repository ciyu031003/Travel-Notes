import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

/**
 * 地图能力开关（方案 v2 §3 D8：远端 kill switch）
 * ============================================================================
 * 为什么需要它：配额打爆 / Key 被盗刷 / 高德政策变化时，必须能**不发版就止血**。
 *
 * 口径（I4 评审修复）：
 *  · enabled 只表示**远端 kill switch**（AMAP_MAP_ENABLED !== '0'），**不判断 key**：
 *    地图 key 是构建期注入的 NEXT_PUBLIC_AMAP_JS_KEY，服务端运行时 env 通常没有它；
 *    若在这里判 false，会把「构建时有 key、运行时没 env」的正常部署判成全量降级。
 *    客户端用 keyConfigured && enabled 合成最终开关（见 use-map-capabilities.ts）。
 *  · searchEnabled / regeoEnabled 依赖 AMAP_WEB_KEY —— 这个只有服务端有，所以由服务端判断。
 *  · 这里**不返回任何 key**，只返回布尔与人话原因。
 */
export async function GET() {
  const webKey = (process.env.AMAP_WEB_KEY || '').trim()
  const killSwitch = process.env.AMAP_MAP_ENABLED !== '0'

  const enabled = killSwitch
  const searchEnabled = killSwitch && webKey.length > 0

  const degradeReason = !killSwitch ? '地图服务已由服务端关闭' : undefined

  return NextResponse.json(
    { enabled, searchEnabled, regeoEnabled: searchEnabled, degradeReason },
    { headers: { 'Cache-Control': 'private, max-age=300' } },
  )
}
