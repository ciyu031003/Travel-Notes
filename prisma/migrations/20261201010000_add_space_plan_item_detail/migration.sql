-- A · 计划块「交通 / 票务」明细：SpacePlanItem.detail JSON NULL
--
-- 只加可空列，不改任何既有字段语义：
--   · 老数据 detail = NULL → 读取时返回 null，编辑器不显示票务区，行为与现在完全一致；
--   · 新数据由 PATCH/POST .../items 的 detail 字段写入（服务端做白名单归一化）；
--   · 回滚：DROP COLUMN 即可（代码对 detail 缺失/为 null 都兼容）。
ALTER TABLE `SpacePlanItem`
    ADD COLUMN `detail` JSON NULL;
