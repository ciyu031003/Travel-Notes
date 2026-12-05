ALTER TABLE `SpaceTravelPlan` ADD COLUMN `visibility` ENUM('PRIVATE', 'SPACE', 'PUBLIC') NOT NULL DEFAULT 'SPACE';

CREATE INDEX `SpaceTravelPlan_visibility_updatedAt_idx` ON `SpaceTravelPlan`(`visibility`, `updatedAt`);
