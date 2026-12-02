-- AlterTable
-- 旅行地点坐标（GCJ-02，高德唯一口径）：P1.5 存量回填写入，P2 选点写回。
-- 可空：未填地点/回填失败保持 NULL，地图卡按 location 文本走本地城市表兜底。
ALTER TABLE `Travel` ADD COLUMN `locationLat` DOUBLE NULL,
    ADD COLUMN `locationLng` DOUBLE NULL;
