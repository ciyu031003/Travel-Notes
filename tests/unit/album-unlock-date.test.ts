import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * 2026-12-01 「相册锁打不开」回归：兜底口令的日期口径。
 *
 * 账号未显式设置 anniversaryStart 时，服务端取最早一条纪念日记录当口令。
 * 记录是按**本地日历日**写入的（2023-05-20 00:00 +08:00 存成 2023-05-19T16:00Z），
 * 旧实现用 toISOString().slice(0,10) 得到「2023-05-19」—— 与纪念日管理里显示的
 * 2023年5月20日不一致，用户按看到的日期输入永远失败。
 */

const { siteConfigMock, requireAuthMock, findFirstMock, generateTokenMock, clearFailuresMock } = vi.hoisted(() => ({
  siteConfigMock: vi.fn(),
  requireAuthMock: vi.fn(),
  findFirstMock: vi.fn(),
  generateTokenMock: vi.fn(async () => 'album-token'),
  clearFailuresMock: vi.fn(async () => undefined),
}))

vi.mock('@/lib/infrastructure/rate-limit-factory', () => ({
  rateLimitShared: vi.fn(async () => ({ ok: true, used: 1, remaining: 9, retryAfterSeconds: 60 })),
  checkLoginLockShared: vi.fn(async () => ({ locked: false, retryAfterSeconds: 0 })),
  recordLoginFailureShared: vi.fn(async () => ({ locked: true, retryAfterSeconds: 60 })),
  clearLoginFailuresShared: clearFailuresMock,
}))
vi.mock('@/lib/db', () => ({ prisma: { anniversary: { findFirst: findFirstMock } } }))
vi.mock('@/lib/auth-middleware', () => ({ requireAuth: requireAuthMock }))
vi.mock('@/lib/request-utils', () => ({ getClientIp: () => '10.0.0.1', isAppClientRequest: () => false }))
vi.mock('@/lib/container', () => ({ getSiteService: () => ({ getSiteConfig: siteConfigMock }) }))
vi.mock('@/lib/album-auth', () => ({ generateAlbumToken: generateTokenMock, ALBUM_COOKIE: 'album_token' }))

import { POST } from '@/app/api/verify-album-password/route'

function req(body: Record<string, unknown>) {
  return new Request('http://localhost/api/verify-album-password', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  requireAuthMock.mockResolvedValue({ authenticated: true, username: 'u1', payload: { userId: 1 } })
  siteConfigMock.mockResolvedValue({ anniversaryStart: null })
  // 本地日历日 2023-05-20 的 0 点（与用户在选择器里点的那一天一致）
  findFirstMock.mockResolvedValue({ date: new Date(2023, 4, 20) })
})

describe('兜底口令的日期口径（相册锁打不开）', () => {
  it('按纪念日管理里显示的本地日期可解锁', async () => {
    const res = await POST(req({ date: '2023-05-20' }))
    expect(res.status).toBe(200)
    expect(res.headers.get('set-cookie') || '').toContain('album_token=')
  })

  it('兼容旧版 UTC 日期（已按旧口令解锁过的用户不需要重新学）', async () => {
    // 旧实现取的是 toISOString().slice(0,10)；这里按运行时区算出同一个串
    const legacy = new Date(2023, 4, 20).toISOString().slice(0, 10)
    const res = await POST(req({ date: legacy }))
    expect(res.status).toBe(200)
  })

  it('分隔符写法等价（2023/05/20、2023年05月20日）', async () => {
    expect((await POST(req({ date: '2023/05/20' }))).status).toBe(200)
    expect((await POST(req({ date: '2023年05月20日' }))).status).toBe(200)
  })

  it('相邻两天以外的日期仍然拒绝', async () => {
    const res = await POST(req({ date: '2023-05-21' }))
    expect(res.status).toBe(401)
  })

  it('显式设置过 anniversaryStart 时口径严格（只认那一天）', async () => {
    siteConfigMock.mockResolvedValue({ anniversaryStart: '2024-02-14' })
    findFirstMock.mockResolvedValue(null)
    expect((await POST(req({ date: '2024-02-14' }))).status).toBe(200)
    expect((await POST(req({ date: '2024-02-13' }))).status).toBe(401)
  })
})
