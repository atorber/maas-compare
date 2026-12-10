-- 008：变更事件支持「供应商级」事件（不属于任何一条报价）。
--
-- 背景：Token Plan / TPM 预留套餐现在关联供应商（provider_org），供应商级套餐（offer 为空）
-- 的档位变化此前无法记录 —— price_change_events.offer_id 是 NOT NULL 外键，只能挂到某个报价上，
-- 于是 Token Plan 换价在 /changes 页面完全不可见。
--
-- 现在放开为二选一：offer_id 或 provider_org_id 至少有一个非空。
-- price_change_events 不被任何表引用，可安全重建整表。
CREATE TABLE price_change_events_v8 (
  id               INTEGER PRIMARY KEY,
  offer_id         INTEGER REFERENCES offers(id) ON DELETE CASCADE,
  provider_org_id  INTEGER REFERENCES organizations(id) ON DELETE CASCADE,
  pricing_rule_id  INTEGER REFERENCES pricing_rules(id) ON DELETE SET NULL,
  token_plan_id    INTEGER REFERENCES token_plans(id) ON DELETE SET NULL,
  reserved_plan_id INTEGER REFERENCES reserved_tpm_plans(id) ON DELETE SET NULL,
  field_changed    TEXT NOT NULL,
  old_value        TEXT,
  new_value        TEXT,
  effective_at     TEXT,
  detected_at      TEXT NOT NULL,
  source_id        INTEGER REFERENCES source_references(id),
  review_status    TEXT NOT NULL DEFAULT 'auto_detected' CHECK (review_status IN ('auto_detected','manually_confirmed','rejected')),
  created_at       TEXT NOT NULL,
  -- 报价级事件必须有 offer；供应商级套餐事件必须有 provider_org；二者皆空的归属不明，禁止
  CHECK (offer_id IS NOT NULL OR provider_org_id IS NOT NULL)
);

INSERT INTO price_change_events_v8 (id, offer_id, provider_org_id, pricing_rule_id, field_changed, old_value, new_value, effective_at, detected_at, source_id, review_status, created_at)
SELECT e.id, e.offer_id, o.provider_org_id, e.pricing_rule_id, e.field_changed, e.old_value, e.new_value, e.effective_at, e.detected_at, e.source_id, e.review_status, e.created_at
FROM price_change_events e LEFT JOIN offers o ON o.id = e.offer_id;

DROP TABLE price_change_events;
ALTER TABLE price_change_events_v8 RENAME TO price_change_events;

CREATE INDEX idx_pce_offer_detected ON price_change_events(offer_id, detected_at DESC);
CREATE INDEX idx_pce_provider_detected ON price_change_events(provider_org_id, detected_at DESC);

PRAGMA user_version = 8;
