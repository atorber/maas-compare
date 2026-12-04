import type { Metadata } from 'next';
import { ReservedTpmPage } from '@/components/ReservedTpmPage';

export const metadata: Metadata = {
  title: 'TPM 预留套餐 - MaaS 比价',
  description: '汇总国内 MaaS 厂商的预留吞吐（TPM 预留 / 保障包 / 配额）套餐：预留 TPM 容量、计费周期、溢出规则、折算成本与官方来源核实。',
};

export default function ReservedTpmRoutePage() {
  return <ReservedTpmPage />;
}
