import type { Metadata } from 'next';
import { ModelCatalog } from '@/components/ModelCatalog';
import { MODELS, OFFERS } from '@/lib/data';

export const metadata: Metadata = {
  title: '模型目录 - MaaS 比价',
  description: '按模型浏览国内 MaaS API 报价，查看同一模型的供应商、计费方式和价格来源。',
};

export default function ModelsPage() {
  const providersByModel = new Map<number, Set<number>>();
  for (const offer of OFFERS) {
    if (offer.status !== 'active') continue;
    const providers = providersByModel.get(offer.model.id) ?? new Set<number>();
    providers.add(offer.provider.id);
    providersByModel.set(offer.model.id, providers);
  }
  const models = MODELS.map((model) => ({ ...model, providerCount: providersByModel.get(model.id)?.size ?? 0 }))
    .sort((a, b) => b.providerCount - a.providerCount || a.display_name.localeCompare(b.display_name, 'zh-CN'));

  return <ModelCatalog models={models} />;
}
