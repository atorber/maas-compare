'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { REPO } from '@/lib/data';
import { useCurrency } from './currency';
import { IconNorthEast } from './icons';

const LINKS = [
  { href: '/', label: 'Token市场' },
  { href: '/models/', label: '模型' },
  { href: '/model-ranking/', label: '模型排行' },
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
      <div className="mx-auto grid min-h-16 max-w-[1400px] grid-cols-[auto_minmax(0,1fr)] items-center gap-x-gutter-lg px-page-margin py-1 lg:grid-cols-[auto_minmax(0,1fr)_auto]">
          <Link href="/" className="flex items-center gap-gutter-sm whitespace-nowrap">
            <span aria-hidden="true" className="inline-flex h-8 w-8 items-center justify-center rounded bg-primary font-headline text-title-md text-on-primary">词</span>
            <span className="font-headline text-title-md text-ink">词元社</span>
          </Link>
          <nav aria-label="主导航" className="col-span-2 row-start-2 flex min-w-0 items-center gap-gutter-xs overflow-x-auto py-1 whitespace-nowrap lg:col-span-1 lg:row-start-auto">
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
        <div className="col-start-2 row-start-1 flex items-center justify-self-end gap-gutter-md lg:col-start-3">
          <span className="hidden whitespace-nowrap text-label-md text-on-surface-variant xl:inline">只读信息聚合 · 非官方</span>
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
