import type { Metadata } from 'next';
import { TokenPlanPage } from '@/components/TokenPlanPage';

export const metadata: Metadata = {
  title: 'Token Plan 订阅套餐 - MaaS 比价',
  description: '汇总国内 MaaS 厂商的 Token 订阅套餐：月费、套餐内单价、夜间/包年折扣、超额计费方式与来源核实。',
};

export default function TokenPlansPage() {
  return <TokenPlanPage />;
}
