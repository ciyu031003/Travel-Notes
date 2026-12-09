/**
 * Space 旅行计划 API schema（S3）。
 *
 * 与 `space.ts` 同风格：zod 负责格式与基础范围，业务校验（成员角色、
 * 日期先后、slug 唯一）仍在 service 层，避免两处规则漂移。
 */
import { z } from 'zod'
import { NullableDateStringSchema, IdSchema } from './common'
import { PlanEngineInputSchema } from './space-plan-item'

export const PlanStatusSchema = z.enum(['PLANNING', 'CONFIRMED', 'ONGOING', 'DONE'], { message: '计划状态不合法' })

/** 计划可见性：PRIVATE 仅自己 / SPACE 空间成员 / PUBLIC 公开（会进入同城计划推荐库） */
export const PlanVisibilitySchema = z.enum(['PRIVATE', 'SPACE', 'PUBLIC'], { message: '可见性不合法' })

export const PlanTaskKindSchema = z.enum(['TODO', 'PACK', 'PLACE'], { message: '清单类型不合法' })

/** 预算：允许 null / 空串（= 不填），字符串数字按数字解析 */
const BudgetSchema = z.preprocess(
  (v) => {
    if (v === null || v === '') return null
    if (typeof v === 'string') {
      const n = Number(v)
      return Number.isFinite(n) ? n : v
    }
    return v
  },
  z
    .number({ message: '预算需为数字' })
    .min(0, '预算不能为负数')
    .max(100_000_000, '预算数值过大')
    .nullable(),
)

export const PlanTaskSchema = z.object({
  id: z.string().trim().max(64, '清单项 id 过长').optional(),
  text: z
    .string({ message: '清单内容不能为空' })
    .trim()
    .min(1, '清单内容不能为空')
    .max(120, '清单项最多 120 个字符'),
  kind: PlanTaskKindSchema.catch('TODO'),
  done: z.boolean().catch(false),
  doneBy: z.string().max(255).nullable().optional(),
  doneAt: z.string().max(40).nullable().optional(),
})

export const PlanTasksSchema = z.array(PlanTaskSchema).max(100, '清单最多 100 项')

/** POST /api/spaces/[id]/plans */
export const CreateSpacePlanSchema = z.object({
  title: z
    .string({ message: '计划标题不能为空' })
    .trim()
    .min(1, '计划标题不能为空')
    .max(200, '计划标题最多 200 个字符'),
  destination: z.string().trim().max(200, '目的地最多 200 个字符').nullable().optional(),
  startDate: NullableDateStringSchema.optional(),
  endDate: NullableDateStringSchema.optional(),
  budget: BudgetSchema.optional(),
  note: z.string().max(5000, '备注最多 5000 个字符').nullable().optional(),
  status: PlanStatusSchema.optional(),
  visibility: PlanVisibilitySchema.optional(),
  /** 出发提醒开关（默认开） */
  remindersEnabled: z.boolean().optional(),
  /** 来自「一键导入」的源计划 id（创建成功后给源计划 importedCount +1） */
  importedFromPlanId: z.coerce.number().int().positive().optional().nullable(),
  /** 来自「一键导入」的旅行圈公开旅行 id（来源追溯 + 旅行作者计数） */
  importedFromTravelId: z.coerce.number().int().positive().optional().nullable(),
  importedFromTitle: z.string().trim().max(200, '来源标题最多 200 个字符').optional().nullable(),
  tasks: PlanTasksSchema.optional(),
  // P1a 规划引擎输入：给了起止日期时服务端据此生成天/块骨架
  ...PlanEngineInputSchema,
})

/** PATCH /api/spaces/[id]/plans/[planId]：任意子集；或单条勾选 toggleTask；或带 version 做乐观锁 */
export const UpdateSpacePlanSchema = CreateSpacePlanSchema.partial().extend({
  toggleTask: z
    .object({
      id: z.string().trim().min(1, '缺少清单项 id'),
      done: z.boolean().optional(),
    })
    .optional(),
  /** 计划级乐观锁：带上当前 version；不匹配 → 409 + 当前行 */
  version: z.coerce.number({ message: 'version 不合法' }).int('version 不合法').min(0, 'version 不合法').optional(),
  /** 计划封面媒体 id（P2 接入） */
  coverMediaId: IdSchema.nullable().optional(),
  /** 引擎输入与元信息（一般由创建时写入，PATCH 可整体替换） */
  planMeta: z.record(z.string(), z.unknown()).nullable().optional(),
})
