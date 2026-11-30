/**
 * 计划块级照片上传（P2 遗留收尾）。
 *
 * 背景：PlanItemEditor 原先只能从 /api/memories/media-candidates「挑已有照片」，
 * 想给某个行程块加一张新照片必须先绕去相册上传。这里补上传入口，
 * 复用**同一条**图片管线（不另写一份，避免校验/变体/可见性三件事各自漂移）：
 *   校验并净化图片（Magic Number + 重编码去 EXIF）→ 落存储 → 建 Media + 三种变体。
 *
 * 与 memories 上传的差别只有「归属」：
 *   · 不挂 memoryId（照片挂在计划块上，通过 SpacePlanItemMedia 关联）；
 *   · Media.spaceId = 当前空间，visibility = SPACE（空间成员可见，不进旅行圈）。
 *
 * 上限：单文件 12MB（接口约定）；共享校验管线另有 10MB 解码上限，
 * 因此 10–12MB 的图先等比缩到长边 4096 再进管线，而不是直接拒绝。
 */
import { randomUUID } from 'crypto'
import sharp from 'sharp'
import { prisma } from '../../db'
import { MAX_IMAGE_SIZE, validateAndSanitizeImage } from '../../infrastructure/media-validation'
import { generateMediaVariants } from '../../infrastructure/media-variants'
import { getStorageService } from '../../infrastructure/storage'
import { mediaPublicUrl } from '../album/album.service'
import { requireSpaceRole } from './permissions'
import { PlanValidationError, SpacePlanNotFoundError } from './space-plan-errors'

/** 单文件上限（与空间背景图一致） */
export const PLAN_MEDIA_MAX_BYTES = 12 * 1024 * 1024
/** 单次最多几张（与块级照片上限 9 一致） */
export const PLAN_MEDIA_MAX_FILES = 9

export interface PlanMediaUploadItem {
  mediaId: number
  url: string
  width: number | null
  height: number | null
}

export interface PlanMediaUploadResult {
  /** 成功入库的照片（顺序与上传顺序一致） */
  media: PlanMediaUploadItem[]
  /** 逐张失败的原因（不中断整批；全部失败时路由转 400） */
  failed: string[]
}

export interface PlanMediaActor {
  username: string
  userId?: number | null
}

function extOf(mimeType: string): string {
  if (mimeType.includes('png')) return 'png'
  if (mimeType.includes('webp')) return 'webp'
  return 'jpg'
}

/**
 * 超过共享管线解码上限、但仍在 12MB 内的图：先等比缩到长边 4096 再交回管线。
 * 缩放失败不在这里吞掉 —— 交由调用方按「这一张失败」处理。
 */
async function shrinkForPipeline(buffer: Buffer): Promise<Buffer> {
  if (buffer.length <= MAX_IMAGE_SIZE) return buffer
  return sharp(buffer)
    .rotate()
    .resize({ width: 4096, height: 4096, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 86 })
    .toBuffer()
}

/**
 * 给某个计划上传块级照片（OWNER/MEMBER）。
 * 只负责「落 Media」，不直接挂到块上 —— 关联由 PATCH /items/[itemId] 的 mediaIds 完成，
 * 这样「先传几张、再从网格里挑」和「传完立刻挂上」是同一套数据路径。
 */
export async function uploadPlanItemMedia(
  actor: PlanMediaActor,
  spaceId: number,
  planId: number,
  files: File[],
): Promise<PlanMediaUploadResult> {
  await requireSpaceRole(actor.username, spaceId, ['OWNER', 'MEMBER'])

  const plan = await prisma.spaceTravelPlan.findUnique({
    where: { id: planId },
    select: { spaceId: true },
  })
  // 跨空间访问按「不存在」处理（IDOR 防护）
  if (!plan || plan.spaceId !== spaceId) throw new SpacePlanNotFoundError()

  if (files.length === 0) throw new PlanValidationError('没有收到图片')
  if (files.length > PLAN_MEDIA_MAX_FILES) {
    throw new PlanValidationError(`单次最多 ${PLAN_MEDIA_MAX_FILES} 张照片`)
  }

  const storage = getStorageService()
  const media: PlanMediaUploadItem[] = []
  const failed: string[] = []

  for (const file of files) {
    try {
      if (!file.type.startsWith('image/')) throw new Error('仅支持图片文件')
      if (file.size === 0) throw new Error('图片是空文件')
      if (file.size > PLAN_MEDIA_MAX_BYTES) {
        throw new Error(`图片不能超过 ${Math.round(PLAN_MEDIA_MAX_BYTES / 1024 / 1024)}MB`)
      }

      const raw = Buffer.from(await file.arrayBuffer())
      const safe = await validateAndSanitizeImage(await shrinkForPipeline(raw), file.type)
      const key = `plans/${planId}/${Date.now()}-${randomUUID().slice(0, 8)}.${extOf(safe.mimeType)}`
      const stored = await storage.upload(safe.buffer, key, safe.mimeType)

      const row = await prisma.media.create({
        data: {
          type: 'IMAGE',
          storageKey: key,
          mimeType: safe.mimeType,
          size: stored.size,
          width: safe.width,
          height: safe.height,
          visibility: 'SPACE',
          userId: actor.userId ?? null,
          spaceId,
        },
        select: { id: true },
      })

      // 变体（THUMBNAIL/PREVIEW/BLUR）：列表/网格用；失败不阻断（访问时按需生成）
      try {
        const variants = await generateMediaVariants(safe.buffer)
        for (const variant of variants) {
          const variantKey = key.replace(/\.[a-z0-9]+$/i, '-' + variant.variant.toLowerCase() + '.jpg')
          await storage.upload(variant.buffer, variantKey, variant.mimeType)
          await prisma.mediaVariant.create({
            data: {
              mediaId: row.id,
              variant: variant.variant as never,
              storageKey: variantKey,
              width: variant.width,
              height: variant.height,
              size: variant.size,
              mimeType: variant.mimeType,
            },
          })
        }
      } catch (error) {
        console.error('[plan-media] 变体生成失败:', (error as Error)?.message || error)
      }

      media.push({ mediaId: row.id, url: mediaPublicUrl(key), width: safe.width, height: safe.height })
    } catch (error) {
      failed.push((error as Error)?.message || '上传失败')
    }
  }

  if (media.length === 0) {
    throw new PlanValidationError(failed[0] || '图片上传失败')
  }
  return { media, failed }
}
