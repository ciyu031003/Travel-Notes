import { prisma } from '../db'
import { scopedWhere } from '../visibility'
import { skipDbOnBuild } from '../db-guard'

export interface MomentRecord {
  id: number
  content: string
  tags: string[] | null
  createdAt: string
  updatedAt: string
  userId: number | null
  isPublic: boolean
  /** 绑定的空间（2026-12-01）；null = 未绑定 */
  spaceId: number | null
  spaceName: string | null
  /** 可见的留言数（列表/详情共用，避免前端再打一次请求） */
  commentCount: number
  /** 点赞数（复用既有 Like 体系，targetType='moment'） */
  likeCount: number
}

export interface MomentCommentRecord {
  id: number
  momentId: number
  userId: number | null
  username: string
  content: string
  createdAt: string
}

export interface MomentRepository {
  create(content: string, tags: string[] | null, userId?: number | null, isPublic?: boolean, spaceId?: number | null): Promise<{ id: number }>
  list(page: number, pageSize: number, userId?: number | null): Promise<{ data: MomentRecord[]; total: number; hasMore: boolean }>
  findById(id: number, userId?: number | null): Promise<MomentRecord | null>
  delete(id: number): Promise<void>
  count(userId?: number | null): Promise<number>
  /** 当前用户 ACTIVE 成员的空间 id 列表（空间可见性判定用） */
  listMemberSpaceIds(userId: number): Promise<number[]>
  listComments(momentId: number): Promise<MomentCommentRecord[]>
  addComment(momentId: number, userId: number | null, username: string, content: string): Promise<{ id: number }>
}

/**
 * 碎碎念可见性（2026-12-01）：
 *  · 公开（isPublic）→ 所有人（含游客）可见；
 *  · 本人 → 可见；
 *  · 绑定空间 → **该空间 ACTIVE 成员**可见（跨用户）。
 * 其余（未公开、非本人、非成员）不可见。
 * 导出成纯函数便于单测；调用方保证 spaceIds 只含当前用户真实成员的空间。
 */
export function momentVisibilityWhere(userId?: number | null, spaceIds: number[] = []): Record<string, unknown> {
  if (userId === undefined) return {}
  if (!userId) return { isPublic: true }
  const or: Record<string, unknown>[] = [{ userId }, { isPublic: true }]
  if (spaceIds.length > 0) or.push({ spaceId: { in: spaceIds } })
  return { OR: or }
}

function parseTags(raw: string | null): string[] | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.map(String) : null
  } catch {
    return raw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
  }
}

function toIso(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value)
}

type MomentRow = {
  id: number
  content: string
  tags: string | null
  userId: number | null
  isPublic: boolean
  spaceId: number | null
  createdAt: Date | string
  updatedAt: Date | string
  space?: { name: string } | null
}

function mapRow(r: MomentRow): MomentRecord {
  return {
    id: r.id,
    content: r.content,
    tags: parseTags(r.tags),
    createdAt: toIso(r.createdAt),
    updatedAt: toIso(r.updatedAt),
    userId: r.userId ?? null,
    isPublic: !!r.isPublic,
    spaceId: r.spaceId ?? null,
    spaceName: r.space?.name ?? null,
    commentCount: 0,
    likeCount: 0,
  }
}

/** 批量补齐留言数 / 点赞数（避免 N+1） */
async function attachCounts(rows: MomentRecord[]): Promise<MomentRecord[]> {
  if (rows.length === 0) return rows
  const ids = rows.map((r) => r.id)
  const [comments, likes] = await Promise.all([
    prisma.momentComment.groupBy({
      by: ['momentId'],
      where: { momentId: { in: ids }, status: 'VISIBLE' },
      _count: { _all: true },
    }),
    prisma.like.groupBy({
      by: ['targetId'],
      where: { targetType: 'moment', targetId: { in: ids.map(String) } },
      _count: { _all: true },
    }),
  ])
  const commentMap = new Map(comments.map((c) => [c.momentId, c._count._all]))
  const likeMap = new Map(likes.map((l) => [Number(l.targetId), l._count._all]))
  return rows.map((r) => ({
    ...r,
    commentCount: commentMap.get(r.id) ?? 0,
    likeCount: likeMap.get(r.id) ?? 0,
  }))
}

export class PrismaMomentRepository implements MomentRepository {
  async create(
    content: string,
    tags: string[] | null,
    userId?: number | null,
    isPublic?: boolean,
    spaceId?: number | null,
  ): Promise<{ id: number }> {
    if (skipDbOnBuild()) return { id: 0 }
    const result = await prisma.moment.create({
      data: {
        content,
        tags: tags && tags.length > 0 ? JSON.stringify(tags) : null,
        userId: userId ?? null,
        isPublic: isPublic ?? false,
        spaceId: spaceId ?? null,
      },
    })
    return { id: result.id }
  }

  async listMemberSpaceIds(userId?: number | null): Promise<number[]> {
    if (!userId) return []
    const rows = await prisma.spaceMember.findMany({
      where: { userId, status: 'ACTIVE' },
      select: { spaceId: true },
      orderBy: { spaceId: 'asc' },
    })
    return rows.map((r) => r.spaceId)
  }

  async list(page: number, pageSize: number, userId?: number | null): Promise<{ data: MomentRecord[]; total: number; hasMore: boolean }> {
    if (skipDbOnBuild()) return { data: [], total: 0, hasMore: false }
    const spaceIds = userId ? await this.listMemberSpaceIds(userId) : []
    const where = momentVisibilityWhere(userId, spaceIds) as any
    const [rows, total] = await Promise.all([
      prisma.moment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { space: { select: { name: true } } },
      }),
      prisma.moment.count({ where }),
    ])

    return {
      data: await attachCounts(rows.map(mapRow)),
      total,
      hasMore: page * pageSize < total,
    }
  }

  async findById(id: number, userId?: number | null): Promise<MomentRecord | null> {
    const spaceIds = userId ? await this.listMemberSpaceIds(userId) : []
    const r = await prisma.moment.findFirst({
      where: { ...(momentVisibilityWhere(userId, spaceIds) as any), id },
      include: { space: { select: { name: true } } },
    })
    if (!r) return null
    const [withCounts] = await attachCounts([mapRow(r)])
    return withCounts
  }

  async delete(id: number): Promise<void> {
    await prisma.moment.delete({ where: { id } })
  }

  async count(userId?: number | null): Promise<number> {
    if (skipDbOnBuild()) return 0
    return prisma.moment.count({ where: scopedWhere(userId) as any })
  }

  async listComments(momentId: number): Promise<MomentCommentRecord[]> {
    if (skipDbOnBuild()) return []
    const rows = await prisma.momentComment.findMany({
      where: { momentId, status: 'VISIBLE' },
      orderBy: { createdAt: 'asc' },
      take: 200,
    })
    return rows.map((r) => ({
      id: r.id,
      momentId: r.momentId,
      userId: r.userId ?? null,
      username: r.username,
      content: r.content,
      createdAt: toIso(r.createdAt),
    }))
  }

  async addComment(momentId: number, userId: number | null, username: string, content: string): Promise<{ id: number }> {
    const row = await prisma.momentComment.create({
      data: { momentId, userId, username, content },
    })
    return { id: row.id }
  }
}

export const prismaMomentRepository = new PrismaMomentRepository()
