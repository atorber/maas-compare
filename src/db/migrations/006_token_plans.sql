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

-- 删列之前先把旧的订阅报价搬进 token_plans，否则升级到本版本时这些套餐会随 plan_* 列一起静默丢失。
-- 全新建库时 pricing_rules 为空，下面的语句不产生任何行。
--   * billing_mode = 'subscription' 且有月费的规则 → 一个套餐档位（挂在原报价的供应商下）；
--
-- 名称含「企业」按企业版处理，其余按个人版；monthly_tokens / monthly_points 在旧结构里不存在，
-- 保持 NULL（未核实），由月费满足「月费或月度额度至少一项有值」的导入校验。
INSERT INTO token_plans (seed_key, provider_org_id, offer_id, audience, series, name,
                         monthly_fee_micro, currency, fx_rate_micro, offpeak_multiplier_micro, offpeak_window,
                         annual_discount_micro, stacked_discount_micro, overage_on_demand,
                         source_id, verified_at, verified_by, created_at)
SELECT COALESCE('plan:' || r.seed_key, 'plan:rule-' || r.id),
       o.provider_org_id, r.offer_id,
       CASE WHEN r.plan_name LIKE '%企业%' THEN 'enterprise' ELSE 'personal' END,
       '订阅套餐', COALESCE(NULLIF(TRIM(r.plan_name), ''), '订阅套餐'),
       r.plan_monthly_fee_micro, r.currency, r.fx_rate_micro, r.plan_offpeak_multiplier_micro, r.plan_offpeak_window,
       r.plan_annual_discount_micro, r.plan_stacked_discount_micro, r.plan_overage_on_demand,
       r.source_id, r.verified_at, r.verified_by, r.created_at
FROM pricing_rules r
JOIN offers o ON o.id = r.offer_id
WHERE r.billing_mode = 'subscription' AND r.plan_monthly_fee_micro IS NOT NULL;

-- 没有月费的订阅报价无法变成合法的套餐档位（Token Plan 要求月费或月度额度至少一项有值）。
-- 与其静默丢弃，不如中止迁移并说明原因：先在 data/seed.json 里把它们改写成 token_plans 再升级。
-- SQLite 只能在触发器里 RAISE，这里借一张临时表 + 临时触发器来中止事务。
CREATE TEMP TABLE _006_unmigratable (id INTEGER);
CREATE TEMP TRIGGER _006_abort BEFORE INSERT ON _006_unmigratable
BEGIN
  SELECT RAISE(ABORT, '006_token_plans：存在未填写月费（plan_monthly_fee_micro）的订阅报价，无法自动迁移为 Token Plan；请先把它们改写进 data/seed.json 的 token_plans 再升级');
END;
INSERT INTO _006_unmigratable SELECT r.id FROM pricing_rules r WHERE r.billing_mode = 'subscription' AND r.plan_monthly_fee_micro IS NULL;
DROP TRIGGER _006_abort;
DROP TABLE _006_unmigratable;

ALTER TABLE pricing_rules DROP COLUMN plan_name;
ALTER TABLE pricing_rules DROP COLUMN plan_monthly_fee_micro;
ALTER TABLE pricing_rules DROP COLUMN plan_offpeak_multiplier_micro;
ALTER TABLE pricing_rules DROP COLUMN plan_offpeak_window;
ALTER TABLE pricing_rules DROP COLUMN plan_annual_discount_micro;
ALTER TABLE pricing_rules DROP COLUMN plan_stacked_discount_micro;
ALTER TABLE pricing_rules DROP COLUMN plan_overage_on_demand;

PRAGMA user_version = 6;
