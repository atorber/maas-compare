import type { Metadata } from 'next';
import './globals.css';
import { Nav } from '@/components/Nav';
import { CurrencyProvider } from '@/components/currency';

export const metadata: Metadata = {
  title: '词元社 · 国内 MaaS / Token 供应商比价',
  description: '只读的国内 MaaS 与模型 API 供应商价格、服务属性对比与变更追踪。非官方，价格以供应商官方页面为准。',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="flex min-h-screen flex-col bg-canvas font-sans text-ink antialiased">
        <CurrencyProvider>
          <Nav />
          <main className="mx-auto w-full max-w-[1400px] flex-1 px-page-margin py-gutter-lg">{children}</main>
          <footer className="border-t border-line bg-surface-lowest">
            <div className="mx-auto max-w-[1400px] px-page-margin py-gutter-md text-label-md leading-5 text-on-surface-variant">
              <p>
                免责声明：本站为非官方信息聚合与索引，所有价格以供应商官方页面为准，不构成采购建议；第三方中转站请自行核实资质、SLA、发票与数据留存。本站不提供交易、充值、API
                代理或 Key 托管。
              </p>
            </div>
          </footer>
        </CurrencyProvider>
      </body>
    </html>
  );
}
