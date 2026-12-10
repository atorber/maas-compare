import { OFFERS, RESERVED_PLANS, type Offer, type PricingRule, type ReservedPlan } from './data';
import { trimZeros } from './format';
import { MICRO } from './money';

/**
 * 预留吞吐（TPM 预留）套餐聚合：一个套餐 = 某厂商某模型预留的 TPM 配额 + 周期费用。
 * 与「按量 / Batch / 订阅」的每百万 token 单价不同，预留套餐售卖的是确定性吞吐能力。
 */
export interface ReservedPlanRow extends ReservedPlan {
  offer: Offer | null;
  /** 该 offer 是否仍在售（active）；未绑定报价（供应商级套餐）或报价记录不存在时为 null，不默认当作在售（REVIEW 4.7） */
  offerActive: boolean | null;
  /** 统一折算为 CNY 微单位后的月费 */
  monthlyFeeCnyMicro: number | null;
  /** 月费折算为「每百万 tokens」的成本（微单位 CNY），仅当月费与预留 TPM 均已核实且按 30 天满负荷估算时给出 */
  costPerMillionMicro: number | null;
  /** 同 offer 按量计费参考输入/输出单价（微单位 CNY），便于与预留吞吐横向对照 */
  onDemandInputMicro: number | null;
  onDemandOutputMicro: number | null;
}

const DAYS_PER_MONTH = 30;
const MINUTES_PER_DAY = 24 * 60;

const planToCny = (v: number | null, p: ReservedPlan): number | null =>
  v == null ? null : p.currency === 'USD' ? Math.round(v * (p.fx_rate_micro / MICRO)) : v;

const ruleToCny = (v: number | null, r: PricingRule | undefined): number | null =>
  v == null || !r ? null : r.currency === 'USD' ? Math.round(v * (r.fx_rate_micro / MICRO)) : v;

/** 预留 TPM × 每天分钟数 × 30 天 = 满负荷下每月可处理的 token 数 */
export function monthlyTokensFromTpm(reservedTpm: number): number {
  return reservedTpm * MINUTES_PER_DAY * DAYS_PER_MONTH;
}

/** 大额 token 数按万 / 亿压缩展示 */
export function fmtTokenVolume(n: number): string {
  if (n >= 1e8) return `${trimZeros((n / 1e8).toFixed(2))} 亿`;
  if (n >= 1e4) return `${trimZeros((n / 1e4).toFixed(1))} 万`;
  return n.toLocaleString('zh-CN');
}

/** 按月费与预留 TPM 折算每百万 tokens 的成本（微单位 CNY）；任一缺失返回 null */
export function costPerMillionMicro(feeCnyMicro: number | null, reservedTpm: number | null): number | null {
  if (feeCnyMicro == null || reservedTpm == null || reservedTpm <= 0) return null;
  const tokens = monthlyTokensFromTpm(reservedTpm);
  return Math.round((feeCnyMicro * 1_000_000) / tokens);
}

export function listReservedPlans(): ReservedPlanRow[] {
  const offerById = new Map(OFFERS.map((o) => [o.id, o]));
  return RESERVED_PLANS.map((p) => {
    const offer = p.offer_id == null ? null : (offerById.get(p.offer_id) ?? null);
    const onDemand = offer?.pricing_rules.find((r) => r.billing_mode === 'on_demand');
    const monthlyFeeCnyMicro = planToCny(p.monthly_fee_micro, p);
    return {
      ...p,
      offer,
      offerActive: offer ? offer.status === 'active' : null,
      monthlyFeeCnyMicro,
      costPerMillionMicro: costPerMillionMicro(monthlyFeeCnyMicro, p.reserved_tpm),
      onDemandInputMicro: ruleToCny(onDemand?.input_price_micro ?? null, onDemand),
      onDemandOutputMicro: ruleToCny(onDemand?.output_price_micro ?? null, onDemand),
    };
  }).sort((a, b) => {
    // 已核实月费优先 → 已核实 TPM 规格按大到小 → 厂商名排序
    const av = a.monthlyFeeCnyMicro != null ? 0 : 1;
    const bv = b.monthlyFeeCnyMicro != null ? 0 : 1;
    if (av !== bv) return av - bv;
    const at = a.reserved_tpm ?? -1;
    const bt = b.reserved_tpm ?? -1;
    if (at !== bt) return bt - at;
    return a.provider_name.localeCompare(b.provider_name, 'zh-CN');
  });
}
