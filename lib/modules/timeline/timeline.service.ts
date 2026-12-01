/**
 * Timeline：把旅行记录与回忆按年份聚合，形成"我们的时间线"。
 * 数据来源（自动合并、按日期排序、按 slug 去重）：
 *  1. 旧版旅行记录 Post（type='travel'，含已上传的游记与其日期）
 *  2. 新版旅行 Travel（startDate）
 *  3. 回忆 Memory（happenedAt）
 *  4. 统一时间线条目 TimelineItem（若有）
 */
import { prisma } from '../../db'
import { scopedWhere } from '../../visibility'
import { skipDbOnBuild } from '../../db-guard'
import { storageKeyToUrl } from '../../media-url'

export interface TimelineEntry {
  id: number
  type: 'travel' | 'memory'
  title: string
  date: string
  description?: string
  location?: string | null
  slug?: string
  cover?: string | null
  travelTitle?: string
  mood?: string | null
  /**
   * 以下字段只服务 Web 端「悬挂式时间线」卡片（移动端不渲染）：
   * 卡片要展示「相册首页的图片 + 标题 + 旅行标题 + 天数/照片数」，
   * 这些信息分散在 Travel / Album / AlbumMedia / TravelDay，这里一次性聚合好。
   * 全部可空：老数据没有相册/日期时卡片走无图版式。
   */
  /** 封面来源：Travel.cover 为空时回退 coverMedia/相册首图（storageKey → 公开 URL） */
  albumCover?: string | null
  /** 相册名（没有相册时不填） */
  albumTitle?: string | null
  /** 相册照片数 */
  photoCount?: number
  /** 行程天数（startDate~endDate，含首尾；无结束日期时按 1 天） */
  dayCount?: number
  /** 结束日期（ISO），卡片上显示「06.04 – 06.10」 */
  endDate?: string | null
}

export interface TimelineYear {
  year: number
  entries: TimelineEntry[]
}

function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null
  const d = value instanceof Date ? value : new Date(value)
  return isNaN(d.getTime()) ? null : d
}

/** Post 旧表 id 与 Travel 新表 id 可能重复，用负数偏移避免 React key 冲突 */
const POST_ID_OFFSET = -1000000

export async function getTimeline(userId?: number | null): Promise<TimelineYear[]> {
  if (skipDbOnBuild()) return []

  const [items, travels, posts, memories] = await Promise.all([
    prisma.timelineItem
      .findMany({
        where: userId ? { userId } : {},
        orderBy: { happenedAt: 'asc' },
        take: 500,
      })
      .catch(() => []),
    prisma.travel.findMany({
      where: { ...scopedWhere(userId, 'ownerId'), visibility: { in: ['SPACE', 'PUBLIC'] } } as any,
      // location / endDate 供 Web 卡片展示「地点 · 天数」；coverMediaId 供封面回退
      select: {
        id: true,
        title: true,
        slug: true,
        startDate: true,
        endDate: true,
        description: true,
        cover: true,
        location: true,
        coverMediaId: true,
        coverMedia: { select: { storageKey: true } },
      },
      orderBy: { startDate: 'asc' },
      take: 500,
    }),
    prisma.post.findMany({
      where: { ...scopedWhere(userId), type: 'travel', published: true } as any,
      select: { id: true, title: true, slug: true, date: true, summary: true, location: true, cover: true },
      orderBy: { date: 'asc' },
      take: 500,
    }),
    prisma.memory.findMany({
      where: userId
        ? { OR: [{ createdById: userId }, { visibility: 'PUBLIC' }] }
        : { visibility: 'PUBLIC' },
      select: {
        id: true,
        title: true,
        happenedAt: true,
        content: true,
        mood: true,
        location: { select: { name: true } },
        travel: { select: { title: true } },
      },
      orderBy: { happenedAt: 'asc' },
      take: 500,
    }),
  ])

  // 新版 Travel 优先：Post 中与 Travel slug 相同的记录视为同一段旅行，去重
  const travelSlugs = new Set(travels.map((t) => t.slug))

  /**
   * Web 卡片素材：一次批量查「这些旅行的相册 + 相册首图 + 照片数」。
   * 单条查询（Album 有 travelId 索引），失败时降级为空 Map —— 时间线不能因为
   * 相册数据缺失整体 500，卡片回退到 Travel.cover / 无图版式。
   */
  interface AlbumCardRow {
    travelId: number | null
    title: string
    coverMedia: { storageKey: string } | null
    items: { media: { storageKey: string } }[]
    _count: { items: number }
  }
  const albumByTravel = new Map<number, { title: string; cover: string | null; photoCount: number }>()
  const travelIds = travels.map((t) => t.id)
  if (travelIds.length > 0) {
    const albums: AlbumCardRow[] = await prisma.album
      .findMany({
        where: { travelId: { in: travelIds } },
        // 多相册时固定取最早创建的那一本（Album 没有 travelId 唯一约束）
        orderBy: { id: 'asc' },
        select: {
          travelId: true,
          title: true,
          coverMedia: { select: { storageKey: true } },
          items: {
            orderBy: { sortOrder: 'asc' },
            take: 1,
            select: { media: { select: { storageKey: true } } },
          },
          _count: { select: { items: true } },
        },
      })
      .catch((): AlbumCardRow[] => [])
    for (const album of albums) {
      if (!album.travelId || albumByTravel.has(album.travelId)) continue
      const cover =
        storageKeyToUrl(album.coverMedia?.storageKey) ??
        storageKeyToUrl(album.items?.[0]?.media?.storageKey) ??
        null
      albumByTravel.set(album.travelId, {
        title: album.title,
        cover,
        photoCount: album._count?.items ?? 0,
      })
    }
  }

  const grouped = new Map<number, TimelineEntry[]>()

  /**
   * 去重：TimelineItem 与 Memory 是两套来源，同一条回忆可能同时出现在两边（实测 memory #1/#2 各出现两次），
   * 桌面端 React 会报 duplicate key、移动端也会看到重复卡。按「类型 + 业务 id」去重，保留先到的那条（TimelineItem 优先）。
   */
  const seenEntries = new Set<string>()
  const push = (date: Date, entry: TimelineEntry) => {
    const dedupeKey = entry.type + ':' + entry.id
    if (seenEntries.has(dedupeKey)) return
    seenEntries.add(dedupeKey)
    const year = date.getFullYear()
    if (!grouped.has(year)) grouped.set(year, [])
    grouped.get(year)!.push(entry)
  }

  // 1. 统一时间线条目（TRIP → 旅行，其余 → 回忆）
  for (const item of items) {
    const date = toDate(item.happenedAt)
    if (!date) continue
    push(date, {
      id: item.id,
      type: item.type === 'TRIP' ? 'travel' : 'memory',
      title: item.title,
      date: date.toISOString(),
      description: item.description || undefined,
    })
  }

  // 2. 新版旅行 Travel（按 startDate 自动排序）
  for (const t of travels) {
    const date = toDate(t.startDate)
    if (!date) continue
    const end = toDate(t.endDate)
    const album = albumByTravel.get(t.id)
    const cover =
      t.cover ||
      storageKeyToUrl(t.coverMedia?.storageKey) ||
      album?.cover ||
      null
    // 天数按「含首尾」计算；没有结束日期时按 1 天（当天往返）
    const dayCount = end ? Math.max(1, Math.round((end.getTime() - date.getTime()) / 86_400_000) + 1) : 1
    push(date, {
      id: t.id,
      type: 'travel',
      title: t.title,
      date: date.toISOString(),
      description: t.description || undefined,
      location: t.location,
      slug: t.slug,
      cover,
      albumCover: album?.cover ?? null,
      albumTitle: album?.title ?? null,
      photoCount: album?.photoCount ?? 0,
      dayCount,
      endDate: end ? end.toISOString() : null,
    })
  }

  // 3. 旧版旅行记录 Post（生产库的 4 篇游记在此；按 date 自动排序）
  for (const p of posts) {
    if (p.slug && travelSlugs.has(p.slug)) continue // 已在 Travel 中展示
    const date = toDate(p.date)
    if (!date) continue
    push(date, {
      id: p.id + POST_ID_OFFSET,
      type: 'travel',
      title: p.title,
      date: date.toISOString(),
      description: p.summary || undefined,
      location: p.location,
      slug: p.slug,
      cover: p.cover,
    })
  }

  // 4. 回忆 Memory（happenedAt）
  for (const m of memories) {
    const date = toDate(m.happenedAt)
    if (!date) continue
    push(date, {
      id: m.id,
      type: 'memory',
      title: m.title,
      date: date.toISOString(),
      description: m.content ? m.content.slice(0, 200) : undefined,
      location: m.location?.name ?? null,
      mood: m.mood ?? null,
      travelTitle: m.travel?.title,
    })
  }

  // 年份倒序，同年份内按日期正序（旅程先后）
  return Array.from(grouped.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([year, entries]) => ({
      year,
      entries: entries.sort((a, b) => a.date.localeCompare(b.date)),
    }))
}