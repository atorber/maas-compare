// Token Plan（订阅 / 套餐）视图的数据聚合层：纯函数，服务端与客户端共用。
import { OFFERS, type Offer, type PricingRule } from './data';
import { MICRO } from './money';

/**
 * 套餐结构化信息（REVIEW 4.7）。
 * 优先读 pricing_rules 的 plan_* 结构化列；老数据没有这些列时回退到 free_quota_desc 正则解析，
 * 并用 `parsedFromText` 标出来源，页面据此提示「通过套餐说明文本解析，建议补充结构化字段」。
 */
export interface TokenPlanInfo {
  name: string | null;
  /** 月费，单位元（币种见 rule.currency） */
  monthlyFee: number | null;
  offpeakMultiplier: number | null;
  offpeakWindow: string | null;
  /** 包年折扣，单位折（4 表示 4 折） */
  annualDiscount: number | null;
  /** 叠加后最低折扣，单位折 */
  stackedDiscount: number | null;
  overageOnDemand: boolean | null;
  /** true = 结构化字段缺失、由 free_quota_desc 文本正则解析得出 */
  parsedFromText: boolean;
}

export interface TokenPlan {
  offer: Offer;
  rule: PricingRule;
  info: TokenPlanInfo;
  inputMicro: number | null;
  outputMicro: number | null;
  cacheMicro: number | null;
}

const toCny = (v: number | null, rule: PricingRule): number | null =>
  v == null ? null : rule.currency === 'USD' ? Math.round(v * (rule.fx_rate_micro / MICRO)) : v;

function parseDiscount(text: string, pattern: RegExp): number | null {
  const m = text.match(pattern);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

const microToDiscount = (v: number | null): number | null => (v == null ? null : v / MICRO);

/** 仅用于老数据的回退解析：从 free_quota_desc 自由文本反解套餐信息 */
export function parseTokenPlanDesc(desc: string | null | undefined): TokenPlanInfo {
  const text = desc ?? '';
  const name = text.match(/^([^：:，,。；;]+?)(?:[：:]|$)/)?.[1]?.trim() || null;
  const fee = text.match(/月费\s*(?:¥|￥)?\s*([\d,]+(?:\.\d+)?)\s*元/);
  const monthlyFee = fee ? Number(fee[1].replace(/,/g, '')) : null;
  const offpeak = text.match(/按\s*([\d.]+)\s*倍计费/);
  const window = text.match(/([0-2]?\d:[0-5]\d\s*[–\-~至]\s*[0-2]?\d:[0-5]\d)/);
  return {
    name,
    monthlyFee,
    offpeakMultiplier: offpeak ? Number(offpeak[1]) : null,
    offpeakWindow: window ? window[1].replace(/\s+/g, '') : null,
    annualDiscount: parseDiscount(text, /包年[^\d]{0,6}([\d.]+)\s*折/),
    stackedDiscount: parseDiscount(text, /叠加[^折]{0,8}?最低\s*([\d.]+)\s*折/),
    overageOnDemand: /超出[^。]*?按量计费/.test(text) ? true : null,
    parsedFromText: true,
  };
}

/** 结构化字段优先，缺失时回退到文本解析（并标记 parsedFromText） */
export function tokenPlanInfo(rule: PricingRule): TokenPlanInfo {
  const hasStructured =
    rule.plan_name != null ||
    rule.plan_monthly_fee_micro != null ||
    rule.plan_offpeak_multiplier_micro != null ||
    rule.plan_offpeak_window != null ||
    rule.plan_annual_discount_micro != null ||
    rule.plan_stacked_discount_micro != null ||
    rule.plan_overage_on_demand != null;
  if (!hasStructured) return parseTokenPlanDesc(rule.free_quota_desc);
  const fallback = parseTokenPlanDesc(rule.free_quota_desc);
  return {
    name: rule.plan_name ?? fallback.name,
    monthlyFee: rule.plan_monthly_fee_micro == null ? fallback.monthlyFee : rule.plan_monthly_fee_micro / MICRO,
    offpeakMultiplier: rule.plan_offpeak_multiplier_micro == null ? fallback.offpeakMultiplier : rule.plan_offpeak_multiplier_micro / MICRO,
    offpeakWindow: rule.plan_offpeak_window ?? fallback.offpeakWindow,
    annualDiscount: microToDiscount(rule.plan_annual_discount_micro) ?? fallback.annualDiscount,
    stackedDiscount: microToDiscount(rule.plan_stacked_discount_micro) ?? fallback.stackedDiscount,
    overageOnDemand: rule.plan_overage_on_demand == null ? fallback.overageOnDemand : rule.plan_overage_on_demand === 1,
    parsedFromText: false,
  };
}

/** 全部订阅 / 套餐类报价，按月费升序（无月费的排最后） */
export function listTokenPlans(): TokenPlan[] {
  const plans: TokenPlan[] = [];
  for (const offer of OFFERS) {
    if (offer.status !== 'active') continue;
    for (const rule of offer.pricing_rules) {
      if (rule.billing_mode !== 'subscription') continue;
      plans.push({
        offer,
        rule,
        info: tokenPlanInfo(rule),
        inputMicro: toCny(rule.input_price_micro, rule),
        outputMicro: toCny(rule.output_price_micro, rule),
        cacheMicro: toCny(rule.cache_hit_input_micro, rule),
      });
    }
  }
  return plans.sort((a, b) => {
    const fa = a.info.monthlyFee ?? Infinity;
    const fb = b.info.monthlyFee ?? Infinity;
    if (fa !== fb) return fa - fb;
    return a.offer.provider.name.localeCompare(b.offer.provider.name, 'zh-CN');
  });
}
