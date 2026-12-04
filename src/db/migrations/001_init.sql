-- 001_init.sql —— 初始 schema
--
-- 连接级 PRAGMA 在 src/db/index.ts 的 openDb() 中每次打开时执行（foreign_keys 不能持久化）：
--   PRAGMA foreign_keys = ON;
--   PRAGMA journal_mode = WAL;
--   PRAGMA synchronous = NORMAL;
--   PRAGMA busy_timeout = 5000;
--
-- 约定：
--   * 价格/比例一律 INTEGER 微单位：1 元 = 1,000,000；百分比 99.9% = 99900000；倍率 1.5 = 1500000。
--     所有 *_micro 列带 typeof(...) = 'integer' CHECK，禁止用 REAL 存价格。
--   * 日期为 TEXT ISO 8601 UTC（2026-12-03T08:00:00Z）；布尔为 INTEGER 0/1 加 CHECK。
--   * 未知字段存 NULL（表示"未核实"），禁止用 0 或默认值填充。
--   * JSON 数组字段存 TEXT；模型别名检索走 model_aliases 倒排表，不用 json_each。
--   * seed_key 为 JSON 数据源中的稳定键（如 "offer:qiniu-glm54"），用于跨导入保持身份；可空。

CREATE TABLE organizations (
  id            INTEGER PRIMARY KEY,
  seed_key      TEXT UNIQUE,
  name          TEXT NOT NULL,
  type          TEXT NOT NULL CHECK (type IN ('cloud','model_vendor','aggregator','telecom','vertical','third_party_relay')),
  official_site TEXT,
  notes         TEXT,
  created_at    TEXT NOT NULL
);

CREATE TABLE models (
  id            INTEGER PRIMARY KEY,
  seed_key      TEXT UNIQUE,
  canonical_id  TEXT NOT NULL UNIQUE,
  display_name  TEXT NOT NULL,
  owner_org_id  INTEGER REFERENCES organizations(id),
  context_window INTEGER,
  modalities    TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(modalities)),
  aliases       TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(aliases)),
  created_at    TEXT NOT NULL
);

-- 模型别名倒排表（供 searchModels 使用；provider_org_id 为空表示全局别名）
CREATE TABLE model_aliases (
  id              INTEGER PRIMARY KEY,
  model_id        INTEGER NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  provider_org_id INTEGER REFERENCES organizations(id) ON DELETE CASCADE,
  alias           TEXT NOT NULL,
  UNIQUE (model_id, provider_org_id, alias)
);
CREATE INDEX idx_model_aliases_alias ON model_aliases(alias);
CREATE INDEX idx_model_aliases_alias_provider ON model_aliases(provider_org_id, alias);

CREATE TABLE source_references (
  id               INTEGER PRIMARY KEY,
  seed_key         TEXT UNIQUE,
  url              TEXT NOT NULL,
  publisher        TEXT,
  source_type      TEXT NOT NULL CHECK (source_type IN ('official_pricing','official_docs','vendor_submitted','manual_review')),
  captured_at      TEXT,
  raw_snapshot_ref TEXT,
  -- Worker 可调参数与运行状态（按来源独立）
  min_facts        INTEGER NOT NULL DEFAULT 6,
  shrink_tolerance REAL NOT NULL DEFAULT 0.7,
  last_fact_count  INTEGER,
  fetch_status     TEXT NOT NULL DEFAULT 'never' CHECK (fetch_status IN ('never','ok','stale')),
  last_error       TEXT,
  last_fetched_at  TEXT,
  created_at       TEXT NOT NULL
);

CREATE TABLE offers (
  id                INTEGER PRIMARY KEY,
  seed_key          TEXT UNIQUE,
  provider_org_id   INTEGER NOT NULL REFERENCES organizations(id),
  model_id          INTEGER NOT NULL REFERENCES models(id),
  provider_model_id TEXT NOT NULL,
  deployment        TEXT NOT NULL CHECK (deployment IN ('public_api','private','hybrid')),
  direct_connect_cn INTEGER CHECK (direct_connect_cn IN (0,1)),
  invoice_support   INTEGER CHECK (invoice_support IN (0,1)),
  data_retention    TEXT,
  status            TEXT NOT NULL CHECK (status IN ('active','deprecated','stale')),
  created_at        TEXT NOT NULL,
  UNIQUE (provider_org_id, model_id, provider_model_id)
);
CREATE INDEX idx_offers_model ON offers(model_id);
CREATE INDEX idx_offers_provider ON offers(provider_org_id);
CREATE INDEX idx_offers_status ON offers(status);

-- 一个 offer 的按量 / Batch / 订阅 / 阶梯 / 峰谷 / 缓存 是多行，不是多列。
-- 历史价格不在这里堆行，靠 price_change_events 追溯。
CREATE TABLE pricing_rules (
  id                     INTEGER PRIMARY KEY,
  seed_key               TEXT UNIQUE,
  offer_id               INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  unit                   TEXT NOT NULL DEFAULT 'per_1m_tokens' CHECK (unit = 'per_1m_tokens'),
  billing_mode           TEXT NOT NULL CHECK (billing_mode IN ('on_demand','tiered','peak_offpeak','batch','cache','subscription')),
  tier_min_tokens        INTEGER,
  tier_max_tokens        INTEGER,
  input_price_micro      INTEGER CHECK (input_price_micro      IS NULL OR (typeof(input_price_micro)      = 'integer' AND input_price_micro      >= 0)),
  output_price_micro     INTEGER CHECK (output_price_micro     IS NULL OR (typeof(output_price_micro)     = 'integer' AND output_price_micro     >= 0)),
  cache_hit_input_micro  INTEGER CHECK (cache_hit_input_micro  IS NULL OR (typeof(cache_hit_input_micro)  = 'integer' AND cache_hit_input_micro  >= 0)),
  cache_write_micro      INTEGER CHECK (cache_write_micro      IS NULL OR (typeof(cache_write_micro)      = 'integer' AND cache_write_micro      >= 0)),
  batch_input_micro      INTEGER CHECK (batch_input_micro      IS NULL OR (typeof(batch_input_micro)      = 'integer' AND batch_input_micro      >= 0)),
  batch_output_micro     INTEGER CHECK (batch_output_micro     IS NULL OR (typeof(batch_output_micro)     = 'integer' AND batch_output_micro     >= 0)),
  peak_multiplier_micro  INTEGER CHECK (peak_multiplier_micro  IS NULL OR (typeof(peak_multiplier_micro)  = 'integer' AND peak_multiplier_micro  >= 0)),
  offpeak_multiplier_micro INTEGER CHECK (offpeak_multiplier_micro IS NULL OR (typeof(offpeak_multiplier_micro) = 'integer' AND offpeak_multiplier_micro >= 0)),
  free_quota_desc        TEXT,
  -- 币种；fx_rate_micro = 1 单位该币种兑换的 CNY × 1e6（CNY 规则固定 1000000）
  currency               TEXT NOT NULL CHECK (currency IN ('CNY','USD')),
  fx_rate_micro          INTEGER NOT NULL CHECK (typeof(fx_rate_micro) = 'integer' AND fx_rate_micro > 0),
  source_id              INTEGER NOT NULL REFERENCES source_references(id),
  verified_at            TEXT NOT NULL,
  verified_by            TEXT NOT NULL CHECK (verified_by IN ('auto','manual')),
  valid_from             TEXT,
  valid_to               TEXT,
  created_at             TEXT NOT NULL
);
CREATE INDEX idx_pricing_rules_offer ON pricing_rules(offer_id);
CREATE INDEX idx_pricing_rules_mode ON pricing_rules(billing_mode);
CREATE INDEX idx_pricing_rules_offer_mode ON pricing_rules(offer_id, billing_mode);
CREATE INDEX idx_pricing_rules_source ON pricing_rules(source_id);

CREATE TABLE service_attributes (
  offer_id           INTEGER PRIMARY KEY REFERENCES offers(id) ON DELETE CASCADE,
  sla_percent_micro  INTEGER CHECK (sla_percent_micro IS NULL OR (typeof(sla_percent_micro) = 'integer' AND sla_percent_micro >= 0)),
  sla_scope_note     TEXT,
  rate_limit_tpm     INTEGER,
  rate_limit_rpm     INTEGER,
  p95_latency_ms     INTEGER,
  private_deployment INTEGER CHECK (private_deployment IN (0,1)),
  audit_log          INTEGER CHECK (audit_log IN (0,1)),
  compliance_notes   TEXT,
  source_id          INTEGER REFERENCES source_references(id),
  verified_at        TEXT,
  verified_by        TEXT CHECK (verified_by IS NULL OR verified_by IN ('auto','manual'))
);

CREATE TABLE price_change_events (
  id               INTEGER PRIMARY KEY,
  offer_id         INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  pricing_rule_id  INTEGER REFERENCES pricing_rules(id) ON DELETE SET NULL,
  field_changed    TEXT NOT NULL,
  old_value        TEXT,
  new_value        TEXT,
  effective_at     TEXT,
  detected_at      TEXT NOT NULL,
  source_id        INTEGER REFERENCES source_references(id),
  review_status    TEXT NOT NULL DEFAULT 'auto_detected' CHECK (review_status IN ('auto_detected','manually_confirmed','rejected')),
  created_at       TEXT NOT NULL
);
CREATE INDEX idx_pce_offer_detected ON price_change_events(offer_id, detected_at DESC);

CREATE TABLE user_corrections (
  id              INTEGER PRIMARY KEY,
  offer_id        INTEGER NOT NULL REFERENCES offers(id),
  field_name      TEXT NOT NULL,
  suggested_value TEXT,
  source_url      TEXT,
  note            TEXT,
  contact_email   TEXT,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected')),
  created_at      TEXT NOT NULL
);
CREATE INDEX idx_uc_status_created ON user_corrections(status, created_at DESC);

-- Worker 事实快照：(pricing_rule_id, field_name) 唯一，幂等 UPSERT，用于与上次观测比较
CREATE TABLE source_facts (
  pricing_rule_id INTEGER NOT NULL REFERENCES pricing_rules(id) ON DELETE CASCADE,
  field_name      TEXT NOT NULL,
  value           TEXT,
  observed_at     TEXT NOT NULL,
  source_id       INTEGER NOT NULL REFERENCES source_references(id),
  PRIMARY KEY (pricing_rule_id, field_name)
);

PRAGMA user_version = 1;
