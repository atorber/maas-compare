'use client';

// 服务端组件里显示价格时用的小客户端组件：币种切换依赖上下文，服务端渲染时固定按人民币输出，
// 与货币上下文默认值（CNY）一致，挂载后跟随用户选择（REVIEW 4.5）。

import type { PricingRule } from '@/lib/data';
import { fmtPrice } from '@/lib/format';
import { cnyToDisplay, convertMicro, currencySymbol } from '@/lib/money';
import { useCurrency } from './currency';

export function PriceValue({ micro, rule, digits = 3, unit }: { micro: number | null | undefined; rule?: PricingRule | null; digits?: number; unit?: string }) {
  const { currency, fx } = useCurrency();
  if (micro == null) return <>未核实</>;
  const shown = convertMicro(micro, rule ?? null, currency, fx);
  if (shown == null) return <>未核实</>;
  return (
    <>
      {currencySymbol(currency)}
      {fmtPrice(shown, digits)}
      {unit && <span className="font-sans text-label-md text-on-surface-variant"> / {unit}</span>}
    </>
  );
}

/** 已经是人民币微单位的金额（如有效价格估算结果），按全局汇率折算展示 */
export function CnyPrice({ micro, digits = 3, unit }: { micro: number | null | undefined; digits?: number; unit?: string }) {
  const { currency, fx } = useCurrency();
  const shown = cnyToDisplay(micro, currency, fx);
  if (shown == null) return <>未核实</>;
  return (
    <>
      {currencySymbol(currency)}
      {fmtPrice(shown, digits)}
      {unit && <span className="font-sans text-label-md text-on-surface-variant"> / {unit}</span>}
    </>
  );
}
