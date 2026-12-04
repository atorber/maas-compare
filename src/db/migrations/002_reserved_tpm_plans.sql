-- 预留吞吐（TPM 预留）套餐：与 pricing_rules 的按量/Batch/订阅分开存，
-- 它描述的是"预留多少 TPM 配额 + 月费"，不是每百万 token 的单价。
CREATE TABLE reserved_tpm_plans (
  id                INTEGER PRIMARY KEY,
  seed_key          TEXT UNIQUE,
  offer_id          INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  plan_name         TEXT NOT NULL,
  reserved_tpm      INTEGER CHECK (reserved_tpm IS NULL OR (typeof(reserved_tpm) = 'integer' AND reserved_tpm > 0)),
  monthly_fee_micro INTEGER CHECK (monthly_fee_micro IS NULL OR (typeof(monthly_fee_micro) = 'integer' AND monthly_fee_micro >= 0)),
  currency          TEXT NOT NULL CHECK (currency IN ('CNY','USD')),
  fx_rate_micro     INTEGER NOT NULL CHECK (typeof(fx_rate_micro) = 'integer' AND fx_rate_micro > 0),
  billing_cycle     TEXT,
  commitment_note   TEXT,
  notes             TEXT,
  source_id         INTEGER NOT NULL REFERENCES source_references(id),
  verified_at       TEXT NOT NULL,
  verified_by       TEXT NOT NULL CHECK (verified_by IN ('auto','manual')),
  created_at        TEXT NOT NULL
);
CREATE INDEX idx_reserved_plans_offer ON reserved_tpm_plans(offer_id);

PRAGMA user_version = 2;
