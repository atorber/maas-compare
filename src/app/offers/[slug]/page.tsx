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
  // 报价详情页缺少 description：补上供应商类型与模型名，供搜索结果摘要使用
  if (!o) return { title: '词元社' };
  return {
    title: `${o.provider.name} · ${o.model.display_name} · 词元社`,
    description: `${o.provider.name} 对 ${o.model.display_name} 的 API 报价：按量 / 阶梯 / 峰谷等计费方式的输入、输出与缓存单价，部署方式、开票与直连条件，以及价格来源与核实时间。`,
    alternates: { canonical: `/offers/${o.slug}/` },
  };
}

export default async function OfferPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const offer = findOffer(slug);
  if (!offer) notFound();
  return <OfferDetail offer={offer!} />;
}
