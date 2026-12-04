// 运行时数据源：构建期由 `npm run pipeline` 从 data/seed.json 生成 data/export/*.json（gitignored），
// 这里直接 import，前端无需数据库即可静态导出。
import metaJson from '../../data/export/meta.json';
import offersJson from '../../data/export/offers.json';
import changesJson from '../../data/export/changes.json';
import sourcesJson from '../../data/export/sources.json';
import organizationsJson from '../../data/export/organizations.json';
import modelsJson from '../../data/export/models.json';
import reservedPlansJson from '../../data/export/reserved_plans.json';

export type BillingMode = 'on_demand' | 'tiered' | 'peak_offpeak' | 'batch' | 'cache' | 'subscription';
export type OrgType = 'cloud' | 'model_vendor' | 'aggregator' | 'telecom' | 'vertical' | 'third_party_relay';
export type Currency = 'CNY' | 'USD';
export type MicroField =
  | 'input_price_micro'
  | 'output_price_micro'
  | 'cache_hit_input_micro'
  | 'cache_write_micro'
  | 'batch_input_micro'
  | 'batch_output_micro'
  | 'peak_multiplier_micro'
  | 'offpeak_multiplier_micro';

export const MICRO_FIELDS: MicroField[] = [
  'input_price_micro',
  'output_price_micro',
  'cache_hit_input_micro',
  'cache_write_micro',
  'batch_input_micro',
  'batch_output_micro',
  'peak_multiplier_micro',
  'offpeak_multiplier_micro',
];

export interface SourceRef {
  id: number;
  seed_key: string;
  url: string;
  publisher: string | null;
  source_type: 'official_pricing' | 'official_docs' | 'vendor_submitted' | 'manual_review';
  captured_at: string | null;
  fetch_status: 'never' | 'ok' | 'stale';
}

export interface PricingRule {
  id: number;
  seed_key: string;
  billing_mode: BillingMode;
  unit: 'per_1m_tokens';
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
  free_quota_desc: string | null;
  currency: Currency;
  fx_rate_micro: number;
  verified_at: string;
  verified_by: 'auto' | 'manual';
  valid_from: string | null;
  valid_to: string | null;
  /** 人工锁定：自动采集不会覆盖这条价格 */
  locked: boolean;
  source: SourceRef;
}

export interface ServiceAttrs {
  sla_percent_micro: number | null;
  sla_scope_note: string | null;
  rate_limit_tpm: number | null;
  rate_limit_rpm: number | null;
  p95_latency_ms: number | null;
  private_deployment: 0 | 1 | null;
  audit_log: 0 | 1 | null;
  compliance_notes: string | null;
  verified_at: string | null;
  verified_by: 'auto' | 'manual' | null;
  source: { url: string; publisher: string | null; source_type: string } | null;
}

export interface Provider {
  id: number;
  seed_key: string;
  name: string;
  type: OrgType;
  official_site: string | null;
  notes: string | null;
}

export interface ModelRef {
  id: number;
  seed_key: string;
  canonical_id: string;
  display_name: string;
  context_window: number | null;
  modalities: string[];
  aliases: string[];
  owner_org_id: number | null;
}

export interface Offer {
  id: number;
  slug: string;
  seed_key: string;
  provider_model_id: string | null;
  deployment: 'public_api' | 'private' | 'hybrid';
  direct_connect_cn: 0 | 1 | null;
  invoice_support: 0 | 1 | null;
  data_retention: string | null;
  status: 'active' | 'deprecated' | 'stale';
  provider: Provider;
  model: ModelRef;
  pricing_rules: PricingRule[];
  service_attributes: ServiceAttrs | null;
}

export interface ChangeEvent {
  id: number;
  offer_id: number;
  offer_slug: string;
  provider_name: string;
  model_name: string;
  provider_model_id: string | null;
  rule_seed_key: string | null;
  billing_mode: BillingMode | null;
  field_changed: string;
  old_value: string | null;
  new_value: string | null;
  effective_at: string | null;
  detected_at: string;
  source_url: string | null;
  source_publisher: string | null;
  review_status: 'auto_detected' | 'manually_confirmed' | 'rejected';
}

export interface SourceStatus {
  id: number;
  seed_key: string;
  url: string;
  publisher: string | null;
  source_type: string;
  captured_at: string | null;
  fetch_status: 'never' | 'ok' | 'stale';
  last_error: string | null;
  last_fetched_at: string | null;
  min_facts: number;
  shrink_tolerance: number;
  last_fact_count: number | null;
}

export interface Organization {
  id: number;
  seed_key: string;
  name: string;
  type: OrgType;
  official_site: string | null;
  notes: string | null;
}

export interface ModelIndexItem {
  id: number;
  seed_key: string;
  canonical_id: string;
  display_name: string;
  context_window: number | null;
  modalities: string[];
  aliases: string[];
  provider_aliases: string[];
  active_offers: number;
}

export interface Meta {
  snapshot_date: string;
  generated_at: string;
  data_notice: string | null;
  fx_rates: { USD?: number; as_of?: string; source?: string } | null;
  counts: { organizations: number; models: number; offers: number; pricing_rules: number; reserved_plans: number; change_events: number };
}

/** 预留吞吐（TPM 预留）套餐：预留 TPM 配额 + 月费，区别于按量/订阅的每百万 token 单价 */
export interface ReservedPlan {
  id: number;
  seed_key: string;
  offer_id: number;
  offer_slug: string;
  provider_seed_key: string;
  provider_name: string;
  provider_type: OrgType;
  model_name: string;
  plan_name: string;
  reserved_tpm: number | null;
  monthly_fee_micro: number | null;
  currency: Currency;
  fx_rate_micro: number;
  billing_cycle: string | null;
  commitment_note: string | null;
  notes: string | null;
  verified_at: string;
  verified_by: 'auto' | 'manual';
  source: { url: string; publisher: string | null; source_type: string } | null;
}

const cast = <T>(v: unknown): T => v as T;

export const META = cast<Meta>(metaJson);
export const OFFERS = cast<Offer[]>(offersJson);
export const CHANGES = cast<ChangeEvent[]>(changesJson);
export const SOURCES = cast<SourceStatus[]>(sourcesJson);
export const ORGANIZATIONS = cast<Organization[]>(organizationsJson);
export const MODELS = cast<ModelIndexItem[]>(modelsJson);
export const RESERVED_PLANS = cast<ReservedPlan[]>(reservedPlansJson);

/** USD → CNY 汇率（1 USD = x CNY），缺省 7.1 */
export function usdToCny(): number {
  return META.fx_rates?.USD ?? 7.1;
}

export function findOffer(slug: string): Offer | undefined {
  return OFFERS.find((o) => o.slug === slug);
}

/** 同一 model 下的全部 offer（含各供应商） */
export function offersByModel(modelId: number): Offer[] {
  return OFFERS.filter((o) => o.model.id === modelId);
}

export const REPO = (process.env.NEXT_PUBLIC_REPO ?? '').replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '');
