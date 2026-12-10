import { TOKEN_PLANS, type Provider, type SourceRef, type TokenPlan } from './data';
import type { PlanAudience } from './billing';

/** 同一（供应商 · 受众 · 系列）的档位，在页面里展示为一张表（REVIEW：Token Plan 不再挂在 pricing_rules 上） */
export interface TokenPlanSeriesGroup {
  provider: Provider;
  audience: PlanAudience;
  series: string;
  /** 系列的口径说明（计费规则、限制），同一系列的行必须一致 */
  seriesNote: string | null;
  /** 系列内共享的来源链接，同一系列的行必须一致 */
  source: SourceRef;
  /** 按月费升序（无月费的排最后），同费按名称排序保证稳定 */
  plans: TokenPlan[];
}

export interface TokenPlanProviderGroup {
  provider: Provider;
  series: TokenPlanSeriesGroup[];
}

function feeOrder(a: TokenPlan, b: TokenPlan): number {
  if (a.monthly_fee_micro != null && b.monthly_fee_micro != null) return a.monthly_fee_micro - b.monthly_fee_micro || a.name.localeCompare(b.name, 'zh-CN');
  if (a.monthly_fee_micro != null) return -1;
  if (b.monthly_fee_micro != null) return 1;
  return a.name.localeCompare(b.name, 'zh-CN');
}

/**
 * 全部 Token Plan 按（供应商 → 受众 · 系列）分组。
 * 分组顺序沿用数据里的行序（供应商按首次出现、系列按首次出现），
 * 让 seed.json 的书写顺序直接决定页面展示顺序。
 */
export function tokenPlanGroups(): TokenPlanProviderGroup[] {
  const providers: TokenPlanProviderGroup[] = [];
  const byProvider = new Map<string, TokenPlanProviderGroup>();
  const seriesKey = (p: TokenPlan) => `${p.provider.seed_key}|${p.audience}|${p.series}`;
  const seriesSeen = new Map<string, TokenPlanSeriesGroup>();
  for (const plan of TOKEN_PLANS) {
    let providerGroup = byProvider.get(plan.provider.seed_key);
    if (!providerGroup) {
      providerGroup = { provider: plan.provider, series: [] };
      byProvider.set(plan.provider.seed_key, providerGroup);
      providers.push(providerGroup);
    }
    const key = seriesKey(plan);
    let seriesGroup = seriesSeen.get(key);
    if (!seriesGroup) {
      seriesGroup = { provider: plan.provider, audience: plan.audience, series: plan.series, seriesNote: plan.series_note, source: plan.source, plans: [] };
      seriesSeen.set(key, seriesGroup);
      providerGroup.series.push(seriesGroup);
    }
    seriesGroup.plans.push(plan);
  }
  for (const group of seriesSeen.values()) group.plans.sort(feeOrder);
  return providers;
}

/** 绑定到某个报价（厂商模型）的套餐：对比页 / 详情抽屉用 */
export function tokenPlansByOffer(offerId: number): TokenPlan[] {
  return TOKEN_PLANS.filter((p) => p.offer_id === offerId).sort(feeOrder);
}

/** 当前收录的套餐档位总数 */
export function tokenPlanCount(): number {
  return TOKEN_PLANS.length;
}
