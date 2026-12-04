-- 人工锁定：locked = 1 的报价规则不参与自动采集（Worker 跳过：不更新价格、不记事件、不写快照），
-- 用于保护人工核实或修正过的价格不被抓取结果覆盖。seed.json 中对应 "locked": true，默认 0。
ALTER TABLE pricing_rules ADD COLUMN locked INTEGER NOT NULL DEFAULT 0 CHECK (locked IN (0, 1));

PRAGMA user_version = 3;
