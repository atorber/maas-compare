import Link from 'next/link';
import type { ReactNode } from 'react';
import { fmtDate, ORG_TYPE_LABELS, NA } from '@/lib/format';
import type { OrgType } from '@/lib/data';
import { IconNorthEast, IconVerified, IconWarning } from './icons';

export function OrgTypeTag({ type, className = '' }: { type: OrgType; className?: string }) {
  const cls = type === 'third_party_relay' ? 'badge-warning' : 'badge-neutral';
  return <span className={`badge ${cls} ${className}`}>{ORG_TYPE_LABELS[type]}</span>;
}

export function NullText({ children, title }: { children?: ReactNode; title?: string }) {
  return (
    <span className="text-muted" title={title}>
      {children ?? NA}
    </span>
  );
}

export function SourceLink({ url, publisher, verifiedAt, verifiedBy, stacked = false }: { url: string | null; publisher?: string | null; verifiedAt?: string | null; verifiedBy?: 'auto' | 'manual' | null; stacked?: boolean }) {
  if (!url) return <NullText>无来源</NullText>;
  const link = (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      title={`${publisher ?? '来源'}：${url}${verifiedBy === 'auto' ? '（自动核实）' : verifiedBy === 'manual' ? '（人工核实）' : ''}`}
      className="inline-flex items-center gap-gutter-xs text-primary hover:underline"
    >
      {publisher?.trim() || '来源'}
      <IconNorthEast className="text-label-md" />
    </a>
  );
  const autoBadge = verifiedBy === 'auto' ? (
    <span title="由定时 Worker 自动核实" className="badge badge-neutral">
      自动
    </span>
  ) : null;
  // 表格末列用纵向排列：日期一行、来源与核实标记一行，避免日期和供应商名挤在同一行
  if (stacked) {
    return (
      <span className="flex flex-col items-end gap-gutter-xs">
        {verifiedAt && <span className="num text-muted">{fmtDate(verifiedAt)}</span>}
        <span className="inline-flex items-center gap-gutter-xs whitespace-nowrap">
          {link}
          {autoBadge}
        </span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-gutter-xs whitespace-nowrap">
      {verifiedAt && <span className="num text-muted">{fmtDate(verifiedAt)}</span>}
      {link}
      {autoBadge}
    </span>
  );
}

export function VerifiedBadge({ verifiedBy }: { verifiedBy: 'auto' | 'manual' | null | undefined }) {
  if (verifiedBy === 'auto')
    return (
      <span title="由定时 Worker 自动核实" className="badge badge-neutral">
        自动
      </span>
    );
  if (verifiedBy === 'manual')
    return (
      <span title="人工核实" className="badge badge-success">
        <IconVerified className="mr-gutter-xs text-label-md" />
        人工
      </span>
    );
  return null;
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-gutter-md flex flex-wrap items-center justify-between gap-gutter-sm">
      <h2 className="font-headline text-title-md text-ink">{children}</h2>
      {right}
    </div>
  );
}

export function Card({ children, className = '', id }: { children: ReactNode; className?: string; id?: string }) {
  return (
    <div id={id} className={`card p-gutter-lg ${className}`}>
      {children}
    </div>
  );
}

export function ExternalLink({ href, children, className }: { href: string | null | undefined; children: ReactNode; className?: string }) {
  if (!href) return <NullText />;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className={`inline-flex items-center gap-gutter-xs text-primary hover:underline ${className ?? ''}`}>
      {children}
      <IconNorthEast className="text-label-md" />
    </a>
  );
}

export function OfferLink({ slug, children, className }: { slug: string; children: ReactNode; className?: string }) {
  return (
    <Link href={`/offers/${slug}/`} className={`text-primary hover:underline ${className ?? ''}`}>
      {children}
    </Link>
  );
}

/** 供应商视图链接（slug = seed_key 去掉 "org:" 前缀） */
export function ProviderLink({ seedKey, children, className }: { seedKey: string; children: ReactNode; className?: string }) {
  const slug = seedKey.replace(/^org:/, '');
  return (
    <Link href={`/providers/${slug}/`} className={`text-primary hover:underline ${className ?? ''}`}>
      {children}
    </Link>
  );
}

export function RelayWarning({ name }: { name: string }) {
  return (
    <div className="mb-gutter-md flex items-start gap-gutter-xs rounded border border-warn-ink/40 bg-warn-bg px-gutter-md py-gutter-sm text-body-sm text-warn-ink">
      <IconWarning className="mt-0.5 shrink-0 text-body-md" />
      <span>
        <strong>{name}</strong> 为第三方中转站（非官方渠道）。价格、SLA、发票、数据留存均需自行核实，本站仅做信息索引。
      </span>
    </div>
  );
}
