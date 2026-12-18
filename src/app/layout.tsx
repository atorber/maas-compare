import type { Metadata } from 'next';
import './globals.css';
import { Nav } from '@/components/Nav';
import { CurrencyProvider } from '@/components/currency';

// 站点公开地址：仅用于拼 canonical 等 <head> 内的绝对链接（构建期读取，静态导出后不再变化）。
// 部署在 GitHub Pages 项目页时为 https://<user>.github.io/<repo>，用户页或自定义域名需显式配置。
const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? '').replace(/\/+$/, '');

export const metadata: Metadata = {
  title: '词元社 · 国内 MaaS / Token 供应商比价',
  description: '只读的国内 MaaS 与模型 API 供应商价格、服务属性对比与变更追踪。非官方，价格以供应商官方页面为准。',
  // 未配置 NEXT_PUBLIC_SITE_URL 时不设 metadataBase：Next 会把相对 canonical 原样输出（/compare/），
  // 比默认落到 http://localhost:3000 的绝对地址更安全——错误的绝对地址会让搜索引擎把规范链接指向本地主机。
  ...(SITE_URL ? { metadataBase: new URL(SITE_URL) } : {}),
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
