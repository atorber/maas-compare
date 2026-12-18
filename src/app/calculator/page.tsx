import type { Metadata } from 'next';
import { CalculatorPage } from '@/components/CalculatorPage';

export const metadata: Metadata = {
  title: '场景成本计算器 - 词元社',
  description: '按每月输入 / 输出 / 缓存命中用量与高峰占比估算国内 MaaS 模型月成本，筛选供应商类型并对比不同报价的性价比。',
  alternates: { canonical: '/calculator/' },
};

export default function Calculator() {
  return <CalculatorPage />;
}
