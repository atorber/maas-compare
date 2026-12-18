import type { Metadata } from 'next';
import { ComparePage } from '@/components/ComparePage';

export const metadata: Metadata = {
  title: '模型报价对比 - 词元社',
  description: '并排对比国内 MaaS 供应商对同一模型的输入 / 输出 / 缓存报价与计费方式，按账单预设估算月成本差异，并核对价格来源。',
  alternates: { canonical: '/compare/' },
};

export default function Compare() {
  return <ComparePage />;
}
