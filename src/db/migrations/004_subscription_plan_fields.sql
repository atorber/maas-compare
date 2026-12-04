-- REVIEW 4.7：订阅 / 套餐的结构化字段。
-- 之前 plan 名称、月费、夜间倍率、包年折扣等信息只写在 free_quota_desc 的自由文本里，
-- 页面靠正则反解，厂商改一次措辞就静默变成「未核实」。现在录入时写结构化字段，文本只作原文展示。
-- 只有 billing_mode = 'subscription' 的规则可以使用这些列（seed 校验强制）。
ALTER TABLE pricing_rules ADD COLUMN plan_name TEXT;
ALTER TABLE pricing_rules ADD COLUMN plan_monthly_fee_micro INTEGER CHECK (plan_monthly_fee_micro IS NULL OR (typeof(plan_monthly_fee_micro) = 'integer' AND plan_monthly_fee_micro >= 0));
ALTER TABLE pricing_rules ADD COLUMN plan_offpeak_multiplier_micro INTEGER CHECK (plan_offpeak_multiplier_micro IS NULL OR (typeof(plan_offpeak_multiplier_micro) = 'integer' AND plan_offpeak_multiplier_micro >= 0));
ALTER TABLE pricing_rules ADD COLUMN plan_offpeak_window TEXT;
ALTER TABLE pricing_rules ADD COLUMN plan_annual_discount_micro INTEGER CHECK (plan_annual_discount_micro IS NULL OR (typeof(plan_annual_discount_micro) = 'integer' AND plan_annual_discount_micro >= 0));
ALTER TABLE pricing_rules ADD COLUMN plan_stacked_discount_micro INTEGER CHECK (plan_stacked_discount_micro IS NULL OR (typeof(plan_stacked_discount_micro) = 'integer' AND plan_stacked_discount_micro >= 0));
ALTER TABLE pricing_rules ADD COLUMN plan_overage_on_demand INTEGER CHECK (plan_overage_on_demand IN (0, 1));

PRAGMA user_version = 4;
