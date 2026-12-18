import type { DB } from './index';
import { MICRO_FIELDS, type MicroField } from './seed';

export interface OfferFilters {
  modelIds?: number[];
  orgType?: string;
  directConnect?: boolean;
  invoice?: boolean;
  deployment?: string;
  billingMode?: string;
  currency?: 'CNY' | 'USD';
  now?: string;
}

/** getOffersWithPricing 的一行 = 一个 offer × 一个有效计费变体（无有效报价的 offer 产生一行 rule 为 NULL 的记录）。 */
export interface OfferRow {
  offer_id: number;
  offer_seed_key: string | null;
  provider_model_id: string;
  deployment: 'public_api' | 'private' | 'hybrid';
  direct_connect_cn: 0 | 1 | null;
  invoice_support: 0 | 1 | null;
  data_retention: string | null;
  status: 'active' | 'deprecated' | 'stale';
  org_id: number;
  org_seed_key: string | null;
  org_name: string;
  org_type: string;
  org_official_site: string | null;
  org_notes: string | null;
  model_id: number;
  model_seed_key: string | null;
  canonical_id: string;
  display_name: string;
  context_window: number | null;
  modalities: string;
  model_aliases: string;
  owner_org_id: number | null;
  rule_id: number | null;
  rule_seed_key: string | null;
  unit: 'per_1m_tokens' | null;
  billing_mode: string | null;
  tier_min_tokens: number | null;
  tier_max_tokens: number | null;
  input_price_micro: number | null;
  output_price_micro: number | null;
  cache_hit_input_micro: number | null;
  cache_write_micro: number | null;
  batch_input_micro: number | null;
  batch_output_micro: number | null;
  peak_multiplier_micro: number | null;
  offpeak_multiplier_micro: number | null;
  offpeak_input_micro: number | null;
  offpeak_output_micro: number | null;
  offpeak_cache_hit_micro: number | null;
  free_quota_desc: string | null;
  currency: 'CNY' | 'USD' | null;
  fx_rate_micro: number | null;
  verified_at: string | null;
  verified_by: 'auto' | 'manual' | null;
  valid_from: string | null;
  valid_to: string | null;
  source_id: number | null;
  source_seed_key: string | null;
  source_url: string | null;
  source_publisher: string | null;
  source_type: string | null;
  source_captured_at: string | null;
  source_fetch_status: 'never' | 'ok' | 'stale' | null;
  sla_percent_micro: number | null;
  sla_scope_note: string | null;
  rate_limit_tpm: number | null;
  rate_limit_rpm: number | null;
  p95_latency_ms: number | null;
  private_deployment: 0 | 1 | null;
  audit_log: 0 | 1 | null;
  compliance_notes: string | null;
  sa_verified_at: string | null;
  sa_verified_by: 'auto' | 'manual' | null;
  sa_source_url: string | null;
  sa_source_publisher: string | null;
  sa_source_type: string | null;
}

const OFFER_SELECT = `
SELECT
  o.id AS offer_id, o.seed_key AS offer_seed_key, o.provider_model_id, o.deployment, o.direct_connect_cn, o.invoice_support, o.data_retention, o.status,
  org.id AS org_id, org.seed_key AS org_seed_key, org.name AS org_name, org.type AS org_type, org.official_site AS org_official_site, org.notes AS org_notes,
  m.id AS model_id, m.seed_key AS model_seed_key, m.canonical_id, m.display_name, m.context_window, m.modalities, m.aliases AS model_aliases, m.owner_org_id,
  pr.id AS rule_id, pr.seed_key AS rule_seed_key, pr.unit, pr.billing_mode, pr.tier_min_tokens, pr.tier_max_tokens,
  pr.input_price_micro, pr.output_price_micro, pr.cache_hit_input_micro, pr.cache_write_micro, pr.batch_input_micro, pr.batch_output_micro,
  pr.peak_multiplier_micro, pr.offpeak_multiplier_micro, pr.offpeak_input_micro, pr.offpeak_output_micro, pr.offpeak_cache_hit_micro, pr.free_quota_desc, pr.currency, pr.fx_rate_micro, pr.verified_at, pr.verified_by, pr.valid_from, pr.valid_to,
  src.id AS source_id, src.seed_key AS source_seed_key, src.url AS source_url, src.publisher AS source_publisher, src.source_type, src.captured_at AS source_captured_at, src.fetch_status AS source_fetch_status,
  sa.sla_percent_micro, sa.sla_scope_note, sa.rate_limit_tpm, sa.rate_limit_rpm, sa.p95_latency_ms, sa.private_deployment, sa.audit_log, sa.compliance_notes,
  sa.verified_at AS sa_verified_at, sa.verified_by AS sa_verified_by,
  ssrc.url AS sa_source_url, ssrc.publisher AS sa_source_publisher, ssrc.source_type AS sa_source_type
FROM offers o
JOIN organizations org ON org.id = o.provider_org_id
JOIN models m ON m.id = o.model_id
-- 生效时间窗在 SQL 里按毫秒时间戳判断：含 valid_from、不含 valid_to，且与 ISO 字符串精度无关。
-- strftime('%s', …) 解析失败（非法时间串）时返回 NULL，比较结果为 NULL → 该规则被排除。
LEFT JOIN pricing_rules pr ON pr.offer_id = o.id
  AND (pr.valid_from IS NULL OR CAST(strftime('%s', pr.valid_from) AS INTEGER) * 1000 <= @nowMs)
  AND (pr.valid_to   IS NULL OR CAST(strftime('%s', pr.valid_to)   AS INTEGER) * 1000 >  @nowMs)
LEFT JOIN source_references src ON src.id = pr.source_id
LEFT JOIN service_attributes sa ON sa.offer_id = o.id
LEFT JOIN source_references ssrc ON ssrc.id = sa.source_id
WHERE o.status = 'active'`;

/**
 * 比价主查询：offers JOIN organizations/models，LEFT JOIN 有效报价 / 服务属性 / 来源。
 * 返回多行/offer，前端按 offer_id 分组。这里不做评分与排序（加权和排序在应用层完成）。
 */
export function buildOfferQuery(filters: OfferFilters = {}): { sql: string; params: Record<string, unknown> } {
  const where: string[] = [];
  // nowMs 与 SQL 里的 strftime 比较配套（毫秒时间戳）；filters.now 可按测试注入
  const nowMs = Date.parse(filters.now ?? new Date().toISOString());
  if (Number.isNaN(nowMs)) throw new Error(`无效的 now 时间：${String(filters.now)}`);
  const params: Record<string, unknown> = { nowMs };
  if (filters.modelIds && filters.modelIds.length) {
    const ids = filters.modelIds.map((id, i) => {
      params[`m${i}`] = id;
      return `@m${i}`;
    });
    where.push(`o.model_id IN (${ids.join(',')})`);
  }
  if (filters.orgType) {
    params.orgType = filters.orgType;
    where.push(`org.type = @orgType`);
  }
  if (filters.directConnect) where.push(`o.direct_connect_cn = 1`);
  if (filters.invoice) where.push(`o.invoice_support = 1`);
  if (filters.deployment) {
    params.deployment = filters.deployment;
    where.push(`o.deployment = @deployment`);
  }
  if (filters.billingMode) {
    params.billingMode = filters.billingMode;
    where.push(`pr.billing_mode = @billingMode`);
  }
  if (filters.currency) {
    params.currency = filters.currency;
    where.push(`pr.currency = @currency`);
  }
  const sql = `${OFFER_SELECT}${where.length ? `\n  AND ${where.join('\n  AND ')}` : ''}
ORDER BY o.id, pr.billing_mode`;
  return { sql, params };
}

export function getOffersWithPricing(db: DB, filters: OfferFilters = {}): OfferRow[] {
  const { sql, params } = buildOfferQuery(filters);
  return db.prepare(sql).all(params) as OfferRow[];
}

export const MODEL_HIT_SELECT = `SELECT m.id, m.seed_key, m.canonical_id, m.display_name, m.context_window, m.modalities, m.aliases, m.owner_org_id, org.name AS owner_org_name,
               (SELECT COUNT(*) FROM offers o WHERE o.model_id = m.id AND o.status = 'active') AS active_offers`;

/** 按模型搜索：display_name / canonical_id / 别名 JSON 文本用 LIKE；供应商别名走 model_aliases 倒排表（UNION 分支驱动自别名表），不用 json_each。 */
export function searchModels(db: DB, keyword: string, limit = 50): ModelHit[] {
  const escaped = keyword.trim().replace(/[%_]/g, (m) => `\\${m}`);
  const kw = `%${escaped}%`;
  return db
    .prepare(
      `${MODEL_HIT_SELECT}
        FROM models m LEFT JOIN organizations org ON org.id = m.owner_org_id
        WHERE m.display_name LIKE @kw ESCAPE '\\' OR m.canonical_id LIKE @kw ESCAPE '\\' OR m.aliases LIKE @kw ESCAPE '\\'
        UNION
        ${MODEL_HIT_SELECT}
        FROM model_aliases a JOIN models m ON m.id = a.model_id LEFT JOIN organizations org ON org.id = m.owner_org_id
        WHERE a.alias LIKE @kw ESCAPE '\\'
        ORDER BY active_offers DESC, display_name
        LIMIT @limit`,
    )
    .all({ kw, limit }) as ModelHit[];
}

export const ALIAS_SEARCH_SQL = `SELECT m.id FROM model_aliases a JOIN models m ON m.id = a.model_id WHERE a.alias LIKE @kw ESCAPE '\\'`;
export interface ModelHit {
  id: number;
  seed_key: string | null;
  canonical_id: string;
  display_name: string;
  context_window: number | null;
  modalities: string;
  aliases: string;
  owner_org_id: number | null;
  owner_org_name: string | null;
  active_offers: number;
}

export interface ChangeEventRow {
  id: number;
  /** 供应商级事件（Token Plan / 预留套餐的档位变化）不属于任何报价，offer 相关字段为 null */
  offer_id: number | null;
  offer_seed_key: string | null;
  provider_model_id: string | null;
  org_name: string | null;
  display_name: string | null;
  pricing_rule_id: number | null;
  rule_seed_key: string | null;
  billing_mode: string | null;
  field_changed: string;
  old_value: string | null;
  new_value: string | null;
  effective_at: string | null;
  detected_at: string;
  source_id: number | null;
  source_url: string | null;
  source_publisher: string | null;
  review_status: 'auto_detected' | 'manually_confirmed' | 'rejected';
  created_at: string;
}

/** 某 offer 的变更时间线：按 detected_at 倒序取最近 50 条（走 idx_pce_offer_detected）。 */
export function getChangeTimeline(db: DB, offerId: number, limit = 50): ChangeEventRow[] {
  return db
    .prepare(
      `SELECT e.id, e.offer_id, o.seed_key AS offer_seed_key, o.provider_model_id, org.name AS org_name, m.display_name,
              e.pricing_rule_id, pr.seed_key AS rule_seed_key, pr.billing_mode, e.field_changed, e.old_value, e.new_value,
              e.effective_at, e.detected_at, e.source_id, src.url AS source_url, src.publisher AS source_publisher, e.review_status, e.created_at
       FROM price_change_events e
       JOIN offers o ON o.id = e.offer_id
       JOIN organizations org ON org.id = o.provider_org_id
       JOIN models m ON m.id = o.model_id
       LEFT JOIN pricing_rules pr ON pr.id = e.pricing_rule_id
       LEFT JOIN source_references src ON src.id = e.source_id
       WHERE e.offer_id = @offerId
       ORDER BY e.detected_at DESC
       LIMIT @limit`,
    )
    .all({ offerId, limit }) as ChangeEventRow[];
}

/**
 * 全部变更事件，按 detected_at 倒序。
 * 必须用 LEFT JOIN 关联报价：Token Plan / 预留套餐的档位变化是「供应商级」事件，没有 offer_id，
 * 用内连接会把它们整批丢掉（口径与 src/db/export.ts 的静态导出保持一致）。
 * limit 传 null 表示不截断。
 */
export function getAllChangeEvents(db: DB, limit: number | null = 2000): ChangeEventRow[] {
  return db
    .prepare(
      `SELECT e.id, e.offer_id, o.seed_key AS offer_seed_key, o.provider_model_id, org.name AS org_name, m.display_name,
               e.pricing_rule_id, pr.seed_key AS rule_seed_key, pr.billing_mode, e.field_changed, e.old_value, e.new_value,
               e.effective_at, e.detected_at, e.source_id, src.url AS source_url, src.publisher AS source_publisher, e.review_status, e.created_at
        FROM price_change_events e
        LEFT JOIN offers o ON o.id = e.offer_id
        LEFT JOIN organizations org ON org.id = COALESCE(e.provider_org_id, o.provider_org_id)
        LEFT JOIN models m ON m.id = o.model_id
        LEFT JOIN pricing_rules pr ON pr.id = e.pricing_rule_id
        LEFT JOIN source_references src ON src.id = e.source_id
        ORDER BY e.detected_at DESC, e.id DESC
        ${limit == null ? '' : 'LIMIT @limit'}`,
    )
    .all(...(limit == null ? [] : [{ limit }])) as ChangeEventRow[];
}

export function isMicroField(f: string): f is MicroField {
  return (MICRO_FIELDS as readonly string[]).includes(f);
}
