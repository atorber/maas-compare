'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { REPO } from '@/lib/data';

const LINKS = [
  { href: '/compare/', label: '比价总览' },
  { href: '/providers/', label: '供应商' },
  { href: '/calculator/', label: '场景计算器' },
  { href: '/changes/', label: '变更日志' },
];

export function Nav() {
  const pathname = usePathname();
  const path = pathname.replace(/\/$/, '') + '/';
  const isActive = (href: string) => (href === '/compare/' ? path === '/' || path === href : href === '/providers/' ? path.startsWith(href) : path === href);
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1400px] items-center gap-6 px-4 py-2.5">
      <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
        <span className="inline-flex h-6 w-6 items-center justify-center rounded bg-accent text-[11px] font-bold text-white">M</span>
        <span>MaaS 比价</span>
      </Link>
      <nav className="flex items-center gap-1 text-sm">
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} className={`rounded-md px-3 py-1 ${isActive(l.href) ? 'bg-accent/10 font-medium text-accent' : 'text-muted hover:bg-gray-100 hover:text-ink'}`}>
            {l.label}
          </Link>
        ))}
      </nav>
      <div className="ml-auto flex items-center gap-3 text-xs text-muted">
        <span>只读信息聚合 · 非官方</span>
        {REPO && (
          <a href={`https://github.com/${REPO}`} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
            GitHub ↗
          </a>
        )}
      </div>
      </div>
    </header>
  );
}
