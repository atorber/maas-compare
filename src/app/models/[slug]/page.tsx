import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ModelDetail } from '@/components/ModelDetail';
import { MODELS, offersByModel } from '@/lib/data';

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return MODELS.map((model) => ({ slug: model.canonical_id }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const model = MODELS.find((item) => item.canonical_id === slug);
  return model ? { title: `${model.display_name} 供应商报价 - MaaS 比价` } : {};
}

export default async function ModelPage({ params }: Props) {
  const { slug } = await params;
  const model = MODELS.find((item) => item.canonical_id === slug);
  if (!model) notFound();

  return <ModelDetail key={model.id} model={model} offers={offersByModel(model.id)} />;
}
