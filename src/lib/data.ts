// 运行时数据源：构建期由 `npm run pipeline` 从 data/seed.json 生成 data/export/*.json（gitignored），
// 这里直接 import，前端无需数据库即可静态导出。
import metaJson from '../../data/export/meta.json';
import offersJson from '../../data/export/offers.json';
import changesJson from '../../data/export/changes.json';
import sourcesJson from '../../data/export/sources.json';
import organizationsJson from '../../data/export/organizations.json';
import modelsJson from '../../data/export/models.json';
import reservedPlansJson from '../../data/export/reserved_plans.json';
import tokenPlansJson from '../../data/export/token_plans.json';

// 枚举只在 src/lib/billing.ts 定义一次，这里统一转出，供页面按 '@/lib/data' 引入（保持既有 import 路径）
export type { BillingMode, Currency, Deployment, OrgType, PlanAudience, ReviewStatus, SourceType } from './billing';
export { BILLING_MODES, CURRENCIES, DEPLOYMENTS, ORG_TYPES, PLAN_AUDIENCES, PLAN_AUDIENCE_LABELS, REVIEW_STATUSES, SOURCE_TYPES, isBillingMode, isCurrency, isOrgType } from './billing';
import type { BillingMode, Currency, Deployment, OrgType, PlanAudience } from './billing';

export type MicroField =
  | 'input_price_micro'
  | 'output_price_micro'
  | 'cache_hit_input_micro'
  | 'cache_write_micro'
  | 'batch_input_micro'
  | 'batch_output_micro'
  | 'peak_multiplier_micro'
  | 'offpeak_multiplier_micro'
  | 'offpeak_input_micro'
  | 'offpeak_output_micro'
  | 'offpeak_cache_hit_micro';

export const MICRO_FIELDS: MicroField[] = [
  'input_price_micro',
  'output_price_micro',
  'cache_hit_input_micro',
  'cache_write_micro',
  'batch_input_micro',
  'batch_output_micro',
  'peak_multiplier_micro',
  'offpeak_multiplier_micro',
  'offpeak_input_micro',
  'offpeak_output_micro',
  'offpeak_cache_hit_micro',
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
  /** 只核到闲时某一维度的显式闲时价（D07）；没填的维度按「高峰价 × 闲时倍率」或记缺口 */
  offpeak_input_micro: number | null;
  offpeak_output_micro: number | null;
  offpeak_cache_hit_micro: number | null;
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
  /** 所属集团（如 阿里巴巴）：云厂商与其模型厂商同属一家母公司时有值 */
  parent_group: string | null;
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
  deployment: Deployment;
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
  /** 报价级事件才有；供应商级套餐事件（Token Plan / TPM 预留）为 null */
  offer_id: number | null;
  offer_slug: string | null;
  provider_name: string | null;
  provider_type: OrgType | null;
  model_name: string | null;
  /** 供应商级套餐名称（Token Plan / TPM 预留），仅在对应事件上有值 */
  token_plan_name: string | null;
  reserved_plan_name: string | null;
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
  parent_group: string | null;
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
  owner_org_id: number | null;
  active_offers: number;
}

export interface Meta {
  snapshot_date: string;
  generated_at: string;
  data_notice: string | null;
  fx_rates: { USD?: number; as_of?: string; source?: string } | null;
  /** selling_organizations = 有报价的供应商数（不含只做研发、未收录报价的模型厂商） */
  counts: { organizations: number; selling_organizations: number; models: number; offers: number; pricing_rules: number; reserved_plans: number; token_plans: number; change_events: number };
}

/** 预留吞吐（TPM 预留）套餐：预留 TPM 配额 + 月费，区别于按量/订阅的每百万 token 单价 */
export interface ReservedPlan {
  id: number;
  seed_key: string;
  provider_org_id: number;
  offer_id: number | null;
  offer_slug: string | null;
  provider_seed_key: string;
  provider_name: string;
  provider_type: OrgType;
  model_name: string | null;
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

/** Token Plan（订阅 / 套餐）的一个档位：供应商按月售卖的 Token / 积分额度，可选绑定某个厂商模型（offer） */
export interface TokenPlan {
  id: number;
  seed_key: string;
  provider: Provider;
  offer_id: number | null;
  offer: { id: number; slug: string; provider_model_id: string; model: ModelRef } | null;
  audience: PlanAudience;
  /** 系列名：同一供应商下同一系列的档位在页面里展示为一张表 */
  series: string;
  /** 系列的口径说明（计费规则、限制） */
  series_note: string | null;
  name: string;
  region: string | null;
  /** 月费（原价） */
  monthly_fee_micro: number | null;
  /** 活动价 */
  promo_monthly_fee_micro: number | null;
  currency: Currency;
  fx_rate_micro: number;
  /** 套餐内每月的 Token 额度 */
  monthly_tokens: number | null;
  /** 套餐内每月的积分额度 */
  monthly_points: number | null;
  /** 活动赠送的积分（不包含在 monthly_points 里） */
  bonus_points: number | null;
  /** 套餐内按量单价（每百万 token），只有绑定了 offer 的套餐有值 */
  input_price_micro: number | null;
  output_price_micro: number | null;
  cache_hit_input_micro: number | null;
  /** 夜间 / 闲时倍率（倍率 × 1e6，0.3 倍 = 300_000） */
  offpeak_multiplier_micro: number | null;
  offpeak_window: string | null;
  /** 包年折扣（折 × 1e6，例如「4 折」= 4_000_000） */
  annual_discount_micro: number | null;
  /** 叠加后最低折扣（折 × 1e6，例如「1.2 折」= 1_200_000） */
  stacked_discount_micro: number | null;
  /** 超出套餐部分是否按量计费 */
  overage_on_demand: 0 | 1 | null;
  notes: string | null;
  verified_at: string;
  verified_by: 'auto' | 'manual';
  source: SourceRef;
}

/**
 * 导出的 JSON 是构建期生成的产物，TypeScript 拿不到运行时保证：
 * 之前只用 `as` 断言，字段缺失/改名时页面会静默渲染出 undefined（REVIEW 4.8）。
 * 这里做一层最小但有效的运行时校验：形状不对就带着「怎么修」的提示直接失败。
 */
function expectArray<T>(name: string, value: unknown, required: readonly string[]): T[] {
  const hint = `data/export/${name}.json 结构不符，请先运行 \`npm run pipeline\` 重新生成导出数据`;
  if (!Array.isArray(value)) throw new Error(`${hint}（当前不是数组）`);
  value.forEach((item, i) => {
    if (item == null || typeof item !== 'object') throw new Error(`${hint}（[${i}] 不是对象）`);
    const row = item as Record<string, unknown>;
    for (const f of required) {
      if (!(f in row)) throw new Error(`${hint}（[${i}] 缺少字段 ${f}）`);
    }
  });
  return value as T[];
}

const OFFER_REQUIRED = ['id', 'slug', 'seed_key', 'status', 'deployment', 'provider', 'model', 'pricing_rules'] as const;
const RULE_REQUIRED = ['id', 'seed_key', 'billing_mode', 'currency', 'fx_rate_micro', 'verified_at', 'source'] as const;

function expectOffers(value: unknown): Offer[] {
  const offers = expectArray<Offer>('offers', value, OFFER_REQUIRED);
  offers.forEach((o, i) => {
    if (!o.provider || typeof o.provider !== 'object') throw new Error(`data/export/offers.json[${i}].provider 缺失，请先运行 \`npm run pipeline\``);
    if (!o.model || typeof o.model !== 'object') throw new Error(`data/export/offers.json[${i}].model 缺失，请先运行 \`npm run pipeline\``);
    expectArray<PricingRule>(`offers.json[${i}].pricing_rules`, o.pricing_rules, RULE_REQUIRED);
  });
  return offers;
}

export const META = metaJson as unknown as Meta;
export const OFFERS = expectOffers(offersJson);
export const CHANGES = expectArray<ChangeEvent>('changes', changesJson, ['id', 'offer_id', 'field_changed', 'detected_at']);
export const SOURCES = expectArray<SourceStatus>('sources', sourcesJson, ['id', 'seed_key', 'url', 'fetch_status']);
export const ORGANIZATIONS = expectArray<Organization>('organizations', organizationsJson, ['id', 'seed_key', 'name', 'type']);
export const MODELS = expectArray<ModelIndexItem>('models', modelsJson, ['id', 'seed_key', 'canonical_id', 'display_name']);
export const RESERVED_PLANS = expectArray<ReservedPlan>('reserved_plans', reservedPlansJson, ['id', 'seed_key', 'offer_id', 'plan_name', 'verified_at']);
export const TOKEN_PLANS = expectArray<TokenPlan>('token_plans', tokenPlansJson, ['id', 'seed_key', 'provider', 'audience', 'series', 'name', 'source', 'verified_at']);

/**
 * 有报价的模型：模型目录、词元市场的模型选择和各处「N 个模型」默认只统计这些。
 * 没有任何报价的模型（本站尚未收录售价）默认隐藏，只在模型厂商页和模型详情页可见。
 */
export const LISTED_MODELS: ModelIndexItem[] = (() => {
  const ids = new Set(OFFERS.map((o) => o.model.id));
  return MODELS.filter((m) => ids.has(m.id));
})();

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
