import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { requireAuth } from '@/lib/auth-middleware'
import { getSiteService } from '@/lib/container'
import { generateAlbumToken, ALBUM_COOKIE } from '@/lib/album-auth'
import { rateLimitShared, checkLoginLockShared, recordLoginFailureShared, clearLoginFailuresShared } from '@/lib/infrastructure/rate-limit-factory'
import { getClientIp, isAppClientRequest } from '@/lib/request-utils'
import { z } from 'zod'
import { ApiError, errorResponse } from '@/lib/api-response'
import { getRequestId } from '@/lib/api/handler'

/** 相册解锁 body：日期口令（长度上限）或显式 skip；两者至少一个 */
const AlbumUnlockSchema = z
  .object({
    date: z.string().max(64, '日期格式不合法').optional(),
    skip: z.boolean().optional(),
  })
  .refine((v) => (typeof v.date === 'string' && v.date.trim().length > 0) || v.skip === true, {
    message: '请输入日期',
  })

/**
 * 相册口令解锁（P0-5：补限流 + 失败指数退避）。
 *
 * 为什么必须补：口令来源是「纪念日日期」（低熵，常见日期几千种），而这条路由此前
 * 全文件无任何限流 —— 匿名在线枚举即可解锁相册。现在三层防护：
 *  ① IP 维度：15 分钟 10 次；
 *  ② 全局维度：15 分钟 30 次（挡住换 IP 的分布式爆破；单实例内存计数，多副本需切 Redis）；
 *  ③ 失败退避：key = album:<ip>，base 60s 指数翻倍、最长 30 分钟，成功即清零。
 *
 * 2026-12-01 修复「相册锁打不开」（真机反馈：设置好纪念日后进相册一直提示失败）：
 *  · ③ 的退避锁此前在**校验口令之前**判断 —— 用户只要输错过一次（例如把纪念日
 *    记错、或输入的是本地日历日而库里的记录是 UTC 时间戳），接下来即使输对，也会被
 *    「失败次数过多」429 挡住 60s～30min，且每再错一次翻倍，看起来就是「永远打不开」。
 *    现在先校验口令：**口令正确时永远放行并清零失败计数**，只有错误尝试才走 ③ 的
 *    退避锁（错误尝试在锁定期内直接 429，不消耗额外尝试）。
 *  · 兜底口令（账号未设置 anniversaryStart 时取最早一条纪念日记录）此前用
 *    date.toISOString().slice(0,10) —— 那是 UTC 日期。记录若是按本地日历日写入
 *    （2023-05-20 00:00 +08:00 = 2023-05-19T16:00Z），口令就变成「前一天」，
 *    而纪念日管理 / 纪念日卡片显示的是 2023-05-20，用户按看到的日期输入必然失败。
 *    现在按**本地日历日**取口令，同时兼容旧的 UTC 日期，两种写法都能进。
 */
const IP_WINDOW_MS = 15 * 60 * 1000
const IP_LIMIT = 10
const GLOBAL_WINDOW_MS = 15 * 60 * 1000
const GLOBAL_LIMIT = 30

// 与登录一致：连续失败后指数退避（记录次数本身即上锁，间隔 60s 起翻倍）
const LOCK_MAX_FAILURES = 5
const LOCK_BASE_MS = 60 * 1000
const LOCK_MAX_MS = 30 * 60 * 1000

/** 相册令牌有效期：一年（用户解锁一次后长期可看） */
const ALBUM_TOKEN_MAX_AGE = 60 * 60 * 24 * 365

function albumLockKey(ip: string | null): string {
  return 'album:' + (ip || 'unknown')
}

/** 把任意日期串/Date 归一成可比较的 YYYY-MM-DD（输入侧） */
function normalizeInputDate(s: string): string {
  return s
    .replace(/[./年]/g, '-')
    .replace(/[月]/g, '-')
    .replace(/日/g, '')
    .trim()
}

/** 只在「年月日」维度比较：2023-05-20 / 2023/05/20 / 2023年05月20日 / 20230520 等价 */
function sameCalendarDate(input: string, expected: string): boolean {
  if (!input || !expected) return false
  const a = normalizeInputDate(input)
  const b = normalizeInputDate(expected)
  if (a === b) return true
  const digitsA = a.replace(/\D/g, '')
  const digitsB = b.replace(/\D/g, '')
  return digitsA.length > 0 && digitsA === digitsB
}

/**
 * 服务端「本地日历日」：纪念日记录是按用户当地日历日写入的（00:00 +08:00 存成
 * 前一天 16:00Z），必须按本地时区取日期，不能直接 toISOString()。
 */
function toLocalCalendarDate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * 相册令牌 Cookie。
 * Web（同源 https/http）：SameSite=Lax 即可；
 * App（Capacitor 本地壳，跨源）：必须 SameSite=None + Secure，否则 WebView 直接丢弃
 * Set-Cookie —— 表现为「弹窗提示解锁成功，进相册仍是锁屏」。
 */
function albumCookieOptions(request: Request) {
  const isApp = isAppClientRequest(request as any)
  return {
    path: '/',
    maxAge: ALBUM_TOKEN_MAX_AGE,
    httpOnly: true,
    sameSite: (isApp ? 'none' : 'lax') as 'none' | 'lax',
    secure: isApp,
  }
}

/** 统一 429：带 retryAfterSeconds 与 Retry-After 头，客户端可据此倒计时 */
function tooManyRequests(retryAfterSeconds: number, error = '尝试过于频繁，请稍后再试') {
  return NextResponse.json(
    { success: false, error, retryAfterSeconds },
    { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } },
  )
}

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request)

    // ① IP 维度窗口限流
    const ipLimit = await rateLimitShared({ prefix: 'album:ip', key: ip || 'unknown', limit: IP_LIMIT, windowMs: IP_WINDOW_MS })
    if (!ipLimit.ok) return tooManyRequests(ipLimit.retryAfterSeconds)

    // ② 全局维度（低熵口令必须防换 IP 的分布式爆破）
    const globalLimit = await rateLimitShared({ prefix: 'album:global', key: 'all', limit: GLOBAL_LIMIT, windowMs: GLOBAL_WINDOW_MS })
    if (!globalLimit.ok) return tooManyRequests(globalLimit.retryAfterSeconds)

    // P1-17：body 用 zod（date 长度上限 / skip 布尔；两者至少一个）
    const parsedBody = AlbumUnlockSchema.safeParse(await request.json().catch(() => null))
    if (!parsedBody.success) {
      return errorResponse(
        new ApiError('VALIDATION_ERROR', parsedBody.error.issues[0]?.message || '请输入日期', 400),
        getRequestId(request),
      )
    }
    const inputDate = (parsedBody.data.date || '').trim()
    /** 「没有纪念日？直接进入相册」不是口令尝试：不参与失败计数（否则点几次就被锁死） */
    const isSkipAttempt = !inputDate && parsedBody.data.skip === true

    // 读取「当前登录用户」的纪念日（多用户：每个用户各自设置）
    // 未登录时（如登录页的相册解锁）回退到首个用户的纪念日
    const auth = await requireAuth(request as any)
    const username = auth.authenticated ? auth.username : undefined

    const siteService = getSiteService()
    const config = await siteService.getSiteConfig(username)
    const configuredDate = typeof config.anniversaryStart === 'string' ? config.anniversaryStart.slice(0, 10) : ''
    let expectedDate = configuredDate || null
    /** 可接受的全部写法：显式设置的日期 + 记录兜底的本地日历日 + 旧版 UTC 日期 */
    const acceptedDates = new Set<string>()

    if (configuredDate) {
      acceptedDates.add(configuredDate)
    } else {
      // 兜底：账号设置里未设置时，用该用户最早的一条纪念日记录（纪念日管理里添加的）
      try {
        const anniversary = await prisma.anniversary.findFirst({
          where: auth.authenticated && auth.payload?.userId
            ? { OR: [{ userId: auth.payload.userId }, { userId: null }] }
            : {},
          orderBy: { date: 'asc' },
          select: { date: true },
        })
        if (anniversary?.date) {
          // 用户看到的「纪念日」是本地日历日（2023-05-20）；记录可能存成前一天 16:00Z，
          // 因此以本地日历日为准，同时保留旧的 UTC 日期写法以兼容已按旧口令解锁过的用户。
          const localDate = toLocalCalendarDate(anniversary.date)
          acceptedDates.add(localDate)
          acceptedDates.add(anniversary.date.toISOString().slice(0, 10))
          expectedDate = localDate
        }
      } catch {
        // 忽略，保持原错误提示
      }
    }

    if (!expectedDate) {
      // 多元场景：未设置纪念日（如独旅用户）时，直接放行解锁，不强制密码
      // 安全性不受影响：本来就无密码保护，放行只是跳过无意义的门槛
      await clearLoginFailuresShared(albumLockKey(ip))
      const token = await generateAlbumToken('none')
      const response = NextResponse.json({ success: true, unlocked: true })
      response.cookies.set(ALBUM_COOKIE, token, albumCookieOptions(request))
      return response
    }

    // ③ 口令校验：必须在失败退避锁**之前**（见文件头「相册锁打不开」修复说明）
    const isValid = Array.from(acceptedDates).some((candidate) => sameCalendarDate(inputDate, candidate))

    if (isValid) {
      await clearLoginFailuresShared(albumLockKey(ip))
      const token = await generateAlbumToken(expectedDate)
      const response = NextResponse.json({ success: true })
      response.cookies.set(ALBUM_COOKIE, token, albumCookieOptions(request))
      return response
    }

    // ④ 只有错误尝试才进入失败退避：先看是否在锁定期，避免白送尝试次数
    const lockKey = albumLockKey(ip)
    if (!isSkipAttempt) {
      const lock = await checkLoginLockShared(lockKey, { maxFailures: LOCK_MAX_FAILURES, baseLockMs: LOCK_BASE_MS, maxLockMs: LOCK_MAX_MS })
      if (lock.locked) return tooManyRequests(lock.retryAfterSeconds, '失败次数过多，请稍后再试')

      // 失败：记一次失败并按次数退避（recordLoginFailure 返回本次锁定时长）
      const failure = await recordLoginFailureShared(lockKey, { maxFailures: LOCK_MAX_FAILURES, baseLockMs: LOCK_BASE_MS, maxLockMs: LOCK_MAX_MS })
      return NextResponse.json(
        { success: false, error: '日期不正确', retryAfterSeconds: failure.retryAfterSeconds },
        { status: 401 },
      )
    }

    // skip 兜底：已设置了纪念日时不能凭 skip 进入，但也不惩罚用户
    return NextResponse.json({ success: false, error: '该相册已设置纪念日口令，请先到「纪念日与相册锁」查看' }, { status: 401 })
  } catch (error) {
    if (error instanceof ApiError) return errorResponse(error, getRequestId(request))
    return NextResponse.json({ success: false, error: '验证失败' }, { status: 500 })
  }
}
