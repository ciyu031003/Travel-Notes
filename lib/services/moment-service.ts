import { MomentRepository, MomentRecord, MomentCommentRecord } from '../repositories/moment-repository'
import { CacheService } from '../infrastructure/cache'
import { checkContent } from '../modules/content/policy'
import { recordSyncTombstone } from '../api/sync-tombstone'

export type MomentDTO = MomentRecord

export interface MomentPage {
  data: MomentDTO[]
  total: number
  page: number
  pageSize: number
  hasMore: boolean
}

/** 留言长度上限（与碎碎念正文 2000 区分：留言更短，避免变成第二篇正文） */
const COMMENT_MAX_LENGTH = 500

export class MomentService {
  private readonly CACHE_TTL = 120

  constructor(
    private readonly momentRepo: MomentRepository,
    private readonly cache: CacheService,
  ) {}

  async getMoments(page: number = 1, pageSize: number = 20, userId?: number | null): Promise<MomentPage> {
    const cacheKey = `moments:${page}:${pageSize}:u${userId ?? 'anon'}`
    const cached = await this.cache.get<MomentPage>(cacheKey)
    if (cached) return cached

    const result = await this.momentRepo.list(page, pageSize, userId)
    const pageData: MomentPage = {
      data: result.data,
      total: result.total,
      page,
      pageSize,
      hasMore: result.hasMore,
    }
    await this.cache.set(cacheKey, pageData, this.CACHE_TTL, ['moments'])
    return pageData
  }

  async getRecentMoments(limit: number = 10, userId?: number | null): Promise<MomentDTO[]> {
    const cacheKey = `moments:recent:${limit}:u${userId ?? 'anon'}`
    const cached = await this.cache.get<MomentDTO[]>(cacheKey)
    if (cached) return cached

    const result = await this.momentRepo.list(1, limit, userId)
    await this.cache.set(cacheKey, result.data, this.CACHE_TTL, ['moments'])
    return result.data
  }

  /** 详情：可见性由 repository 统一判定（公开 / 本人 / 同空间成员），不可见返回 null */
  async getMomentDetail(id: number, userId?: number | null): Promise<MomentDTO | null> {
    if (!Number.isFinite(id) || id <= 0) return null
    return this.momentRepo.findById(id, userId)
  }

  async listComments(momentId: number, userId?: number | null): Promise<MomentCommentRecord[] | null> {
    const moment = await this.momentRepo.findById(momentId, userId)
    if (!moment) return null
    return this.momentRepo.listComments(momentId)
  }

  /**
   * 留言：只有「可见这条碎碎念」的登录用户能留言（公开内容任何登录用户可互动；
   * 空间内容仅该空间成员）。内容策略与正文一致（敏感词/外链限制）。
   */
  async addComment(
    momentId: number,
    userId: number | null,
    username: string,
    content: string,
  ): Promise<{ id: number }> {
    if (!userId) throw new Error('请先登录')
    const moment = await this.momentRepo.findById(momentId, userId)
    if (!moment) throw new Error('碎碎念不存在或无权查看')
    const trimmed = content.trim()
    const check = checkContent(trimmed, { maxLength: COMMENT_MAX_LENGTH, maxLinks: 0 })
    if (!check.ok) throw new Error(check.reason || '留言内容不合法')
    const result = await this.momentRepo.addComment(momentId, userId, username, trimmed)
    await this.invalidateCache()
    return result
  }

  /** 发布时未指定空间 → 默认绑定当前用户最早加入的空间（无空间则不绑定） */
  async getDefaultSpaceId(userId?: number | null): Promise<number | null> {
    if (!userId) return null
    const ids = await this.momentRepo.listMemberSpaceIds(userId)
    return ids[0] ?? null
  }

  async createMoment(
    content: string,
    tags: string[] | null,
    userId?: number | null,
    isPublic?: boolean,
    spaceId?: number | null,
  ): Promise<{ id: number }> {
    const trimmed = content.trim()
    // v3.1 M3-B3：统一内容策略（长度/敏感词/外链限制）
    const check = checkContent(trimmed, { maxLength: 2000, maxLinks: 0 })
    if (!check.ok) {
      throw new Error(check.reason || '内容不合法')
    }
    // 空间归属校验：只能发布到自己 ACTIVE 成员的空间（防越权把内容塞进别人的空间）
    let resolvedSpaceId: number | null = null
    if (spaceId != null) {
      const ids = userId ? await this.momentRepo.listMemberSpaceIds(userId) : []
      if (!ids.includes(spaceId)) throw new Error('无权在该空间发布碎碎念')
      resolvedSpaceId = spaceId
    }
    const result = await this.momentRepo.create(trimmed, tags, userId, isPublic, resolvedSpaceId)
    await this.invalidateCache()
    return result
  }

  async deleteMoment(id: number, userId?: number | null): Promise<void> {
    const existing = await this.momentRepo.findById(id, userId)
    if (!existing) {
      throw new Error('记录不存在')
    }
    await this.momentRepo.delete(id)
    // B4：删除墓碑（best-effort）—— 供 GET /api/sync/changes 下发，客户端删本地行
    await recordSyncTombstone('Moment', id, userId ?? null)
    await this.invalidateCache()
  }

  private async invalidateCache(): Promise<void> {
    await this.cache.deleteByTag('moments')
  }
}
