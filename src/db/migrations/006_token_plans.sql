-- 006：Token Plan（订阅 / 套餐）独立成表。
--
-- 之前「订阅 / 套餐」是 pricing_rules 的一种 billing_mode：套餐只能挂在某个报价上，月费、夜间折扣等信息
-- 挤在 plan_* 列里；而供应商级的套餐（百度千帆、腾讯云的 Token Plan）按积分 / Token 池计价，并不绑定
-- 某一个模型，只能另存两份 JSON 快照、页面手写表格。
--
-- 现在 token_plans 一行是一个套餐档位：
--   * provider_org_id 必填：套餐由供应商售卖；
--   * offer_id 可空：套餐绑定了某个厂商模型时才关联，报价被删除时置空（套餐保留）而不是级联删除；
--   * 月费与月度额度（monthly_tokens / monthly_points）至少一项有值，由导入校验（src/db/seed.ts）强制。
-- pricing_rules 的 plan_* 列随之删除。
--
-- billing_mode 的库级 CHECK 仍含 'subscription'：SQLite 无法在迁移事务内重建被引用的表，
-- 改由应用层枚举（src/lib/billing.ts 的 BILLING_MODES）在导入时拒绝。

CREATE TABLE token_plans (
  id                        INTEGER PRIMARY KEY,
  seed_key                  TEXT UNIQUE,
  provider_org_id           INTEGER NOT NULL REFERENCES organizations(id),
  offer_id                  INTEGER REFERENCES offers(id) ON DELETE SET NULL,
  audience                  TEXT NOT NULL CHECK (audience IN ('personal','enterprise')),
  series                    TEXT NOT NULL,
  series_note               TEXT,
  name                      TEXT NOT NULL,
  region                    TEXT,
  monthly_fee_micro         INTEGER CHECK (monthly_fee_micro IS NULL OR (typeof(monthly_fee_micro) = 'integer' AND monthly_fee_micro >= 0)),
  promo_monthly_fee_micro   INTEGER CHECK (promo_monthly_fee_micro IS NULL OR (typeof(promo_monthly_fee_micro) = 'integer' AND promo_monthly_fee_micro >= 0)),
  currency                  TEXT NOT NULL CHECK (currency IN ('CNY','USD')),
  fx_rate_micro             INTEGER NOT NULL CHECK (typeof(fx_rate_micro) = 'integer' AND fx_rate_micro > 0),
  monthly_tokens            INTEGER CHECK (monthly_tokens IS NULL OR (typeof(monthly_tokens) = 'integer' AND monthly_tokens > 0)),
  monthly_points            INTEGER CHECK (monthly_points IS NULL OR (typeof(monthly_points) = 'integer' AND monthly_points > 0)),
  bonus_points              INTEGER CHECK (bonus_points IS NULL OR (typeof(bonus_points) = 'integer' AND bonus_points > 0)),
  input_price_micro         INTEGER CHECK (input_price_micro IS NULL OR (typeof(input_price_micro) = 'integer' AND input_price_micro >= 0)),
  output_price_micro        INTEGER CHECK (output_price_micro IS NULL OR (typeof(output_price_micro) = 'integer' AND output_price_micro >= 0)),
  cache_hit_input_micro     INTEGER CHECK (cache_hit_input_micro IS NULL OR (typeof(cache_hit_input_micro) = 'integer' AND cache_hit_input_micro >= 0)),
  offpeak_multiplier_micro  INTEGER CHECK (offpeak_multiplier_micro IS NULL OR (typeof(offpeak_multiplier_micro) = 'integer' AND offpeak_multiplier_micro >= 0)),
  offpeak_window            TEXT,
  annual_discount_micro     INTEGER CHECK (annual_discount_micro IS NULL OR (typeof(annual_discount_micro) = 'integer' AND annual_discount_micro >= 0)),
  stacked_discount_micro    INTEGER CHECK (stacked_discount_micro IS NULL OR (typeof(stacked_discount_micro) = 'integer' AND stacked_discount_micro >= 0)),
  overage_on_demand         INTEGER CHECK (overage_on_demand IN (0, 1)),
  notes                     TEXT,
  source_id                 INTEGER NOT NULL REFERENCES source_references(id),
  verified_at               TEXT NOT NULL,
  verified_by               TEXT NOT NULL CHECK (verified_by IN ('auto','manual')),
  created_at                TEXT NOT NULL
);
CREATE INDEX idx_token_plans_provider ON token_plans(provider_org_id);
CREATE INDEX idx_token_plans_offer ON token_plans(offer_id);

ALTER TABLE pricing_rules DROP COLUMN plan_name;
ALTER TABLE pricing_rules DROP COLUMN plan_monthly_fee_micro;
ALTER TABLE pricing_rules DROP COLUMN plan_offpeak_multiplier_micro;
ALTER TABLE pricing_rules DROP COLUMN plan_offpeak_window;
ALTER TABLE pricing_rules DROP COLUMN plan_annual_discount_micro;
ALTER TABLE pricing_rules DROP COLUMN plan_stacked_discount_micro;
ALTER TABLE pricing_rules DROP COLUMN plan_overage_on_demand;

PRAGMA user_version = 6;

