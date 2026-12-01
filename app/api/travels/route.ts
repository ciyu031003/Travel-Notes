import { NextRequest, NextResponse } from 'next/server'
import { getPostService } from '@/lib/container'
import { getCurrentUser } from '@/lib/current-user'
import { applyCacheControl } from '@/lib/http-cache'
import { listTravels } from '@/lib/modules/travel/travel.service'
import { resolveTravelDayCount } from './travel-meta'

export const dynamic = 'force-dynamic'

/**
 * 旅行记录列表（面向 /travel 前台地图与列表）。
 *
 * 数据源合并（修复"前台新建旅行不出现在列表"）：
 * - Travel 模型：TravelComposer（Web/移动端新建入口）与后台 /admin/travels 写入的行。
 * - Post(type=travel)：历史数据源（首页 /api/home、数据看板同源）。
 *
 * 历史：v3.1 曾因"Travel 表为空导致地图/统计为 0"整体回退到 Post——但 TravelComposer
 * 写的是 Travel 模型，用户前台新建的旅行从此不再出现在列表（E2E 冒烟抓到）。
 * 现改为双源合并：Travel 行映射为 post 形状排在前面，slug 去重防止同主题重复；
 * Travel 行 id 加固定偏移（1_000_000）避免与 Post 自增 id 撞 React key（跳转链接用 slug，不受影响）。
 */
export async function GET(_request: NextRequest) {
  try {
    const user = await getCurrentUser()
    const userId = user?.id ?? null
    const postService = getPostService()
    const [posts, travels] = await Promise.all([
      postService.getPostsHybrid('travel', userId),
      // username 一并传入：空间成员关系按 (spaceId, username) 与 userId 双键查（P0 修复）
      listTravels(userId, user?.username).catch(() => []),
    ])

    const travelPosts = travels.map((t) => ({
      id: 1_000_000 + t.id,
      slug: t.slug,
      title: t.title,
      date: t.startDate ?? '',
      /**
       * O1：返程日 + 天数（含首尾，同日=1、无结束日回退 1）。
       * 此前接口只给出发日，海报/列表只能显示一个日期、看不出"去了几天"；
       * 天数由 startDate/endDate 直接算（不依赖 TravelDay 行是否已生成，
       * 没有日期时才回退到旅行里"天"的行数）——见 ./travel-meta.ts。
       */
      endDate: t.endDate ?? undefined,
      dayCount: resolveTravelDayCount(t.startDate, t.endDate, t.dayCount),
      description: t.description ?? undefined,
      // cover 已由 listTravels 规范化为封面缩略图/原图 URL（coverMedia 优先，回退 legacy cover 绝对化）
      cover: t.cover ?? undefined,
      // 旅行内回忆照片（缩略图优先），填充旅行地图左侧照片轮播
      images: (t.photos ?? []) as string[],
      videos: [] as unknown[],
      tags: t.tags ?? [],
      location: t.location ?? undefined,
      /**
       * 同行者（AA 参与人来源）。2026-11-26：首页「完成归档 → 账单卡片」这条链路
       * 只能看到付款人，分摊会少算同行者；这里把 companions 一起下发（不额外查库，
       * listTravels 已经是整行取回），客户端按 slug/id 匹配后传给 buildExpenseDeck。
       */
      companions: t.companions ?? null,
      // 票面覆盖（用户调过的出发地/交通方式/车次…），票据夹据此跨设备还原票面
      ticketOverride: t.ticketOverride ?? null,
      confirmed: Boolean(t.confirmedAt),
      type: 'travel',
      published: true,
    }))
    const travelSlugs = new Set(travelPosts.map((p) => p.slug).filter(Boolean))
    const merged = [...travelPosts, ...posts.filter((p: { slug?: string }) => !travelSlugs.has(p.slug || ''))]

    const res = NextResponse.json({ posts: merged })
    return applyCacheControl(res, 'user', !!userId)
  } catch (error) {
    console.error('[GET /api/travels]', error)
    return NextResponse.json({ error: '获取旅行记录失败' }, { status: 500 })
  }
}
