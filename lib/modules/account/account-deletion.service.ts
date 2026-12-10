import { Prisma } from '@prisma/client'
import { randomUUID } from 'crypto'
import { prisma } from '@/lib/db'
import { hashPassword, verifyPassword } from '@/lib/auth-utils'

export class AccountDeletionError extends Error {}

/**
 * 注销账号（App Store 5.1.1(v) / 国内个人信息保护要求）。
 *
 * 采用「匿名化 + 清理会话/推送/社交关系」而不是硬删除 User：
 *  · 旅行/评论/空间内容可能被其他成员引用，硬删会破坏共享空间；
 *  · 匿名化后昵称、用户名、头像、邮箱、密码全部不可用，账号无法再登录；
 *  · 共享空间里保留的内容显示为「已注销用户」，隐私政策中已披露。
 *
 * 空间处理：
 *  · 只有该用户的空间：整空间删除（级联内容）；
 *  · 还有别的成员且该用户是 OWNER：把最早加入的成员提升为 OWNER；
 *  · 其余成员关系直接移除。
 */
export async function deleteMyAccount(userId: number, password: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, username: true, passwordHash: true, email: true, siteRole: true },
  })
  if (!user) throw new AccountDeletionError('账号不存在或已注销')
  if (!user.passwordHash || !(await verifyPassword(password, user.passwordHash))) {
    throw new AccountDeletionError('密码错误，请重新输入')
  }

  const randomPasswordHash = await hashPassword('deleted-' + randomUUID())
  const anonymizedUsername = ('deleted_' + user.id + '_' + Date.now().toString(36)).slice(0, 240)

  await prisma.$transaction(async (tx) => {
    const memberships = await tx.spaceMember.findMany({
      where: { userId, status: 'ACTIVE' },
      select: { id: true, spaceId: true, role: true },
    })

    for (const membership of memberships) {
      const other = await tx.spaceMember.findFirst({
        where: {
          spaceId: membership.spaceId,
          status: 'ACTIVE',
          userId: { not: userId },
        },
        orderBy: { joinedAt: 'asc' },
        select: { id: true },
      })
      if (!other) {
        await tx.space.delete({ where: { id: membership.spaceId } })
        continue
      }
      if (membership.role === 'OWNER') {
        await tx.spaceMember.update({ where: { id: other.id }, data: { role: 'OWNER' } })
      }
    }

    await tx.spaceMember.deleteMany({ where: { userId } })
    await tx.spacePlanPresence.deleteMany({ where: { userId } })
    await tx.session.deleteMany({ where: { userId } })
    await tx.pushSubscription.deleteMany({ where: { userId } })
    await tx.devicePushToken.deleteMany({ where: { userId } })
    await tx.tripReminder.deleteMany({ where: { userId } })
    await tx.notification.deleteMany({ where: { OR: [{ userId }, { actorId: userId }] } })
    await tx.userBlock.deleteMany({ where: { OR: [{ blockerId: userId }, { blockedId: userId }] } })
    await tx.report.deleteMany({ where: { reporterId: userId } })
    await tx.userFollow.deleteMany({ where: { OR: [{ followerId: userId }, { followingId: userId }] } })
    await tx.postLike.deleteMany({ where: { userId } })
    await tx.postFavorite.deleteMany({ where: { userId } })
    await tx.commentLike.deleteMany({ where: { userId } })
    await tx.clientMutation.deleteMany({ where: { userId } })

    if (user.email) {
      await tx.verificationCode.deleteMany({ where: { email: user.email } })
    }

    await tx.user.update({
      where: { id: userId },
      data: {
        username: anonymizedUsername,
        passwordHash: randomPasswordHash,
        email: null,
        emailVerified: false,
        requirePasswordChange: false,
        anniversaryStart: null,
        nickname: '已注销用户',
        avatarUrl: null,
        coverUrl: null,
        coverFocusX: null,
        coverFocusY: null,
        bio: null,
        accountId: null,
        preferences: Prisma.DbNull,
        preferencesCompletedAt: null,
        siteRole: 'USER',
      },
    })
  })
}
