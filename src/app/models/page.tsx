import type { Metadata } from 'next';
import { ModelCatalog, type CatalogModel } from '@/components/ModelCatalog';
import { MODELS, OFFERS, ORGANIZATIONS, type Offer } from '@/lib/data';
import { toCnyMicro } from '@/lib/pricing';

export const metadata: Metadata = {
  title: '模型目录 - MaaS 比价',
  description: '按模型浏览国内 MaaS API 报价，查看同一模型的供应商、计费方式和价格来源。',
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
      activeOffers: offers.filter((offer) => offer.status === 'active').map((offer) => {
        const prices = offer.pricing_rules.flatMap((rule) => {
          if (rule.billing_mode !== 'on_demand' && rule.billing_mode !== 'tiered') return [];
          const value = toCnyMicro(rule.input_price_micro, rule);
          return value == null ? [] : [value];
        });
        return { providerId: offer.provider.id, direct: offer.direct_connect_cn === 1, invoice: offer.invoice_support === 1, inputMicro: prices.length ? Math.min(...prices) : null };
      }),
    };
  });

  return <ModelCatalog models={models} />;
}

const FAMILY_NAMES: Record<string, string> = {
  'org:deepseek': 'DeepSeek', 'org:zhipu': 'GLM', 'org:aliyun-bailian': 'Qwen',
  'org:moonshot': 'Kimi', 'org:volcengine-ark': '豆包 Seed', 'org:minimax': 'MiniMax',
  'org:baidu-qianfan': 'ERNIE', 'org:tencent': '混元', 'org:stepfun': 'Step', 'org:spark': '星火',
};
