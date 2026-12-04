// Token Plan（订阅 / 套餐）视图的数据聚合层：纯函数，服务端与客户端共用。
import { OFFERS, type Offer, type PricingRule } from './data';

/** 从 free_quota_desc 里解析套餐结构化信息；解析不到的项保持 null（未核实） */
export interface TokenPlanInfo {
  name: string | null;
  monthlyFee: number | null;
  offpeakMultiplier: number | null;
  offpeakWindow: string | null;
  annualDiscount: number | null;
  stackedDiscount: number | null;
  overageOnDemand: boolean | null;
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
  v == null ? null : rule.currency === 'USD' ? v * (rule.fx_rate_micro / 1_000_000) : v;

function parseDiscount(text: string, pattern: RegExp): number | null {
  const m = text.match(pattern);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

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
        info: parseTokenPlanDesc(rule.free_quota_desc),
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
