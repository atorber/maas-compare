// 币种换算与金额展示的**唯一**实现。
// 以前同样逻辑散落在 6 个组件里：美元报价被先按规则汇率折成人民币、再按全局汇率折回美元，
// 两个汇率不一定相等，美元模式下显示的不是供应商原价（REVIEW 4.5）。
//
// 口径：
// - 规则价格微单位 v 的含义取决于 rule.currency：CNY 规则 v 即「微 CNY」，USD 规则 v 即「微 USD」。
// - USD 规则 → 人民币：用规则自带的 fx_rate_micro（录入/抓取当天的汇率），保留历史报价的原始换算关系。
// - 人民币 → 美元展示：用全局汇率 META.fx_rates.USD（页面头部的「1 USD = x CNY」），因为人民币口径的
//   价格本身没有「美元原价」可言，只能按当前汇率折算。
// - 同币种：原值返回，绝不二次折算。

export const MICRO = 1_000_000;

export type MoneyCurrency = 'CNY' | 'USD';

/** 带币种的价格：currency + 微单位数值（数值含义随 currency 变化） */
export interface Moneylike {
  currency: MoneyCurrency;
  fx_rate_micro: number;
}

export function currencySymbol(c: MoneyCurrency): string {
  return c === 'CNY' ? '¥' : '$';
}

export function isDisplayCurrency(v: unknown): v is MoneyCurrency {
  return v === 'CNY' || v === 'USD';
}

/**
 * 把某条规则的价格（微单位）折成目标币种的微单位。
 *
 * @param v      规则价格微单位
 * @param rule   价格所属规则（提供 currency 与录入时汇率）
 * @param target 目标展示币种
 * @param usdCny 全局汇率（1 USD = ? CNY），仅用于 CNY → USD 展示折算
 */
export function convertMicro(v: number | null | undefined, rule: Moneylike | null | undefined, target: MoneyCurrency, usdCny: number): number | null {
  if (v == null) return null;
  const from: MoneyCurrency = rule?.currency ?? 'CNY';
  if (from === target) return v;
  if (from === 'USD' && target === 'CNY') {
    const fx = rule?.fx_rate_micro ?? 0;
    if (!fx || fx <= 0) return null;
    return Math.round((v * fx) / MICRO);
  }
  // CNY → USD 展示：用全局汇率
  if (!usdCny || usdCny <= 0) return null;
  return Math.round(v / usdCny);
}

/** 微单位 → 元/美元（浮点，供比较与百分位计算） */
export function microToUnit(v: number | null | undefined): number | null {
  return v == null ? null : v / MICRO;
}

/** 人民币金额（元）→ 目标币种金额：全局汇率只在这里使用 */
export function cnyToDisplay(v: number | null | undefined, target: MoneyCurrency, usdCny: number): number | null {
  if (v == null) return null;
  if (target === 'CNY') return v;
  if (!usdCny || usdCny <= 0) return null;
  return v / usdCny;
}

/** 微单位折算为「元/美元」金额（是钱本身，不是每百万 tokens 单价） */
export function displayUnitAmount(v: number | null | undefined, rule: Moneylike | null | undefined, target: MoneyCurrency, usdCny: number): number | null {
  return microToUnit(convertMicro(v, rule, target, usdCny));
}

/** 金额（元 / 美元，非微单位）按目标币种与本位币符号格式化 */
export function fmtYuan(v: number | null | undefined, target: MoneyCurrency, usdCny: number, digits = 2): string {
  const shown = cnyToDisplay(v, target, usdCny);
  if (shown == null) return '—';
  return `${currencySymbol(target)}${shown.toLocaleString('zh-CN', { maximumFractionDigits: digits })}`;
}
