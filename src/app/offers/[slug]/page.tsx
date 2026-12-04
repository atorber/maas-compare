import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { OFFERS, findOffer } from '@/lib/data';
import { OfferDetail } from '@/components/OfferDetail';

export function generateStaticParams() {
  return OFFERS.map((o) => ({ slug: o.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const o = findOffer(slug);
  return { title: o ? `${o.provider.name} · ${o.model.display_name} · MaaS 比价` : 'MaaS 比价' };
}

export default async function OfferPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const offer = findOffer(slug);
  if (!offer) notFound();
  return <OfferDetail offer={offer!} />;
}
