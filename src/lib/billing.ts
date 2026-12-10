// 计费方式、供应商类型、币种的**唯一**枚举来源。
// 数据库校验（src/db/seed.ts）、静态导出（src/db/export.ts）、前端标签（src/lib/format.ts）都从这里取，
// 避免同一个枚举在四处各写一遍、新增取值时漏改。
// 本文件不允许有任何 import：它会被 scripts/、src/db/、src/lib/ 同时引用。

// 订阅 / 套餐不是计费方式：套餐按月售卖的是额度，不是每百万 token 的单价，独立为 token_plans 表
export const BILLING_MODES = ['on_demand', 'tiered', 'peak_offpeak', 'batch', 'cache'] as const;
export type BillingMode = (typeof BILLING_MODES)[number];

/** Token Plan 套餐面向的对象 */
export const PLAN_AUDIENCES = ['personal', 'enterprise'] as const;
export type PlanAudience = (typeof PLAN_AUDIENCES)[number];

/** 表格列 / 排序用的展示顺序，与枚举顺序一致 */
export const BILLING_MODE_ORDER: readonly BillingMode[] = BILLING_MODES;

export const ORG_TYPES = ['cloud', 'model_vendor', 'aggregator', 'telecom', 'vertical', 'third_party_relay'] as const;
export type OrgType = (typeof ORG_TYPES)[number];

export const REVIEW_STATUSES = ['auto_detected', 'manually_confirmed', 'rejected'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const CURRENCIES = ['CNY', 'USD'] as const;
export type Currency = (typeof CURRENCIES)[number];

export const DEPLOYMENTS = ['public_api', 'private', 'hybrid'] as const;
export type Deployment = (typeof DEPLOYMENTS)[number];

export const SOURCE_TYPES = ['official_pricing', 'official_docs', 'vendor_submitted', 'manual_review'] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

/** 计费方式的展示名（唯一一份文案） */
export const BILLING_MODE_LABELS: Record<BillingMode, string> = {
  on_demand: '按量计费',
  tiered: '阶梯计费',
  peak_offpeak: '峰谷 / 闲时',
  batch: 'Batch 批处理',
  cache: '缓存',
};

/** Token Plan 套餐面向对象的展示名 */
export const PLAN_AUDIENCE_LABELS: Record<PlanAudience, string> = {
  personal: '个人版',
  enterprise: '企业版',
};

/** 供应商类型的展示名（唯一一份文案） */
export const ORG_TYPE_LABELS: Record<OrgType, string> = {
  cloud: '云厂商',
  model_vendor: '模型厂商',
  aggregator: '聚合平台',
  telecom: '运营商',
  vertical: '行业厂商',
  third_party_relay: '第三方中转',
};

/** 供应商类型的展示顺序 */
export const ORG_TYPE_ORDER: OrgType[] = ['model_vendor', 'cloud', 'aggregator', 'telecom', 'vertical', 'third_party_relay'];

/** 部署方式的展示名（唯一一份文案） */
export const DEPLOYMENT_LABELS: Record<Deployment, string> = {
  public_api: '公有 API',
  hybrid: '混合部署',
  private: '私有化部署',
};

export function isBillingMode(v: unknown): v is BillingMode {
  return typeof v === 'string' && (BILLING_MODES as readonly string[]).includes(v);
}

export function isOrgType(v: unknown): v is OrgType {
  return typeof v === 'string' && (ORG_TYPES as readonly string[]).includes(v);
}

export function isCurrency(v: unknown): v is Currency {
  return v === 'CNY' || v === 'USD';
}
