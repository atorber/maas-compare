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
  return { title: p ? `${p.org.name} - MaaS 比价` : '供应商 - MaaS 比价' };
}

export default async function ProviderSlugPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = getProvider(slug);
  if (!p) notFound();
  return <ProviderPage initialSlug={slug} />;
}
