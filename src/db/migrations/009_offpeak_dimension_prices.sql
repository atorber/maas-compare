-- 009：峰谷价按维度存（输入 / 输出 / 缓存命中），不再只能靠统一倍率折算。
--
-- 背景：百度千帆等来源只核到「空闲输出 4 元 / 百万 tokens」，空闲输入单价未知。
-- 此前只能用统一倍率表达闲时价，倍率留空 → 估算把两侧都按 1× 兜底，
-- 连已核实的那一侧也被算成高峰价，月成本偏高（D07）。
--
-- 现在允许单独记录闲时价：填了的维度直接用；没填的维度才退回「高峰价 × 闲时倍率」；
-- 两边都缺的维度显式记缺口，不再静默当成与高峰同价。
ALTER TABLE pricing_rules ADD COLUMN offpeak_input_micro INTEGER CHECK (offpeak_input_micro IS NULL OR (typeof(offpeak_input_micro) = 'integer' AND offpeak_input_micro >= 0));
ALTER TABLE pricing_rules ADD COLUMN offpeak_output_micro INTEGER CHECK (offpeak_output_micro IS NULL OR (typeof(offpeak_output_micro) = 'integer' AND offpeak_output_micro >= 0));
ALTER TABLE pricing_rules ADD COLUMN offpeak_cache_hit_micro INTEGER CHECK (offpeak_cache_hit_micro IS NULL OR (typeof(offpeak_cache_hit_micro) = 'integer' AND offpeak_cache_hit_micro >= 0));

PRAGMA user_version = 9;
