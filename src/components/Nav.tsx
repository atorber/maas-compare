'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { REPO } from '@/lib/data';
import { useCurrency } from './currency';
import { IconNorthEast } from './icons';

const LINKS = [
  { href: '/', label: 'Token市场' },
  { href: '/models/', label: '模型' },
  { href: '/providers/', label: '供应商' },
  { href: '/tokenplan/', label: 'Token Plan' },
  { href: '/reservedtpm/', label: 'TPM 预留' },
  { href: '/calculator/', label: '场景计算器' },
  { href: '/changes/', label: '变更日志' },
];

function isActive(href: string, path: string) {
  const p = path.replace(/\/$/, '') || '/';
  if (href === '/') return p === '/' || p === '/compare';
  const h = href.replace(/\/$/, '');
  return p === h || p.startsWith(`${h}/`);
}

/** 应用壳头部：品牌、主导航、币种切换、GitHub 入口 */
export function Nav() {
  const pathname = usePathname() ?? '/';
  const { currency, setCurrency } = useCurrency();
  const pill = (on: boolean) =>
    `rounded-full px-gutter-sm py-gutter-xs font-mono text-mono-sm transition-colors duration-100 ${on ? 'border border-line bg-surface-lowest text-ink' : 'text-on-surface-variant hover:text-ink'}`;

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface-lowest">
      <div className="mx-auto flex h-16 max-w-[1400px] flex-wrap items-center justify-between gap-gutter-lg px-page-margin">
        <div className="flex items-center gap-gutter-xl">
          <Link href="/" className="flex items-center gap-gutter-sm">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded bg-primary font-headline text-title-md text-on-primary">M</span>
            <span className="font-headline text-title-md text-ink">MaaS 比价</span>
          </Link>
          <nav aria-label="主导航" className="flex items-center gap-gutter-xs">
            {LINKS.map((l) => {
              const on = isActive(l.href, pathname);
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  aria-current={on ? 'page' : undefined}
                  className={`rounded px-gutter-md py-gutter-sm text-label-lg font-medium transition-colors duration-100 ${on ? 'bg-surface-container text-primary' : 'text-on-surface-variant hover:bg-surface-low hover:text-ink'}`}
                >
                  {l.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-gutter-md">
          <span className="hidden text-label-md text-on-surface-variant md:inline">只读信息聚合 · 非官方</span>
          <div role="group" aria-label="计价币种" className="inline-flex items-center rounded-full border border-line bg-surface-container p-gutter-xs">
            <button type="button" aria-pressed={currency === 'CNY'} onClick={() => setCurrency('CNY')} className={pill(currency === 'CNY')}>
              CNY ¥
            </button>
            <button type="button" aria-pressed={currency === 'USD'} onClick={() => setCurrency('USD')} className={pill(currency === 'USD')}>
              USD $
            </button>
          </div>
          {REPO && (
            <a
              href={`https://github.com/${REPO}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-gutter-xs rounded border border-line px-gutter-sm py-gutter-xs text-label-md text-on-surface-variant transition-colors duration-100 hover:bg-surface-low hover:text-ink"
            >
              <span>GitHub</span>
              <IconNorthEast className="text-body-sm" />
            </a>
          )}
        </div>
      </div>
    </header>
  );
}
