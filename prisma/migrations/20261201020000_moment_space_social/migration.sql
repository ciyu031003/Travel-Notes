-- 注意：MySQL 在 Linux 上默认区分表名大小写，这里必须用 Prisma 生成的表名（Moment / MomentComment / Space）。
-- 2026-12-01 碎碎念：绑定空间 + 留言（手写迁移，已在本地库执行）
-- 说明：点赞复用既有 Like 体系（targetType='moment'），不新增 MomentLike 表。

ALTER TABLE `Moment` ADD COLUMN `spaceId` INT NULL;

ALTER TABLE `Moment`
  ADD CONSTRAINT `Moment_spaceId_fkey` FOREIGN KEY (`spaceId`) REFERENCES `Space`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX `Moment_spaceId_idx` ON `Moment`(`spaceId`);

CREATE TABLE `MomentComment` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `momentId` INT NOT NULL,
  `userId` INT NULL,
  `username` VARCHAR(255) NOT NULL,
  `content` TEXT NOT NULL,
  `status` ENUM('VISIBLE', 'HIDDEN', 'DELETED', 'PENDING') NOT NULL DEFAULT 'VISIBLE',
  `createdAt` TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `MomentComment_momentId_createdAt_idx`(`momentId`, `createdAt`),
  CONSTRAINT `MomentComment_momentId_fkey` FOREIGN KEY (`momentId`) REFERENCES `Moment`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;