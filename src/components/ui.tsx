import Link from 'next/link';
import type { ReactNode } from 'react';
import { fmtDate, ORG_TYPE_LABELS, NA } from '@/lib/format';
import type { OrgType } from '@/lib/data';

export function OrgTypeTag({ type }: { type: OrgType }) {
  const cls: Record<OrgType, string> = {
    cloud: 'bg-sky-50 text-sky-700 border-sky-200',
    model_vendor: 'bg-violet-50 text-violet-700 border-violet-200',
    aggregator: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    telecom: 'bg-amber-50 text-amber-700 border-amber-200',
    vertical: 'bg-pink-50 text-pink-700 border-pink-200',
    third_party_relay: 'bg-rose-50 text-rose-700 border-rose-200',
  };
  return (
    <span className={`inline-flex items-center rounded border px-1.5 py-px text-[11px] leading-4 ${cls[type]}`}>{ORG_TYPE_LABELS[type]}</span>
  );
}

export function NullText({ children, title }: { children?: ReactNode; title?: string }) {
  return (
    <span className="text-muted" title={title}>
      {children ?? NA}
    </span>
  );
}

export function SourceLink({ url, publisher, verifiedAt, verifiedBy }: { url: string | null; publisher?: string | null; verifiedAt?: string | null; verifiedBy?: 'auto' | 'manual' | null }) {
  if (!url) return <NullText>无来源</NullText>;
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      {verifiedAt && <span className="num text-muted">{fmtDate(verifiedAt)}</span>}
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        title={`${publisher ?? '来源'}：${url}${verifiedBy === 'auto' ? '（自动核实）' : verifiedBy === 'manual' ? '（人工核实）' : ''}`}
        className="text-accent hover:underline"
      >
        来源↗
      </a>
      {verifiedBy === 'auto' && (
        <span title="由定时 Worker 自动核实" className="rounded bg-gray-100 px-1 text-[10px] text-muted">
          自动
        </span>
      )}
    </span>
  );
}

export function VerifiedBadge({ verifiedBy }: { verifiedBy: 'auto' | 'manual' | null | undefined }) {
  if (verifiedBy === 'auto')
    return (
      <span title="由定时 Worker 自动核实" className="rounded bg-gray-100 px-1 text-[10px] text-muted">
        自动
      </span>
    );
  if (verifiedBy === 'manual')
    return (
      <span title="人工核实" className="rounded bg-blue-50 px-1 text-[10px] text-accent">
        人工
      </span>
    );
  return null;
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-base font-semibold">{children}</h2>
      {right}
    </div>
  );
}

export function Card({ children, className = '', id }: { children: ReactNode; className?: string; id?: string }) {
  return (
    <div id={id} className={`card p-4 ${className}`}>
      {children}
    </div>
  );
}

export function ExternalLink({ href, children }: { href: string | null | undefined; children: ReactNode }) {
  if (!href) return <NullText />;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-accent hover:underline">
      {children} ↗
    </a>
  );
}

export function OfferLink({ slug, children }: { slug: string; children: ReactNode }) {
  return (
    <Link href={`/offers/${slug}/`} className="text-accent hover:underline">
      {children}
    </Link>
  );
}

/** 供应商视图链接（slug = seed_key 去掉 "org:" 前缀） */
export function ProviderLink({ seedKey, children, className }: { seedKey: string; children: ReactNode; className?: string }) {
  const slug = seedKey.replace(/^org:/, '');
  return (
    <Link href={`/providers/${slug}/`} className={`text-accent hover:underline ${className ?? ''}`}>
      {children}
    </Link>
  );
}

export function RelayWarning({ name }: { name: string }) {
  return (
    <div className="mb-4 rounded-md border border-amber-300 bg-warn-bg px-3 py-2 text-[13px] text-warn-ink">
      ⚠️ <strong>{name}</strong> 为第三方中转站（非官方渠道）。价格、SLA、发票、数据留存均需自行核实，本站仅做信息索引。
    </div>
  );
}
