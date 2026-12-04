import type { Metadata } from 'next';
import './globals.css';
import { Nav } from '@/components/Nav';
import { CurrencyProvider } from '@/components/currency';
import { META } from '@/lib/data';

export const metadata: Metadata = {
  title: '国内 MaaS / Token 供应商比价',
  description: '只读的国内 MaaS 与模型 API 供应商价格、服务属性对比与变更追踪。非官方，价格以厂商页面为准。',
};

const FONTS = 'https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@500;600;700&family=Source+Code+Pro:wght@500;600&display=swap';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href={FONTS} precedence="default" />
      </head>
      <body className="flex min-h-screen flex-col bg-canvas font-sans text-ink antialiased">
        <CurrencyProvider>
          <Nav />
          <main className="mx-auto w-full max-w-[1400px] flex-1 px-page-margin py-gutter-lg">{children}</main>
          <footer className="border-t border-line bg-surface-lowest">
            <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-gutter-md px-page-margin py-gutter-md text-body-sm text-on-surface-variant">
              <span>
                数据快照 {META.snapshot_date} · {META.counts.organizations} 家供应商 / {META.counts.models} 个模型 / {META.counts.offers} 条报价
                {META.fx_rates?.USD ? ` · 汇率 1 USD = ${META.fx_rates.USD} CNY` : ''}
              </span>
              <span>非官方信息聚合，所有价格以厂商官方页面为准</span>
            </div>
            <div className="mx-auto max-w-[1400px] px-page-margin pb-gutter-md text-label-md leading-5 text-on-surface-variant">
              {META.data_notice && <p className="text-tertiary">{META.data_notice}</p>}
              <p>
                免责声明：本站为非官方信息聚合与索引，所有价格以厂商官方页面为准，不构成采购建议；第三方中转站请自行核实资质、SLA、发票与数据留存。本站不提供交易、充值、API
                代理或 Key 托管。
              </p>
            </div>
          </footer>
        </CurrencyProvider>
      </body>
    </html>
  );
}
