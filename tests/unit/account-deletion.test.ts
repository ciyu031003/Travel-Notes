import { beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteMyAccount, AccountDeletionError } from '@/lib/modules/account/account-deletion.service'
import { verifyPassword } from '@/lib/auth-utils'

const { tx, prisma } = vi.hoisted(() => {
  const tx = {
    spaceMember: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
    space: { delete: vi.fn() },
    spacePlanPresence: { deleteMany: vi.fn() },
    session: { deleteMany: vi.fn() },
    pushSubscription: { deleteMany: vi.fn() },
    devicePushToken: { deleteMany: vi.fn() },
    tripReminder: { deleteMany: vi.fn() },
    notification: { deleteMany: vi.fn() },
    userBlock: { deleteMany: vi.fn() },
    report: { deleteMany: vi.fn() },
    userFollow: { deleteMany: vi.fn() },
    postLike: { deleteMany: vi.fn() },
    postFavorite: { deleteMany: vi.fn() },
    commentLike: { deleteMany: vi.fn() },
    clientMutation: { deleteMany: vi.fn() },
    verificationCode: { deleteMany: vi.fn() },
    user: { update: vi.fn() },
  }
  const prisma = {
    user: { findUnique: vi.fn() },
    $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<void>) => fn(tx)),
  }
  return { tx, prisma }
})

vi.mock('@/lib/db', () => ({ prisma }))
vi.mock('@/lib/auth-utils', () => ({
  verifyPassword: vi.fn(),
  hashPassword: vi.fn(async () => 'new-hash'),
}))

describe('deleteMyAccount', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    prisma.user.findUnique.mockResolvedValue({
      id: 7,
      username: 'demo',
      passwordHash: 'old-hash',
      email: 'demo@example.com',
      siteRole: 'USER',
    })
    ;(verifyPassword as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(true)
    tx.spaceMember.findMany.mockResolvedValue([])
    tx.spaceMember.findFirst.mockResolvedValue(null)
    tx.spaceMember.update.mockResolvedValue({})
    tx.spaceMember.deleteMany.mockResolvedValue({ count: 0 })
    tx.space.delete.mockResolvedValue({})
    tx.spacePlanPresence.deleteMany.mockResolvedValue({ count: 0 })
    tx.session.deleteMany.mockResolvedValue({ count: 0 })
    tx.pushSubscription.deleteMany.mockResolvedValue({ count: 0 })
    tx.devicePushToken.deleteMany.mockResolvedValue({ count: 0 })
    tx.tripReminder.deleteMany.mockResolvedValue({ count: 0 })
    tx.notification.deleteMany.mockResolvedValue({ count: 0 })
    tx.userBlock.deleteMany.mockResolvedValue({ count: 0 })
    tx.report.deleteMany.mockResolvedValue({ count: 0 })
    tx.userFollow.deleteMany.mockResolvedValue({ count: 0 })
    tx.postLike.deleteMany.mockResolvedValue({ count: 0 })
    tx.postFavorite.deleteMany.mockResolvedValue({ count: 0 })
    tx.commentLike.deleteMany.mockResolvedValue({ count: 0 })
    tx.clientMutation.deleteMany.mockResolvedValue({ count: 0 })
    tx.verificationCode.deleteMany.mockResolvedValue({ count: 0 })
    tx.user.update.mockResolvedValue({})
  })

  it('密码错误时拒绝注销', async () => {
    ;(verifyPassword as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(false)
    await expect(deleteMyAccount(7, 'wrong')).rejects.toBeInstanceOf(AccountDeletionError)
    expect(tx.user.update).not.toHaveBeenCalled()
  })

  it('注销时清理会话/推送/社交关系并匿名化账号', async () => {
    await deleteMyAccount(7, 'correct')
    expect(tx.session.deleteMany).toHaveBeenCalledWith({ where: { userId: 7 } })
    expect(tx.devicePushToken.deleteMany).toHaveBeenCalledWith({ where: { userId: 7 } })
    expect(tx.spaceMember.deleteMany).toHaveBeenCalledWith({ where: { userId: 7 } })
    expect(tx.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 7 },
        data: expect.objectContaining({
          nickname: '已注销用户',
          email: null,
          siteRole: 'USER',
        }),
      }),
    )
  })

  it('唯一空间：删除空间；有其他人的 OWNER 空间：转移所有权', async () => {
    tx.spaceMember.findMany.mockResolvedValue([
      { id: 1, spaceId: 10, role: 'OWNER' },
      { id: 2, spaceId: 20, role: 'OWNER' },
    ])
    tx.spaceMember.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 99 })
    await deleteMyAccount(7, 'correct')
    expect(tx.space.delete).toHaveBeenCalledWith({ where: { id: 10 } })
    expect(tx.spaceMember.update).toHaveBeenCalledWith({ where: { id: 99 }, data: { role: 'OWNER' } })
  })
})
