import type { Metadata } from 'next';
import './globals.css';
import { Nav } from '@/components/Nav';
import { META } from '@/lib/data';
import { fmtDate } from '@/lib/format';

export const metadata: Metadata = {
  title: '国内 MaaS / Token 供应商比价',
  description: '只读的国内 MaaS 与模型 API 供应商价格、服务属性对比与变更追踪。非官方，价格以厂商页面为准。',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <Nav />
        <main className="mx-auto max-w-[1400px] px-4 py-5">{children}</main>
        <footer className="mx-auto max-w-[1400px] px-4 pb-8 pt-4 text-xs leading-5 text-muted">
          <div className="border-t border-line pt-4">
            <p>
              数据快照 {META.snapshot_date} · {META.counts.organizations} 家供应商 / {META.counts.models} 个模型 / {META.counts.offers} 条报价（{META.counts.pricing_rules} 条计价规则）
              {META.fx_rates?.USD ? ` · 汇率 1 USD = ${META.fx_rates.USD} CNY` : ''}
            </p>
            {META.data_notice && <p className="mt-1 text-amber-700">{META.data_notice}</p>}
            <p className="mt-1">
              免责声明：本站为非官方信息聚合与索引，所有价格以厂商官方页面为准，不构成采购建议；第三方中转站请自行核实资质、SLA、发票与数据留存。本站不提供交易、充值、API 代理或 Key 托管。
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
