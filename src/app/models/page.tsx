import type { Metadata } from 'next';
import { ModelCatalog, type CatalogModel } from '@/components/ModelCatalog';
import { MODELS, OFFERS, ORGANIZATIONS, type Offer } from '@/lib/data';
import { toCnyMicro } from '@/lib/pricing';

export const metadata: Metadata = {
  title: '模型目录 - 词元社',
  description: '按模型浏览国内 MaaS API 报价，查看同一模型的供应商、计费方式和价格来源。',
  alternates: { canonical: '/models/' },
};

export default function ModelsPage() {
  const offersByModel = new Map<number, Offer[]>();
  for (const offer of OFFERS) {
    const offers = offersByModel.get(offer.model.id) ?? [];
    offers.push(offer);
    offersByModel.set(offer.model.id, offers);
  }
  const organizations = new Map(ORGANIZATIONS.map((org) => [org.id, org]));
  const models: CatalogModel[] = MODELS.map((model) => {
    const offers = offersByModel.get(model.id) ?? [];
    const owner = model.owner_org_id != null ? organizations.get(model.owner_org_id) : undefined;
    return {
      ...model,
      owner: owner?.name ?? null,
      family: owner ? FAMILY_NAMES[owner.seed_key] ?? owner.name : null,
      providerNames: [...new Set(offers.map((offer) => offer.provider.name))],
      offerTotal: offers.length,
      activeOffers: offers.filter((offer) => offer.status === 'active').map((offer) => {
        const prices = offer.pricing_rules.flatMap((rule) => {
          // 峰谷规则的 input_price_micro 是「标准价」（高峰 / 闲时按倍率在其上浮动），
          // 只有峰谷报价的模型此前因此显示价格未知，但详情页其实已有价格（审查跨页面一致性）。
          // 这里纳入峰谷规则的标准输入价参与最低价比较，口径在目录页「数据说明」里写明。
          if (rule.billing_mode !== 'on_demand' && rule.billing_mode !== 'tiered' && rule.billing_mode !== 'peak_offpeak') return [];
          const value = toCnyMicro(rule.input_price_micro, rule);
          return value == null ? [] : [value];
        });
        // 标记最低价是否来自峰谷报价：卡片需要提示「标准价，闲时另有折扣」，避免与纯按量价混淆
        const best = offer.pricing_rules
          .filter((rule) => rule.billing_mode === 'on_demand' || rule.billing_mode === 'tiered' || rule.billing_mode === 'peak_offpeak')
          .map((rule) => ({ rule, value: toCnyMicro(rule.input_price_micro, rule) }))
          .filter((x): x is { rule: Offer['pricing_rules'][number]; value: number } => x.value != null)
          .sort((a, b) => a.value - b.value)[0];
        return { providerId: offer.provider.id, direct: offer.direct_connect_cn === 1, invoice: offer.invoice_support === 1, inputMicro: best?.value ?? null, isPeakBase: best?.rule.billing_mode === 'peak_offpeak' };
      }),
    };
  });

  return <ModelCatalog models={models} />;
}

const FAMILY_NAMES: Record<string, string> = {
  'org:deepseek': 'DeepSeek', 'org:zhipu': 'GLM', 'org:tongyi-qianwen': 'Qwen',
  'org:moonshot': 'Kimi', 'org:doubao': '豆包 Seed', 'org:minimax': 'MiniMax',
  'org:ernie': 'ERNIE', 'org:hunyuan': '混元', 'org:stepfun': 'Step',
};
