import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ModelDetail } from '@/components/ModelDetail';
import { MODELS, ORGANIZATIONS, offersByModel } from '@/lib/data';

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return MODELS.map((model) => ({ slug: model.canonical_id }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const model = MODELS.find((item) => item.canonical_id === slug);
  // 模型详情页缺少 description：补上研发方与在售供应商数，让搜索摘要不再是空描述
  if (!model) return {};
  const providerCount = new Set(offersByModel(model.id).filter((o) => o.status === 'active').map((o) => o.provider.name)).size;
  const owner = ORGANIZATIONS.find((o) => o.id === model.owner_org_id)?.name;
  return {
    title: `${model.display_name} 供应商报价 - 词元社`,
    description: `${model.display_name}${owner ? `（${owner} 研发）` : ''}在国内 MaaS 供应商的输入 / 输出报价、计费方式与上下文长度对比，共 ${providerCount} 家供应商在售，价格以官方页面为准。`,
    alternates: { canonical: `/models/${encodeURIComponent(model.canonical_id)}/` },
  };
}

export default async function ModelPage({ params }: Props) {
  const { slug } = await params;
  const model = MODELS.find((item) => item.canonical_id === slug);
  if (!model) notFound();

  return <ModelDetail key={model.id} model={model} offers={offersByModel(model.id)} />;
}
