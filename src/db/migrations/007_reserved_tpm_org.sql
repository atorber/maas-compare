-- TPM 预留套餐：改为关联供应商（必填）+ 可选关联厂商模型（报价）。
-- 原表 offer_id 必填；重建后 provider_org_id 必填、offer_id 可空（ON DELETE SET NULL），
-- 与 token_plans 的关联方式一致。存量行的 provider_org_id 从其报价的供应商回填。
CREATE TABLE reserved_tpm_plans_v7 (
  id                INTEGER PRIMARY KEY,
  seed_key          TEXT UNIQUE,
  provider_org_id   INTEGER NOT NULL REFERENCES organizations(id),
  offer_id          INTEGER REFERENCES offers(id) ON DELETE SET NULL,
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

INSERT INTO reserved_tpm_plans_v7 (id, seed_key, provider_org_id, offer_id, plan_name, reserved_tpm, monthly_fee_micro, currency, fx_rate_micro, billing_cycle, commitment_note, notes, source_id, verified_at, verified_by, created_at)
SELECT r.id, r.seed_key, o.provider_org_id, r.offer_id, r.plan_name, r.reserved_tpm, r.monthly_fee_micro, r.currency, r.fx_rate_micro, r.billing_cycle, r.commitment_note, r.notes, r.source_id, r.verified_at, r.verified_by, r.created_at
FROM reserved_tpm_plans r JOIN offers o ON o.id = r.offer_id;

DROP TABLE reserved_tpm_plans;
ALTER TABLE reserved_tpm_plans_v7 RENAME TO reserved_tpm_plans;

CREATE INDEX idx_reserved_plans_provider ON reserved_tpm_plans(provider_org_id);
CREATE INDEX idx_reserved_plans_offer ON reserved_tpm_plans(offer_id);

PRAGMA user_version = 7;
