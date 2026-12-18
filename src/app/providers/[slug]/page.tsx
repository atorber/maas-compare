import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ORGANIZATIONS } from '@/lib/data';
import { getProvider, providerSlug } from '@/lib/providers';
import { ProviderPage } from '@/components/ProviderPage';

export function generateStaticParams() {
  return ORGANIZATIONS.map((o) => ({ slug: providerSlug(o) }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const p = getProvider(slug);
  // 供应商详情页缺少 description：补上在售报价数与计费方式
  if (!p) return { title: '供应商 - 词元社' };
  return {
    title: `${p.org.name} - 词元社`,
    description: `${p.org.name}（${p.billingModes.length} 种计费方式，${p.offers.length} 条在售报价）支持的模型、输入 / 输出价格、SLA、部署与开票条件，以及价格来源与变更记录。`,
    alternates: { canonical: `/providers/${providerSlug(p.org)}/` },
  };
}

export default async function ProviderSlugPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = getProvider(slug);
  if (!p) notFound();
  return <ProviderPage initialSlug={slug} />;
}
