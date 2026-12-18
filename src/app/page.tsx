import type { Metadata } from 'next';
import { ComparePage } from '@/components/ComparePage';

// 根路径与 /compare 渲染同一份比价页，内容重复：两者都把规范地址指向 /compare/，
// 避免 SEO 上被当成两份独立内容（NEXT_PUBLIC_SITE_URL 未配置时 canonical 保持相对路径，见 layout.tsx）。
export const metadata: Metadata = {
  title: '词元市场 · 国内 MaaS 模型报价对比 - 词元社',
  description: '按模型横向对比国内 MaaS 供应商的输入 / 输出 / 缓存价格、计费方式、部署与开票条件，一键加入比价查看差异。',
  alternates: { canonical: '/compare/' },
};

export default function HomePage() {
  return <ComparePage />;
}
