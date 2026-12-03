-- AlterTable
-- 计划块的地图选点坐标（GCJ-02）：地图规划里点选的位置落库，用于计划地图展示路线。
-- 可空：手输地点 / 老数据没有坐标，地图按 place 文本走本地城市表兜底。
ALTER TABLE `SpacePlanItem` ADD COLUMN `lat` DOUBLE NULL,
    ADD COLUMN `lng` DOUBLE NULL;
