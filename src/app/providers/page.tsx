import type { Metadata } from 'next';
import { ProviderPage } from '@/components/ProviderPage';

export const metadata: Metadata = {
  title: '供应商 - 词元社',
  description: '按供应商查看国内 MaaS / Token 供应商信息、支持的模型与计费方式、服务属性与价格来源。',
  alternates: { canonical: '/providers/' },
};

export default function ProvidersPage() {
  return <ProviderPage />;
}
