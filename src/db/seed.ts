import type { DB } from './index';
import { nowUtc } from './index';
import { BILLING_MODES, CURRENCIES, DEPLOYMENTS, ORG_TYPES, PLAN_AUDIENCES, SOURCE_TYPES, type BillingMode, type PlanAudience } from '../lib/billing';

/**
 * seed.json 的形状（与 data/seed.json 一一对应）。
 * 所有对象带 _key 临时键（如 "org:zhipu"），导入时先插入拿自增 ID，再回填外键引用。
 */
export interface SeedFile {
  snapshot_date: string;
  data_notice?: string;
  fx_rates?: { USD?: number; as_of?: string; source?: string };
  sources: SeedSource[];
  organizations: SeedOrg[];
  models: SeedModel[];
  offers: SeedOffer[];
  pricing_rules: SeedRule[];
  service_attributes: SeedServiceAttrs[];
  /** 预留吞吐（TPM 预留）套餐；可选字段，缺失时视为空数组 */
  reserved_tpm_plans?: SeedReservedPlan[];
  /** Token Plan（订阅 / 套餐）档位；可选字段，缺失时视为空数组 */
  token_plans?: SeedTokenPlan[];
}

export interface SeedSource {
  _key: string;
  url: string;
  publisher?: string | null;
  source_type: 'official_pricing' | 'official_docs' | 'vendor_submitted' | 'manual_review';
  captured_at?: string | null;
  raw_snapshot_ref?: string | null;
  min_facts?: number;
  shrink_tolerance?: number;
}
export interface SeedOrg {
  _key: string;
  name: string;
  type: 'cloud' | 'model_vendor' | 'aggregator' | 'telecom' | 'vertical' | 'third_party_relay';
 official_site?: string | null;
 notes?: string | null;
  /** 所属集团：云厂商与其模型厂商同属一家母公司时填写（如 阿里云百炼 / 通义千问 → 阿里巴巴），仅用于展示 */
  parent_group?: string | null;
}
export interface SeedModel {
 _key: string;
 canonical_id: string;
 display_name: string;
  /** 模型研发方：必须是 type=model_vendor 的供应商（导入时校验），必填 */
 owner_org?: string | null;
  context_window?: number | null;
  modalities?: string[];
  aliases?: string[];
}
export interface SeedOffer {
  _key: string;
  provider_org: string;
  model: string;
  provider_model_id: string;
  deployment: 'public_api' | 'private' | 'hybrid';
  direct_connect_cn?: 0 | 1 | null;
  invoice_support?: 0 | 1 | null;
  data_retention?: string | null;
  status: 'active' | 'deprecated' | 'stale';
}
export interface SeedRule {
  _key: string;
  offer: string;
  billing_mode: BillingMode;
  unit?: 'per_1m_tokens';
  tier_min_tokens?: number | null;
  tier_max_tokens?: number | null;
  input_price_micro?: number | null;
  output_price_micro?: number | null;
  cache_hit_input_micro?: number | null;
  cache_write_micro?: number | null;
  batch_input_micro?: number | null;
  batch_output_micro?: number | null;
  peak_multiplier_micro?: number | null;
  offpeak_multiplier_micro?: number | null;
  /** 只核到闲时某一维度时的显式闲时价（如仅知「空闲输出 4 元」）；填了就不再按倍率折算该维度（D07） */
  offpeak_input_micro?: number | null;
  offpeak_output_micro?: number | null;
  offpeak_cache_hit_micro?: number | null;
  free_quota_desc?: string | null;
  currency: 'CNY' | 'USD';
  fx_rate_micro: number;
  source: string;
  verified_at: string;
  verified_by: 'auto' | 'manual';
  valid_from?: string | null;
  valid_to?: string | null;
  /** 人工锁定：自动采集不覆盖这条规则的价格（缺省 false） */
  locked?: boolean;
}
export interface SeedServiceAttrs {
  _key?: string;
  offer: string;
  sla_percent_micro?: number | null;
  sla_scope_note?: string | null;
  rate_limit_tpm?: number | null;
  rate_limit_rpm?: number | null;
  p95_latency_ms?: number | null;
  private_deployment?: 0 | 1 | null;
  audit_log?: 0 | 1 | null;
  compliance_notes?: string | null;
  source?: string | null;
  verified_at?: string | null;
  verified_by?: 'auto' | 'manual' | null;
}

/** 预留吞吐（TPM 预留）套餐：预留的 TPM 配额与月费，区别于按量/订阅的每百万 token 单价 */
export interface SeedReservedPlan {
  _key: string;
  /** 归属供应商，必填 */
  provider_org: string;
  /** 可选：绑定到具体厂商模型（报价） */
  offer?: string | null;
  plan_name: string;
  reserved_tpm?: number | null;
  /** 月费，微单位（1 元 = 1,000,000） */
  monthly_fee_micro?: number | null;
  currency: 'CNY' | 'USD';
  fx_rate_micro: number;
  /** 计费周期，如 "月"、"按年付费" */
  billing_cycle?: string | null;
  /** 承诺期限/预付说明，如 "包年 4 折，需预付" */
  commitment_note?: string | null;
  notes?: string | null;
  source: string;
  verified_at: string;
  verified_by: 'auto' | 'manual';
}

/**
 * Token Plan（订阅 / 套餐）的一个档位：供应商按月售卖的 Token / 积分额度。
 * 关联供应商；可选关联某个厂商模型（offer），报价被删除时关联自动置空、套餐保留。
 * 订阅不再作为 pricing_rules 的 billing_mode：套餐不是每百万 token 的单价。
 */
export interface SeedTokenPlan {
  _key: string;
  provider_org: string;
  offer?: string | null;
  /** personal 个人版 / enterprise 企业版 */
  audience: PlanAudience;
  /** 系列名：同一供应商下同一系列的档位在页面里展示为一张表，如 "个人版 · 通用 Token Plan" */
  series: string;
  /** 系列的口径说明（计费规则、限制），同一系列的档位应保持一致 */
  series_note?: string | null;
  name: string;
  region?: string | null;
  /** 月费（原价），微单位（1 元 = 1,000,000） */
  monthly_fee_micro?: number | null;
  /** 活动价，微单位；填写时必须同时有 monthly_fee_micro（原价） */
  promo_monthly_fee_micro?: number | null;
  currency: 'CNY' | 'USD';
  fx_rate_micro: number;
  /** 套餐内每月的 Token 额度 */
  monthly_tokens?: number | null;
  /** 套餐内每月的积分额度 */
  monthly_points?: number | null;
  /** 活动赠送的积分（不包含在 monthly_points 里） */
  bonus_points?: number | null;
  /** 套餐内按量单价（微单位 / 每百万 token），只有绑定了 offer 的套餐可填 */
  input_price_micro?: number | null;
  output_price_micro?: number | null;
  cache_hit_input_micro?: number | null;
  /** 夜间 / 闲时倍率（倍率 × 1e6，0.3 倍 = 300_000） */
  offpeak_multiplier_micro?: number | null;
  /** 夜间 / 闲时时段，如 "00:00–08:00" */
  offpeak_window?: string | null;
  /** 包年折扣（折 × 1e6，4 折 = 4_000_000） */
  annual_discount_micro?: number | null;
  /** 折扣叠加后最低折扣（折 × 1e6，1.2 折 = 1_200_000） */
  stacked_discount_micro?: number | null;
  /** 超出套餐部分是否按量计费 */
  overage_on_demand?: 0 | 1 | null;
  notes?: string | null;
  source: string;
  verified_at: string;
  verified_by: 'auto' | 'manual';
}

/** token_plans 里以微单位计的非负整数金额 / 倍率 / 折扣字段 */
export const TOKEN_PLAN_MICRO_FIELDS = [
  'monthly_fee_micro',
  'promo_monthly_fee_micro',
  'input_price_micro',
  'output_price_micro',
  'cache_hit_input_micro',
  'offpeak_multiplier_micro',
  'annual_discount_micro',
  'stacked_discount_micro',
] as const;

export interface SeedChangeEvent {
  /** 报价级事件必填；供应商级套餐事件（Token Plan / TPM 预留）可省略，改填 provider_org */
  offer?: string | null;
  /** 供应商级事件归属的供应商（报价级事件可省略，导入时从报价推出） */
  provider_org?: string | null;
  rule?: string | null;
  /** 供应商级套餐事件关联的套餐 _key（可选，用于在变更日志里定位具体档位） */
  token_plan?: string | null;
  reserved_plan?: string | null;
  field_changed: string;
  old_value: string | null;
  new_value: string | null;
  effective_at?: string | null;
  detected_at: string;
  source?: string | null;
  review_status?: 'auto_detected' | 'manually_confirmed' | 'rejected';
  created_at?: string;
}
export interface SeedCorrection {
  offer: string;
  field_name: string;
  suggested_value: string | null;
  source_url?: string | null;
  note?: string | null;
  contact_email?: string | null;
  status?: 'pending' | 'accepted' | 'rejected';
  created_at?: string;
}
export interface WorkerStateEntry {
  source: string;
  last_fact_count: number | null;
  fetch_status: 'never' | 'ok' | 'stale';
  last_error: string | null;
  last_fetched_at: string | null;
}

export const MICRO_FIELDS = [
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
] as const;
export type MicroField = (typeof MICRO_FIELDS)[number];

// 枚举只在 src/lib/billing.ts 定义一次（REVIEW 4.8）
export { BILLING_MODES, ORG_TYPES, SOURCE_TYPES };

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const KEY_RE = /^[a-z_]+:[A-Za-z0-9][A-Za-z0-9._-]*$/;

export class SeedValidationError extends Error {
  constructor(public readonly errors: string[]) {
    super(`种子数据校验失败（${errors.length} 处）：\n- ${errors.join('\n- ')}`);
    this.name = 'SeedValidationError';
  }
}

class Checker {
  errors: string[] = [];
  fail(ctx: string, msg: string) {
    this.errors.push(`[${ctx}] ${msg}`);
  }
  isInt(v: unknown): v is number {
    return typeof v === 'number' && Number.isSafeInteger(v);
  }
  micro(v: unknown, ctx: string, field: string, required = false) {
    if (v === undefined || v === null) {
      if (required) this.fail(ctx, `${field} 必填`);
      return null;
    }
    if (!this.isInt(v) || v < 0) this.fail(ctx, `${field} 必须是非负安全整数（微单位，禁止小数/REAL，也不得超出 2^53-1），当前为 ${JSON.stringify(v)}`);
  }
  bool(v: unknown, ctx: string, field: string) {
    if (v === undefined || v === null) return;
    if (v !== 0 && v !== 1) this.fail(ctx, `${field} 必须是 0/1 或 null`);
  }
  iso(v: unknown, ctx: string, field: string, required = false) {
    if (v === undefined || v === null) {
      if (required) this.fail(ctx, `${field} 必填（ISO 8601 UTC，如 2026-12-03T08:00:00Z）`);
      return;
    }
    if (typeof v !== 'string' || !ISO_UTC.test(v)) this.fail(ctx, `${field} 必须是 ISO 8601 UTC 字符串（如 2026-12-03T08:00:00Z），当前为 ${JSON.stringify(v)}`);
  }
  enum<T extends string>(v: unknown, ctx: string, field: string, allowed: readonly T[]) {
    if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) {
      this.fail(ctx, `${field} 必须是 ${allowed.join('/')}, 当前为 ${JSON.stringify(v)}`);
      return null;
    }
    return v as T;
  }
  key(v: unknown, ctx: string, field: string) {
    if (typeof v !== 'string' || !KEY_RE.test(v)) this.fail(ctx, `${field} 必须是形如 "offer:xxx" 的 _key，当前为 ${JSON.stringify(v)}`);
    return v as string;
  }
}

/** 导入 seed + 历史 + 纠错。全部在一个事务内：任一校验错误 → 整体拒入。 */
export function importSeed(db: DB, seed: SeedFile, extra: { changes?: SeedChangeEvent[]; corrections?: SeedCorrection[]; workerState?: WorkerStateEntry[] } = {}): ImportSummary {
  const c = new Checker();
  const now = nowUtc();
  const orgIds = new Map<string, number>();
  const modelIds = new Map<string, number>();
  const offerIds = new Map<string, number>();
  const ruleIds = new Map<string, number>();
  const sourceIds = new Map<string, number>();
  const tokenPlanIds = new Map<string, number>();
  const reservedPlanIds = new Map<string, number>();
  /** offer_id → provider_org_id：报价级变更事件导入时用它反推归属供应商 */
  const offerOrgId = new Map<number, number>();

  // ---------- 纯校验（不触碰数据库） ----------
  if (!seed || typeof seed !== 'object') throw new SeedValidationError(['seed 必须是对象']);
  if (typeof seed.snapshot_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(seed.snapshot_date)) c.fail('seed', 'snapshot_date 必须是 YYYY-MM-DD');
  for (const k of ['sources', 'organizations', 'models', 'offers', 'pricing_rules', 'service_attributes'] as const) {
    if (!Array.isArray(seed[k])) c.fail('seed', `${k} 必须是数组`);
  }
  if (seed.reserved_tpm_plans != null && !Array.isArray(seed.reserved_tpm_plans)) c.fail('seed', 'reserved_tpm_plans 必须是数组');
  const reservedPlans = seed.reserved_tpm_plans ?? [];
  if (seed.token_plans != null && !Array.isArray(seed.token_plans)) c.fail('seed', 'token_plans 必须是数组');
  const tokenPlans = seed.token_plans ?? [];
  if (c.errors.length) throw new SeedValidationError(c.errors);

  const dup = (arr: { _key?: unknown }[], label: string) => {
    const seen = new Set<string>();
    arr.forEach((o, i) => {
      const k = o?._key;
      if (typeof k !== 'string') return;
      if (seen.has(k)) c.fail(`${label}[${i}]`, `_key 重复：${k}`);
      seen.add(k);
    });
  };
  dup(seed.sources, 'sources');
  dup(seed.organizations, 'organizations');
  dup(seed.models, 'models');
  dup(seed.offers, 'offers');
  dup(seed.pricing_rules, 'pricing_rules');
  dup(reservedPlans, 'reserved_tpm_plans');
  dup(tokenPlans, 'token_plans');

  seed.sources.forEach((s, i) => {
    const ctx = `sources[${i}]`;
    c.key(s?._key, ctx, '_key');
    if (typeof s?.url !== 'string' || !/^https?:\/\//.test(s.url)) c.fail(ctx, 'url 必须是 http(s) 地址');
    c.enum(s?.source_type, ctx, 'source_type', SOURCE_TYPES);
    c.iso(s?.captured_at, ctx, 'captured_at');
    if (s?.min_facts !== undefined && s?.min_facts !== null && (!c.isInt(s.min_facts) || s.min_facts < 1)) c.fail(ctx, 'min_facts 必须是 ≥1 的整数');
    if (s?.shrink_tolerance !== undefined && s?.shrink_tolerance !== null && !(typeof s.shrink_tolerance === 'number' && s.shrink_tolerance > 0 && s.shrink_tolerance <= 1)) c.fail(ctx, 'shrink_tolerance 必须在 (0,1]');
  });
  seed.organizations.forEach((o, i) => {
    const ctx = `organizations[${i}]`;
    c.key(o?._key, ctx, '_key');
    if (typeof o?.name !== 'string' || !o.name.trim()) c.fail(ctx, 'name 必填');
   c.enum(o?.type, ctx, 'type', ORG_TYPES);
    if (o?.parent_group != null && (typeof o.parent_group !== 'string' || !o.parent_group.trim())) c.fail(ctx, 'parent_group 必须是非空字符串或 null');
 });
  seed.models.forEach((m, i) => {
    const ctx = `models[${i}]`;
    c.key(m?._key, ctx, '_key');
    if (typeof m?.canonical_id !== 'string' || !m.canonical_id.trim()) c.fail(ctx, 'canonical_id 必填');
    if (typeof m?.display_name !== 'string' || !m.display_name.trim()) c.fail(ctx, 'display_name 必填');
    c.key(m?.owner_org, ctx, 'owner_org');
    if (m?.context_window != null && (!c.isInt(m.context_window) || m.context_window <= 0)) c.fail(ctx, 'context_window 必须是正整数');
    for (const f of ['modalities', 'aliases'] as const) {
      const v = m?.[f];
      if (v !== undefined && v !== null && (!Array.isArray(v) || v.some((x) => typeof x !== 'string'))) c.fail(ctx, `${f} 必须是字符串数组`);
    }
  });
  seed.offers.forEach((o, i) => {
    const ctx = `offers[${i}]`;
    c.key(o?._key, ctx, '_key');
    c.key(o?.provider_org, ctx, 'provider_org');
    c.key(o?.model, ctx, 'model');
    if (typeof o?.provider_model_id !== 'string' || !o.provider_model_id.trim()) c.fail(ctx, 'provider_model_id 必填');
    c.enum(o?.deployment, ctx, 'deployment', DEPLOYMENTS);
    c.enum(o?.status, ctx, 'status', ['active', 'deprecated', 'stale'] as const);
    c.bool(o?.direct_connect_cn, ctx, 'direct_connect_cn');
    c.bool(o?.invoice_support, ctx, 'invoice_support');
  });
  seed.pricing_rules.forEach((r, i) => {
    const ctx = `pricing_rules[${i}]${r?._key ? `(${r._key})` : ''}`;
    c.key(r?._key, ctx, '_key');
    c.key(r?.offer, ctx, 'offer');
    c.enum(r?.billing_mode, ctx, 'billing_mode', BILLING_MODES);
    if (r?.unit !== undefined && r.unit !== null && r.unit !== 'per_1m_tokens') c.fail(ctx, 'unit 固定为 per_1m_tokens');
    for (const f of MICRO_FIELDS) c.micro(r?.[f], ctx, f);
    for (const f of ['tier_min_tokens', 'tier_max_tokens'] as const) {
      if (r?.[f] != null && (!c.isInt(r[f]) || r[f] < 0)) c.fail(ctx, `${f} 必须是非负整数`);
    }
    c.enum(r?.currency, ctx, 'currency', CURRENCIES);
    if (!c.isInt(r?.fx_rate_micro) || r!.fx_rate_micro <= 0) c.fail(ctx, 'fx_rate_micro 必须是正整数（1 单位币种 = ? 微 CNY；CNY 固定 1000000）');
    // CNY 是本位币：汇率只能是 1。写错会静默改变该规则所有价格折算后的数值。
    if (r?.currency === 'CNY' && r.fx_rate_micro !== 1_000_000) c.fail(ctx, `currency 为 CNY 时 fx_rate_micro 必须是 1000000，当前为 ${JSON.stringify(r.fx_rate_micro)}`);
    c.key(r?.source, ctx, 'source');
    // 硬性校验：每条报价必须带来源与核实时间，缺一拒入
    c.iso(r?.verified_at, ctx, 'verified_at', true);
    c.enum(r?.verified_by, ctx, 'verified_by', ['auto', 'manual'] as const);
    c.iso(r?.valid_from, ctx, 'valid_from');
    c.iso(r?.valid_to, ctx, 'valid_to');
    // 生效区间必须是正向的：valid_from 早于 valid_to，否则这条规则在任何时刻都不生效（等价于静默丢价）
    if (r?.valid_from != null && r?.valid_to != null && Date.parse(r.valid_from) >= Date.parse(r.valid_to)) c.fail(ctx, `valid_from（${r.valid_from}）必须早于 valid_to（${r.valid_to}）`);
    // 阶梯区间同理；只有阶梯计费才允许带阶梯字段，否则选档逻辑会拿到无意义的区间
    if (r?.billing_mode !== 'tiered' && (r?.tier_min_tokens != null || r?.tier_max_tokens != null)) c.fail(ctx, `只有 billing_mode=tiered 的规则可以填写 tier_min_tokens / tier_max_tokens`);
    if (r?.tier_min_tokens != null && r?.tier_max_tokens != null && r.tier_min_tokens >= r.tier_max_tokens) c.fail(ctx, `tier_min_tokens（${r.tier_min_tokens}）必须小于 tier_max_tokens（${r.tier_max_tokens}）`);
    // 峰谷规则的闲时价必须能表达：统一倍率成对出现，或者至少给了一个分维度的显式闲时价（D07）
    if (r?.billing_mode === 'peak_offpeak') {
      const hasDim = r.offpeak_input_micro != null || r.offpeak_output_micro != null || r.offpeak_cache_hit_micro != null;
      if (r.offpeak_multiplier_micro != null && r.peak_multiplier_micro == null) c.fail(ctx, `填了 offpeak_multiplier_micro 就必须同时填 peak_multiplier_micro（倍率是相对高峰价的，缺一侧会让估算按 1× 兜底）`);
      if (!hasDim && r.offpeak_multiplier_micro == null) c.fail(ctx, `峰谷规则没有任何闲时价：请成对填写 peak_multiplier_micro / offpeak_multiplier_micro，或至少填写一个 offpeak_*_micro`);
    }
    // 分维度闲时价只对峰谷规则有意义，写在按量 / 阶梯规则上会被静默忽略
    if (r?.billing_mode !== 'peak_offpeak' && (r?.offpeak_input_micro != null || r?.offpeak_output_micro != null || r?.offpeak_cache_hit_micro != null)) c.fail(ctx, `offpeak_input_micro / offpeak_output_micro / offpeak_cache_hit_micro 只适用于 billing_mode=peak_offpeak`);
    if (r?.locked !== undefined && typeof r.locked !== 'boolean') c.fail(ctx, 'locked 必须是 true/false');
  });
  seed.service_attributes.forEach((s, i) => {
    const ctx = `service_attributes[${i}]`;
    c.key(s?.offer, ctx, 'offer');
    c.micro(s?.sla_percent_micro, ctx, 'sla_percent_micro');
    // 可用性承诺不可能超过 100%（微单位 100000000）；多一位小数就是录入错误
    if (s?.sla_percent_micro != null && s.sla_percent_micro > 100_000_000) c.fail(ctx, `sla_percent_micro 不能超过 100%（100000000），当前为 ${JSON.stringify(s.sla_percent_micro)}`);
    for (const f of ['rate_limit_tpm', 'rate_limit_rpm', 'p95_latency_ms'] as const) {
      if (s?.[f] != null && (!c.isInt(s[f]) || s[f] < 0)) c.fail(ctx, `${f} 必须是非负整数或 null`);
    }
    c.bool(s?.private_deployment, ctx, 'private_deployment');
    c.bool(s?.audit_log, ctx, 'audit_log');
    if (s?.source != null) c.key(s.source, ctx, 'source');
    c.iso(s?.verified_at, ctx, 'verified_at');
    // verified_by 在类型上是可选的：只校验「给了就得合法」，不再要求必填（REVIEW 4.8）
    if (s?.verified_by != null) c.enum(s.verified_by, ctx, 'verified_by', ['auto', 'manual'] as const);
  });
  reservedPlans.forEach((p, i) => {
    const ctx = `reserved_tpm_plans[${i}]${p?._key ? `(${p._key})` : ''}`;
    c.key(p?._key, ctx, '_key');
    c.key(p?.provider_org, ctx, 'provider_org');
    if (p?.offer != null) c.key(p.offer, ctx, 'offer');
    if (typeof p?.plan_name !== 'string' || !p.plan_name.trim()) c.fail(ctx, 'plan_name 必填');
    for (const f of ['reserved_tpm'] as const) {
      if (p?.[f] != null && (!c.isInt(p[f]) || p[f]! <= 0)) c.fail(ctx, `${f} 必须是正整数或 null`);
    }
    c.micro(p?.monthly_fee_micro, ctx, 'monthly_fee_micro');
    c.enum(p?.currency, ctx, 'currency', CURRENCIES);
    if (!c.isInt(p?.fx_rate_micro) || p!.fx_rate_micro <= 0) c.fail(ctx, 'fx_rate_micro 必须是正整数');
    if (p?.source != null) c.key(p.source, ctx, 'source');
    c.iso(p?.verified_at, ctx, 'verified_at', true);
    c.enum(p?.verified_by, ctx, 'verified_by', ['auto', 'manual'] as const);
  });
  tokenPlans.forEach((p, i) => {
    const ctx = `token_plans[${i}]${p?._key ? `(${p._key})` : ''}`;
    c.key(p?._key, ctx, '_key');
    c.key(p?.provider_org, ctx, 'provider_org');
    if (p?.offer != null) c.key(p.offer, ctx, 'offer');
    c.enum(p?.audience, ctx, 'audience', PLAN_AUDIENCES);
    if (typeof p?.series !== 'string' || !p.series.trim()) c.fail(ctx, 'series 必填');
    if (typeof p?.name !== 'string' || !p.name.trim()) c.fail(ctx, 'name 必填');
    for (const f of ['series_note', 'region', 'offpeak_window', 'notes'] as const) {
      if (p?.[f] != null && (typeof p[f] !== 'string' || !p[f].trim())) c.fail(ctx, `${f} 必须是非空字符串或 null`);
    }
    for (const f of TOKEN_PLAN_MICRO_FIELDS) c.micro(p?.[f], ctx, f);
    for (const f of ['monthly_tokens', 'monthly_points', 'bonus_points'] as const) {
      if (p?.[f] != null && (!c.isInt(p[f]) || p[f]! <= 0)) c.fail(ctx, `${f} 必须是正整数或 null`);
    }
    c.bool(p?.overage_on_demand, ctx, 'overage_on_demand');
    if (p?.monthly_fee_micro == null && p?.monthly_tokens == null && p?.monthly_points == null) c.fail(ctx, 'monthly_fee_micro 与 monthly_tokens / monthly_points 至少填一项');
    if (p?.promo_monthly_fee_micro != null && p.monthly_fee_micro == null) c.fail(ctx, '填写 promo_monthly_fee_micro 时必须同时填写 monthly_fee_micro（原价）');
    c.enum(p?.currency, ctx, 'currency', CURRENCIES);
    if (!c.isInt(p?.fx_rate_micro) || p!.fx_rate_micro <= 0) c.fail(ctx, 'fx_rate_micro 必须是正整数');
    c.key(p?.source, ctx, 'source');
    c.iso(p?.verified_at, ctx, 'verified_at', true);
    c.enum(p?.verified_by, ctx, 'verified_by', ['auto', 'manual'] as const);
  });
  const changes = extra.changes ?? [];
  changes.forEach((e, i) => {
    const ctx = `change_events[${i}]`;
    // 报价级事件必须有 offer；供应商级套餐事件必须有 provider_org；两者都没有的事件归属不明
    if (e?.offer != null) c.key(e.offer, ctx, 'offer');
    if (e?.provider_org != null) c.key(e.provider_org, ctx, 'provider_org');
    if (e?.offer == null && e?.provider_org == null) c.fail(ctx, 'offer 与 provider_org 至少填一个');
    if (e?.rule != null) c.key(e.rule, ctx, 'rule');
    if (e?.token_plan != null) c.key(e.token_plan, ctx, 'token_plan');
    if (e?.reserved_plan != null) c.key(e.reserved_plan, ctx, 'reserved_plan');
    if (typeof e?.field_changed !== 'string' || !e.field_changed) c.fail(ctx, 'field_changed 必填');
    c.iso(e?.detected_at, ctx, 'detected_at', true);
    c.iso(e?.effective_at, ctx, 'effective_at');
    c.iso(e?.created_at, ctx, 'created_at');
    // 导出时默认值 auto_detected 会被省略（export.ts），INSERT 也会兜底为 auto_detected，因此这里允许缺省
    if (e?.review_status != null) c.enum(e.review_status, ctx, 'review_status', ['auto_detected', 'manually_confirmed', 'rejected'] as const);
    if (e?.source != null) c.key(e.source, ctx, 'source');
  });
  const corrections = extra.corrections ?? [];
  corrections.forEach((u, i) => {
    const ctx = `corrections[${i}]`;
    c.key(u?.offer, ctx, 'offer');
    if (typeof u?.field_name !== 'string' || !u.field_name) c.fail(ctx, 'field_name 必填');
    c.iso(u?.created_at, ctx, 'created_at');
    // 导出时默认值 pending 会被省略（export.ts），INSERT 也兜底为 pending，因此这里允许缺省（REVIEW F11：
    // 之前强制必填，导致「导出 → 再导入」一个 pending 纠错就整体校验失败）
    if (u?.status != null) c.enum(u.status, ctx, 'status', ['pending', 'accepted', 'rejected'] as const);
  });
  if (c.errors.length) throw new SeedValidationError(c.errors);

  // ---------- 引用完整性（键必须存在） ----------
  const orgKeys = new Set(seed.organizations.map((o) => o._key));
  const modelKeys = new Set(seed.models.map((m) => m._key));
  const offerKeys = new Set(seed.offers.map((o) => o._key));
  const ruleKeys = new Set(seed.pricing_rules.map((r) => r._key));
  const sourceKeys = new Set(seed.sources.map((s) => s._key));
  const tokenPlanKeys = new Set((seed.token_plans ?? []).map((p) => p._key));
  const reservedPlanKeys = new Set((seed.reserved_tpm_plans ?? []).map((p) => p._key));
  const ref = (v: string | null | undefined, set: Set<string>, ctx: string, field: string) => {
    if (v != null && !set.has(v)) c.fail(ctx, `${field} 引用了不存在的 _key：${v}`);
  };
 seed.models.forEach((m, i) => ref(m.owner_org, orgKeys, `models[${i}]`, 'owner_org'));
  // 模型研发方必须是「模型厂商」类型的供应商：云厂商（阿里云百炼等）只售卖模型，不拥有模型
  const orgTypeByKey = new Map(seed.organizations.map((o) => [o._key, o.type]));
  seed.models.forEach((m, i) => {
    if (m.owner_org == null) return;
    const t = orgTypeByKey.get(m.owner_org);
    if (t != null && t !== 'model_vendor') c.fail(`models[${i}]`, `owner_org 必须指向模型厂商（type=model_vendor）的供应商，但 ${m.owner_org} 的类型是 ${t}`);
  });
  seed.offers.forEach((o, i) => {
    ref(o.provider_org, orgKeys, `offers[${i}]`, 'provider_org');
    ref(o.model, modelKeys, `offers[${i}]`, 'model');
  });
  seed.pricing_rules.forEach((r, i) => {
    ref(r.offer, offerKeys, `pricing_rules[${i}]`, 'offer');
    ref(r.source, sourceKeys, `pricing_rules[${i}]`, 'source');
  });
  seed.service_attributes.forEach((s, i) => {
    ref(s.offer, offerKeys, `service_attributes[${i}]`, 'offer');
    ref(s.source, sourceKeys, `service_attributes[${i}]`, 'source');
  });
  reservedPlans.forEach((p, i) => {
    ref(p.provider_org, orgKeys, `reserved_tpm_plans[${i}]`, 'provider_org');
    ref(p.offer, offerKeys, `reserved_tpm_plans[${i}]`, 'offer');
    ref(p.source, sourceKeys, `reserved_tpm_plans[${i}]`, 'source');
  });
  tokenPlans.forEach((p, i) => {
    ref(p.provider_org, orgKeys, `token_plans[${i}]`, 'provider_org');
    ref(p.offer, offerKeys, `token_plans[${i}]`, 'offer');
    ref(p.source, sourceKeys, `token_plans[${i}]`, 'source');
  });
  // ---------- 归属一致性（引用的键都存在，但彼此对不上） ----------
  // 只查「键存在」不够：套餐可以挂到别家供应商的报价下、历史事件可以把报价 / 规则 / 套餐拼成
  // 现实中不存在的一组，导入后就会在页面上把价格算到错误的供应商头上（REVIEW F12）。
  const offerOrg = new Map(seed.offers.map((o) => [o._key, o.provider_org]));
  const ruleOwner = new Map(seed.pricing_rules.map((r) => [r._key, r.offer]));
  const tokenPlanByKey = new Map(tokenPlans.map((p) => [p._key, p]));
  const reservedPlanByKey = new Map(reservedPlans.map((p) => [p._key, p]));

  // 套餐是事实源的一部分：归属矛盾直接拒入，不做「丢弃并告警」
  const checkPlanOwner = (plan: { _key?: string; provider_org: string; offer?: string | null }, ctx: string) => {
    if (plan.offer == null) return;
    const owner = offerOrg.get(plan.offer);
    if (owner != null && owner !== plan.provider_org) c.fail(ctx, `provider_org（${plan.provider_org}）与所绑定报价 ${plan.offer} 的供应商（${owner}）不一致`);
  };
  reservedPlans.forEach((p, i) => checkPlanOwner(p, `reserved_tpm_plans[${i}]${p?._key ? `(${p._key})` : ''}`));
  tokenPlans.forEach((p, i) => checkPlanOwner(p, `token_plans[${i}]${p?._key ? `(${p._key})` : ''}`));

  /** 历史事件的归属是否自洽；返回问题描述，自洽时返回 null。引用的键不存在时不在这里报错（由 refOrDrop 处理）。 */
  const eventOwnerProblem = (e: SeedChangeEvent): string | null => {
    const offerOwner = e.offer != null ? offerOrg.get(e.offer) : undefined;
    if (e.offer != null && e.provider_org != null && offerOwner != null && offerOwner !== e.provider_org) {
      return `provider_org（${e.provider_org}）与报价 ${e.offer} 的供应商（${offerOwner}）不一致`;
    }
    if (e.rule != null && e.offer != null) {
      const owner = ruleOwner.get(e.rule);
      if (owner != null && owner !== e.offer) return `rule ${e.rule} 属于报价 ${owner}，与事件的 offer ${e.offer} 不一致`;
    }
    const owner = e.provider_org ?? offerOwner;
    for (const [key, byKey, label] of [[e.token_plan, tokenPlanByKey, 'token_plan'], [e.reserved_plan, reservedPlanByKey, 'reserved_plan']] as const) {
      if (key == null) continue;
      const plan = byKey.get(key);
      // 套餐档位改过归属（field_changed = offer）的历史事件，范围字段记的是当时的那一侧，这里只校验供应商是否对得上
      if (plan != null && owner != null && plan.provider_org !== owner) return `${label} ${key} 属于 ${plan.provider_org}，与事件的归属 ${owner} 不一致`;
    }
    return null;
  };
  // 历史 / 纠错 / 采集状态里的悬空引用不阻塞导入（REVIEW 4.6）：
  // 以前改一个 offer / rule / source 的 _key，整次 pipeline 就会被历史文件里的旧引用打断。
  // 现在默认丢弃这些条目并告警；需要严格模式时设置 MAAS_STRICT_REFS=1 恢复报错。
  const strictRefs = process.env.MAAS_STRICT_REFS === '1';
  const dangling: string[] = [];
  const mismatched: string[] = [];
  const refOrDrop = (v: string | null | undefined, set: Set<string>, ctx: string, field: string): boolean => {
    if (v == null || set.has(v)) return true;
    const msg = `${ctx} 的 ${field} 引用了不存在的 _key：${v}`;
    if (strictRefs) c.fail(ctx, `${field} 引用了不存在的 _key：${v}`);
    else dangling.push(msg);
    return false;
  };
  const keptChanges = changes.filter((e, i) => {
    const ctx = `change_events[${i}]`;
    const ok =
      refOrDrop(e.offer, offerKeys, ctx, 'offer') &&
      refOrDrop(e.provider_org, orgKeys, ctx, 'provider_org') &&
      refOrDrop(e.rule, ruleKeys, ctx, 'rule') &&
      refOrDrop(e.token_plan, tokenPlanKeys, ctx, 'token_plan') &&
      refOrDrop(e.reserved_plan, reservedPlanKeys, ctx, 'reserved_plan') &&
      refOrDrop(e.source, sourceKeys, ctx, 'source');
    if (!ok) return false;
    // 归属矛盾的历史事件与悬空引用同样处理：默认丢弃并告警（避免把历史算到错误主体头上），严格模式下报错
    const problem = eventOwnerProblem(e);
    if (problem == null) return true;
    if (strictRefs) c.fail(ctx, problem);
    else mismatched.push(`${ctx} 的 ${problem}`);
    return false;
  });
  const keptCorrections = corrections.filter((u, i) => refOrDrop(u.offer, offerKeys, `corrections[${i}]`, 'offer'));
  const keptWorkerState = (extra.workerState ?? []).filter((w, i) => refOrDrop(w.source, sourceKeys, `workerState[${i}]`, 'source'));
  if (dangling.length) {
    console.warn(`⚠ 已丢弃 ${dangling.length} 条引用了已不存在键的历史记录（改键/删记录后的正常现象；设置 MAAS_STRICT_REFS=1 可改为报错）：`);
    for (const m of dangling.slice(0, 10)) console.warn(`  - ${m}`);
    if (dangling.length > 10) console.warn(`  … 其余 ${dangling.length - 10} 条省略`);
  }
  if (mismatched.length) {
    console.warn(`⚠ 已丢弃 ${mismatched.length} 条归属自相矛盾的历史记录（引用的键都存在，但不属于同一主体；设置 MAAS_STRICT_REFS=1 可改为报错）：`);
    for (const m of mismatched.slice(0, 10)) console.warn(`  - ${m}`);
    if (mismatched.length > 10) console.warn(`  … 其余 ${mismatched.length - 10} 条省略`);
  }
  if (c.errors.length) throw new SeedValidationError(c.errors);

  // ---------- 写入（单事务） ----------
  const tx = db.transaction(() => {
    const insOrg = db.prepare(`INSERT INTO organizations (seed_key, name, type, official_site, notes, parent_group, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`);
   for (const o of seed.organizations) {
      const info = insOrg.run(o._key, o.name.trim(), o.type, o.official_site ?? null, o.notes ?? null, o.parent_group ?? null, now);
      orgIds.set(o._key, Number(info.lastInsertRowid));
    }
    const insModel = db.prepare(`INSERT INTO models (seed_key, canonical_id, display_name, owner_org_id, context_window, modalities, aliases, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    const insAlias = db.prepare(`INSERT OR IGNORE INTO model_aliases (model_id, provider_org_id, alias) VALUES (?, ?, ?)`);
    for (const m of seed.models) {
      const info = insModel.run(m._key, m.canonical_id.trim(), m.display_name.trim(), m.owner_org ? (orgIds.get(m.owner_org) ?? null) : null, m.context_window ?? null, JSON.stringify(m.modalities ?? []), JSON.stringify(m.aliases ?? []), now);
      const id = Number(info.lastInsertRowid);
      modelIds.set(m._key, id);
      for (const a of m.aliases ?? []) insAlias.run(id, null, a.trim());
    }
    const insSource = db.prepare(`INSERT INTO source_references (seed_key, url, publisher, source_type, captured_at, raw_snapshot_ref, min_facts, shrink_tolerance, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const s of seed.sources) {
      const info = insSource.run(s._key, s.url, s.publisher ?? null, s.source_type, s.captured_at ?? null, s.raw_snapshot_ref ?? null, s.min_facts ?? 6, s.shrink_tolerance ?? 0.7, now);
      sourceIds.set(s._key, Number(info.lastInsertRowid));
    }
    for (const w of keptWorkerState) {
      const id = sourceIds.get(w.source);
      if (id !== undefined) db.prepare(`UPDATE source_references SET last_fact_count = ?, fetch_status = ?, last_error = ?, last_fetched_at = ? WHERE id = ?`).run(w.last_fact_count, w.fetch_status, w.last_error, w.last_fetched_at, id);
    }
    const insOffer = db.prepare(`INSERT INTO offers (seed_key, provider_org_id, model_id, provider_model_id, deployment, direct_connect_cn, invoice_support, data_retention, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const o of seed.offers) {
      const info = insOffer.run(o._key, orgIds.get(o.provider_org)!, modelIds.get(o.model)!, o.provider_model_id.trim(), o.deployment, o.direct_connect_cn ?? null, o.invoice_support ?? null, o.data_retention ?? null, o.status, now);
      const id = Number(info.lastInsertRowid);
      offerIds.set(o._key, id);
      offerOrgId.set(id, orgIds.get(o.provider_org)!);
      // 供应商侧模型名即该供应商下的别名，进入倒排表
      insAlias.run(modelIds.get(o.model)!, orgIds.get(o.provider_org)!, o.provider_model_id.trim());
    }
    const insRule = db.prepare(`INSERT INTO pricing_rules (seed_key, offer_id, unit, billing_mode, tier_min_tokens, tier_max_tokens, input_price_micro, output_price_micro, cache_hit_input_micro, cache_write_micro, batch_input_micro, batch_output_micro, peak_multiplier_micro, offpeak_multiplier_micro, offpeak_input_micro, offpeak_output_micro, offpeak_cache_hit_micro, free_quota_desc, currency, fx_rate_micro, source_id, verified_at, verified_by, valid_from, valid_to, locked, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const r of seed.pricing_rules) {
      const info = insRule.run(
        r._key, offerIds.get(r.offer)!, r.unit ?? 'per_1m_tokens', r.billing_mode, r.tier_min_tokens ?? null, r.tier_max_tokens ?? null,
        r.input_price_micro ?? null, r.output_price_micro ?? null, r.cache_hit_input_micro ?? null, r.cache_write_micro ?? null, r.batch_input_micro ?? null, r.batch_output_micro ?? null,
        r.peak_multiplier_micro ?? null, r.offpeak_multiplier_micro ?? null, r.offpeak_input_micro ?? null, r.offpeak_output_micro ?? null, r.offpeak_cache_hit_micro ?? null, r.free_quota_desc ?? null, r.currency, r.fx_rate_micro, sourceIds.get(r.source)!, r.verified_at, r.verified_by, r.valid_from ?? null, r.valid_to ?? null, r.locked ? 1 : 0,
        now,
      );
      ruleIds.set(r._key, Number(info.lastInsertRowid));
    }
    const insSa = db.prepare(`INSERT INTO service_attributes (offer_id, sla_percent_micro, sla_scope_note, rate_limit_tpm, rate_limit_rpm, p95_latency_ms, private_deployment, audit_log, compliance_notes, source_id, verified_at, verified_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const s of seed.service_attributes) {
      insSa.run(offerIds.get(s.offer)!, s.sla_percent_micro ?? null, s.sla_scope_note ?? null, s.rate_limit_tpm ?? null, s.rate_limit_rpm ?? null, s.p95_latency_ms ?? null, s.private_deployment ?? null, s.audit_log ?? null, s.compliance_notes ?? null, s.source ? (sourceIds.get(s.source) ?? null) : null, s.verified_at ?? null, s.verified_by ?? null);
    }
    const insReserved = db.prepare(`INSERT INTO reserved_tpm_plans (seed_key, provider_org_id, offer_id, plan_name, reserved_tpm, monthly_fee_micro, currency, fx_rate_micro, billing_cycle, commitment_note, notes, source_id, verified_at, verified_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const p of reservedPlans) {
      const info = insReserved.run(p._key, orgIds.get(p.provider_org)!, p.offer ? (offerIds.get(p.offer) ?? null) : null, p.plan_name.trim(), p.reserved_tpm ?? null, p.monthly_fee_micro ?? null, p.currency, p.fx_rate_micro, p.billing_cycle ?? null, p.commitment_note ?? null, p.notes ?? null, sourceIds.get(p.source)!, p.verified_at, p.verified_by, now);
      reservedPlanIds.set(p._key, Number(info.lastInsertRowid));
    }
    const insTokenPlan = db.prepare(`INSERT INTO token_plans (seed_key, provider_org_id, offer_id, audience, series, series_note, name, region, monthly_fee_micro, promo_monthly_fee_micro, currency, fx_rate_micro, monthly_tokens, monthly_points, bonus_points, input_price_micro, output_price_micro, cache_hit_input_micro, offpeak_multiplier_micro, offpeak_window, annual_discount_micro, stacked_discount_micro, overage_on_demand, notes, source_id, verified_at, verified_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const p of tokenPlans) {
      const info = insTokenPlan.run(p._key, orgIds.get(p.provider_org)!, p.offer ? (offerIds.get(p.offer) ?? null) : null, p.audience, p.series.trim(), p.series_note ?? null, p.name.trim(), p.region ?? null, p.monthly_fee_micro ?? null, p.promo_monthly_fee_micro ?? null, p.currency, p.fx_rate_micro, p.monthly_tokens ?? null, p.monthly_points ?? null, p.bonus_points ?? null, p.input_price_micro ?? null, p.output_price_micro ?? null, p.cache_hit_input_micro ?? null, p.offpeak_multiplier_micro ?? null, p.offpeak_window ?? null, p.annual_discount_micro ?? null, p.stacked_discount_micro ?? null, p.overage_on_demand ?? null, p.notes ?? null, sourceIds.get(p.source)!, p.verified_at, p.verified_by, now);
      tokenPlanIds.set(p._key, Number(info.lastInsertRowid));
    }
    const insEvent = db.prepare(`INSERT INTO price_change_events (offer_id, provider_org_id, pricing_rule_id, token_plan_id, reserved_plan_id, field_changed, old_value, new_value, effective_at, detected_at, source_id, review_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const e of keptChanges) {
      // 报价级事件从报价反推供应商；供应商级事件直接用自带的 provider_org
      const offerId = e.offer ? (offerIds.get(e.offer) ?? null) : null;
      const providerId = e.provider_org ? (orgIds.get(e.provider_org) ?? null) : offerId != null ? (offerOrgId.get(offerId) ?? null) : null;
      insEvent.run(
        offerId,
        providerId,
        e.rule ? (ruleIds.get(e.rule) ?? null) : null,
        e.token_plan ? (tokenPlanIds.get(e.token_plan) ?? null) : null,
        e.reserved_plan ? (reservedPlanIds.get(e.reserved_plan) ?? null) : null,
        e.field_changed, e.old_value ?? null, e.new_value ?? null, e.effective_at ?? null, e.detected_at,
        e.source ? (sourceIds.get(e.source) ?? null) : null, e.review_status ?? 'auto_detected', e.created_at ?? e.detected_at,
      );
    }
    const insCorr = db.prepare(`INSERT INTO user_corrections (offer_id, field_name, suggested_value, source_url, note, contact_email, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const u of keptCorrections) {
      insCorr.run(offerIds.get(u.offer)!, u.field_name, u.suggested_value ?? null, u.source_url ?? null, u.note ?? null, u.contact_email ?? null, u.status ?? 'pending', u.created_at ?? now);
    }
    // 为查询优化器提供统计信息，使 EXPLAIN QUERY PLAN 稳定走索引
    db.exec('ANALYZE');
  });
  tx();

  return {
    organizations: seed.organizations.length,
    models: seed.models.length,
    offers: seed.offers.length,
    pricing_rules: seed.pricing_rules.length,
    service_attributes: seed.service_attributes.length,
    reserved_tpm_plans: reservedPlans.length,
    token_plans: tokenPlans.length,
    sources: seed.sources.length,
    change_events: keptChanges.length,
    corrections: keptCorrections.length,
  };
}

export interface ImportSummary {
  organizations: number;
  models: number;
  offers: number;
  pricing_rules: number;
  service_attributes: number;
  reserved_tpm_plans: number;
  token_plans: number;
  sources: number;
  change_events: number;
  corrections: number;
}
