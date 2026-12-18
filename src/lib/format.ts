import type { MicroField, PricingRule } from './data';

// 枚举与展示文案只在 src/lib/billing.ts 定义一份（REVIEW 4.8），这里只做转出，保持页面既有的 import 路径
export { BILLING_MODE_LABELS as MODE_LABELS, DEPLOYMENT_LABELS, ORG_TYPE_LABELS, ORG_TYPE_ORDER } from './billing';
export const MICRO = 1_000_000;

export const FIELD_LABELS: Record<string, string> = {
  input_price_micro: '输入价',
  output_price_micro: '输出价',
  cache_hit_input_micro: '缓存命中价',
  cache_write_micro: '缓存写入价',
  batch_input_micro: 'Batch 输入价',
  batch_output_micro: 'Batch 输出价',
  peak_multiplier_micro: '高峰倍率',
  offpeak_multiplier_micro: '闲时倍率',
  offpeak_input_micro: '闲时输入价',
  offpeak_output_micro: '闲时输出价',
  offpeak_cache_hit_micro: '闲时缓存命中价',
  billing_mode: '计费方式',
  tier_min_tokens: '阶梯下限',
  tier_max_tokens: '阶梯上限',
  free_quota_desc: '免费额度 / 套餐说明',
  currency: '币种',
  fx_rate_micro: '汇率',
  status: '状态',
  deployment: '部署方式',
  direct_connect_cn: '国内直连',
  invoice_support: '可开票',
  data_retention: '数据留存',
  sla_percent_micro: 'SLA',
  rate_limit_tpm: '限流 TPM',
  rate_limit_rpm: '限流 RPM',
  p95_latency_ms: 'P95 延迟',
  private_deployment: '私有化部署',
  audit_log: '审计日志',
  compliance_notes: '合规说明',
  offer_added: '新增报价',
  pricing_rule_added: '新增计费方式',
  service_attributes_added: '新增服务属性',
  reserved_plan_added: '新增 TPM 预留套餐',
  token_plan_added: '新增 Token Plan 套餐',
  token_plan_removed: '移除 Token Plan 套餐',
  token_plan_changed: 'Token Plan 套餐变更',
  reserved_plan_changed: 'TPM 预留套餐变更',
  series: '套餐系列',
  region: '地域',
  promo_monthly_fee_micro: '活动价月费',
  monthly_tokens: '月度 Token',
  monthly_points: '月度积分',
  bonus_points: '赠送积分',
  plan_name: '套餐名称',
  reserved_tpm: '预留吞吐 (TPM)',
  monthly_fee_micro: '套餐月费',
  billing_cycle: '计费周期',
  commitment_note: '承诺与溢出规则',
};

/** 价格类字段（展示为 元/百万 tokens），倍率类字段（展示为 ×N） */
export const PRICE_FIELDS: MicroField[] = ['input_price_micro', 'output_price_micro', 'cache_hit_input_micro', 'cache_write_micro', 'batch_input_micro', 'batch_output_micro'];
export const MULTIPLIER_FIELDS: MicroField[] = ['peak_multiplier_micro', 'offpeak_multiplier_micro'];
/** 显式闲时价（只核到闲时某一维度时直接记录，不再靠倍率折算） */
export const OFFPEAK_PRICE_FIELDS: MicroField[] = ['offpeak_input_micro', 'offpeak_output_micro', 'offpeak_cache_hit_micro'];

export const NA = '未核实';

/** 微单位 → 元（保留 2 位，必要时更多） */
export function microToYuan(v: number | null | undefined): number | null {
  if (v == null) return null;
  const y = v / MICRO;
  return y;
}

export function fmtPrice(v: number | null | undefined, digits = 2): string {
  const y = microToYuan(v);
  if (y == null) return NA;
  // 小数位：最多 digits，去掉无意义的尾零（保留至少 2 位内的可读性）
  const s = y.toFixed(digits);
  return s.replace(/\.?0+$/, (m) => (m.includes('.') ? '' : m));
}

/** 以字符串形式展示倍率：1.5 → "1.5×" */
export function fmtMult(v: number | null | undefined): string {
  if (v == null) return NA;
  return `${trimZeros((v / MICRO).toFixed(3))}×`;
}

type PeakRule = Pick<PricingRule, 'peak_multiplier_micro' | 'offpeak_multiplier_micro' | 'offpeak_input_micro' | 'offpeak_output_micro' | 'offpeak_cache_hit_micro'>;

/**
 * 峰谷规则的一行摘要：有统一倍率时展示「峰 N× · 谷 N×」，有分维度闲时价时补充「闲时价 输入 ¥x / 输出 ¥y」。
 * 两者都没有的维度不编造（D07：只核到「空闲输出 4 元」的报价如实展示已知部分）。
 */
export function peakOffpeakText(rule: PeakRule): string {
  const parts: string[] = [];
  if (rule.peak_multiplier_micro != null) parts.push(`峰 ${fmtMult(rule.peak_multiplier_micro)}`);
  if (rule.offpeak_multiplier_micro != null) parts.push(`谷 ${fmtMult(rule.offpeak_multiplier_micro)}`);
  const dims: string[] = [];
  if (rule.offpeak_input_micro != null) dims.push(`输入 ¥${fmtPrice(rule.offpeak_input_micro)}`);
  if (rule.offpeak_output_micro != null) dims.push(`输出 ¥${fmtPrice(rule.offpeak_output_micro)}`);
  if (rule.offpeak_cache_hit_micro != null) dims.push(`缓存命中 ¥${fmtPrice(rule.offpeak_cache_hit_micro)}`);
  if (dims.length) parts.push(`闲时价 ${dims.join(' / ')}`);
  return parts.join(' · ');
}

export function fmtPercent(v: number | null | undefined, digits = 1): string {
  if (v == null) return NA;
  return `${trimZeros((v / MICRO).toFixed(digits + 2))}%`;
}

export function fmtInt(v: number | null | undefined): string {
  if (v == null) return NA;
  return v.toLocaleString('zh-CN');
}

export function fmtContext(v: number | null | undefined): string {
  if (v == null) return NA;
  if (v >= 1_000_000) return `${trimZeros((v / 1_000_000).toFixed(1))}M`;
  if (v >= 1000) return `${trimZeros((v / 1000).toFixed(1))}K`;
  return String(v);
}

/**
 * 时间统一按北京时间（Asia/Shanghai, UTC+8）展示。
 * 数据里的 ISO 时间戳都是 UTC；固定时区而非浏览器本地时区，
 * 是为了让静态导出（构建时 SSR）与客户端 hydration 结果一致。
 */
const CN_TIMEZONE = 'Asia/Shanghai';

function cnParts(iso: string): { y: string; m: string; d: string; hh: string; mm: string } | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CN_TIMEZONE,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const hour = get('hour');
  return { y: get('year'), m: get('month'), d: get('day'), hh: hour === '24' ? '00' : hour, mm: get('minute') };
}

/** ISO UTC → 北京时间 YYYY-MM-DD */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return NA;
  // 纯日期（如快照日期）无时区信息，原样返回
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const p = cnParts(iso);
  return p ? `${p.y}-${p.m}-${p.d}` : NA;
}

/** ISO UTC → 北京时间 YYYY-MM-DD HH:MM */
export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return NA;
  const p = cnParts(iso);
  return p ? `${p.y}-${p.m}-${p.d} ${p.hh}:${p.mm}` : NA;
}

export function trimZeros(s: string): string {
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}

/** 任意字段值的展示（变更日志 old → new） */
export function fmtFieldValue(field: string, v: number | string | null | undefined): string {
  if (v == null) return NA;
  if (MULTIPLIER_FIELDS.includes(field as MicroField)) return fmtMult(Number(v));
  if (PRICE_FIELDS.includes(field as MicroField) || OFFPEAK_PRICE_FIELDS.includes(field as MicroField) || field === 'monthly_fee_micro' || field === 'promo_monthly_fee_micro') return `¥${fmtPrice(Number(v))}`;
  if (field === 'sla_percent_micro') return fmtPercent(Number(v));
  if (field === 'reserved_tpm' || field === 'rate_limit_tpm') return `${fmtInt(Number(v))} TPM`;
  if (field === 'rate_limit_rpm') return `${fmtInt(Number(v))} RPM`;
  return String(v);
}

export function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field;
}

export const CNY = '¥';
