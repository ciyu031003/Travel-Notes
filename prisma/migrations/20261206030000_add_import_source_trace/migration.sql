ALTER TABLE `SpaceTravelPlan` ADD COLUMN `importedFromTravelId` INTEGER NULL;
ALTER TABLE `SpaceTravelPlan` ADD COLUMN `importedFromTitle` VARCHAR(200) NULL;
ALTER TABLE `Travel` ADD COLUMN `importedCount` INTEGER NOT NULL DEFAULT 0;
