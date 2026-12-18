import type { Metadata } from 'next';
import { ChangesPage } from '@/components/ChangesPage';

export const metadata: Metadata = {
  title: '价格变更日志与纠错 - 词元社',
  description: '追踪国内 MaaS 供应商官方定价页的调价历史、采集来源的抓取状态，并可提交结构化价格纠错供维护者核对。',
  alternates: { canonical: '/changes/' },
};

export default function Changes() {
  return <ChangesPage />;
}
