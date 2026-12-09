-- 行程生命周期与提醒（V3 P0）
-- 1) 计划状态增加 ONGOING；2) 计划提醒开关/公开时间；
-- 3) 通知支持标题/正文/深链/payload 与行程类型；
-- 4) 新增 TripReminder 调度表（幂等唯一键）。

ALTER TABLE `SpaceTravelPlan` MODIFY `status` ENUM('PLANNING', 'CONFIRMED', 'ONGOING', 'DONE') NOT NULL DEFAULT 'PLANNING';

ALTER TABLE `SpaceTravelPlan`
  ADD COLUMN `remindersEnabled` BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN `publishedAt` DATETIME(3) NULL;

ALTER TABLE `Notification`
  ADD COLUMN `title` VARCHAR(200) NULL,
  ADD COLUMN `body` TEXT NULL,
  ADD COLUMN `link` VARCHAR(500) NULL,
  ADD COLUMN `payload` JSON NULL;

ALTER TABLE `Notification` MODIFY `type` ENUM(
  'LIKE', 'COMMENT', 'REPLY', 'FAVORITE', 'FOLLOW', 'SYSTEM',
  'PLAN_REMINDER', 'TRIP_ONGOING', 'TRIP_WRAP_UP', 'PUBLISH_PROMPT', 'PLAN_IMPORTED'
) NOT NULL;

CREATE TABLE `TripReminder` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `planId` INTEGER NOT NULL,
    `userId` INTEGER NOT NULL,
    `kind` ENUM('T_MINUS_2', 'T_MINUS_1', 'START', 'DAILY', 'END', 'WRAP_UP') NOT NULL,
    `fireAt` DATETIME(3) NOT NULL,
    `sentAt` DATETIME(3) NULL,
    `channel` VARCHAR(20) NOT NULL DEFAULT 'IN_APP',
    `payload` JSON NULL,
    `lastError` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `TripReminder_planId_userId_kind_fireAt_key`(`planId`, `userId`, `kind`, `fireAt`),
    INDEX `TripReminder_fireAt_sentAt_idx`(`fireAt`, `sentAt`),
    INDEX `TripReminder_userId_fireAt_idx`(`userId`, `fireAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `TripReminder` ADD CONSTRAINT `TripReminder_planId_fkey` FOREIGN KEY (`planId`) REFERENCES `SpaceTravelPlan`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `TripReminder` ADD CONSTRAINT `TripReminder_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
