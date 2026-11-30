import { connection } from 'next/server'
import type { HomeData } from '@/lib/home/home-data'
import HomePageClient from '@/components/HomePageClient'

/**
 * 首页：服务端取数 → 首帧 HTML 直接含真实内容（Web）；移动端静态壳不含服务端运行时。
 *
 * 两种构建形态：
 * - Web（MOBILE_EXPORT 未设）：读 httpOnly 会话 Cookie 后按请求渲染，内容随登录态变化，不能公共缓存。
 * - 移动静态导出（MOBILE_EXPORT=1）：output:'export' **没有运行时**，
 *   因此壳内首帧不取数，交给 HomePageClient 在客户端请求 /api/home（离线快照兜底也在客户端）。
 */
const IS_MOBILE_EXPORT = process.env.MOBILE_EXPORT === '1'

export default async function HomePage() {
  if (IS_MOBILE_EXPORT) {
    return <HomePageClient initialData={null} />
  }

  /**
   * 显式「等待真实请求」：让 / 在 Web 构建里被标记为动态渲染（ƒ）而不是预渲染成静态页。
   *
   * 为什么必须显式声明（生产 500 复盘，2026-11-30）：
   * 构建期容器设置 SKIP_DB_ON_BUILD=1，getCurrentUser() 会在 skipDbOnBuild() 处**提前返回 null**，
   * 根本没走到 cookies()；于是 Next 把 / 判定为可静态预渲染（build 产物 /index.html）。
   * 运行期已登录用户请求 / 时 cookies() 真正生效，服务端于是抛
   * `Page changed from static to dynamic at runtime /, reason: cookies`
   * → 首页整页 text/plain "Internal Server Error"（登录后被弹回首页即中招）。
   *
   * connection() 是官方推荐的「按请求渲染」信号（next/server），且**不能放进下面的降级
   * try/catch**：构建期它抛出的静态中断信号一旦被吞掉，Next 仍会把路由判成静态。
   */
  await connection()

  // 动态 import：避免静态导出把 next/headers / prisma 服务端链路打进壳
  const [{ getCurrentUserId }, { getHomeData }] = await Promise.all([
    import('@/lib/current-user'),
    import('@/lib/home/home-data'),
  ])

  let initialData: HomeData | null = null
  try {
    const userId = await getCurrentUserId()
    initialData = await getHomeData(userId)
  } catch (e) {
    // 服务端取数失败时降级：记录真实原因，客户端壳会再试一次 /api/home
    console.error('[home] 服务端取数失败，回退客户端取数:', e)
  }
  return <HomePageClient initialData={initialData} />
}
