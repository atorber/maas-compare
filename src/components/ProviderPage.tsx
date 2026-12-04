'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BILLING_MODES, listProviders, modePrice, type ProviderInfo } from '@/lib/providers';
import { FIELD_LABELS, MODE_LABELS, NA, ORG_TYPE_LABELS, ORG_TYPE_ORDER, fmtDate, fmtDateTime, fmtInt, fmtMult, fmtPercent, fmtPrice } from '@/lib/format';
import type { ChangeEvent, OrgType } from '@/lib/data';
import { Card, ExternalLink, NullText, OfferLink, OrgTypeTag, RelayWarning, SectionTitle, SourceLink } from './ui';

const DEPLOYMENT_LABEL = { public_api: '公有 API', hybrid: '混合部署', private: '私有化部署' } as const;
const STATUS_LABEL: Record<ChangeEvent['review_status'], string> = { auto_detected: '自动检测', manually_confirmed: '人工确认', rejected: '已否决' };

function changeText(c: ChangeEvent): string {
  if (c.old_value == null && c.new_value == null) return '—';
  const f = FIELD_LABELS[c.field_changed] ?? c.field_changed;
  const isPrice = /_micro$/.test(c.field_changed) && !/multiplier|percent/.test(c.field_changed);
  const fmt = (v: number | null) => (v == null ? '未核实' : isPrice ? `${fmtPrice(v)} 元` : fmtMult(v));
  return `${f}：${fmt(c.old_value)} → ${fmt(c.new_value)}`;
}

export function ProviderPage({ initialSlug }: { initialSlug?: string }) {
  const router = useRouter();
  const providers = useMemo(() => listProviders(), []);
  const [query, setQuery] = useState('');
  const [slug, setSlug] = useState(initialSlug ?? providers[0]?.slug ?? '');
  useEffect(() => {
    if (initialSlug) return;
    const p = new URLSearchParams(window.location.search).get('p');
    if (p && providers.some((x) => x.slug === p)) setSlug(p);
  }, [initialSlug, providers]);

  const current = providers.find((p) => p.slug === slug) ?? providers[0];
  const kw = query.trim().toLowerCase();
  const visible = providers.filter((p) => !kw || p.org.name.toLowerCase().includes(kw) || ORG_TYPE_LABELS[p.org.type].includes(kw));

  const select = (next: string) => {
    setSlug(next);
    // 静态页面：切换后同步地址栏，便于分享；/providers/ 下用 ?p= 参数
    if (initialSlug !== undefined) router.push(`/providers/${next}/`);
    else window.history.replaceState(null, '', `/providers/?p=${encodeURIComponent(next)}`);
  };

  if (!current) return <div className="text-sm text-muted">暂无供应商数据。</div>;
  const { org, offers, billingModes, services, sources, changes } = current;
  const modelCount = new Set(offers.map((o) => o.model.id)).size;
  const sla = services.map((s) => s.sla_percent_micro).filter((v): v is number => v != null);
  const maxSla = sla.length ? Math.max(...sla) : null;
  const deploySet = [...new Set(offers.map((o) => o.deployment))];
  const allDirect = offers.length > 0 && offers.every((o) => o.direct_connect_cn === 1);
  const anyDirect = offers.some((o) => o.direct_connect_cn === 1);
  const allInvoice = offers.length > 0 && offers.every((o) => o.invoice_support === 1);
  const anyInvoice = offers.some((o) => o.invoice_support === 1);

  return (
    <div className="grid gap-4 lg:grid-cols-[250px_minmax(0,1fr)]">
      {/* 左侧：供应商切换 */}
      <aside className="card h-fit p-3 lg:sticky lg:top-16">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索供应商…"
          className="mb-2 w-full rounded border border-line px-2 py-1 text-sm outline-none focus:border-accent"
        />
        <div className="mb-2 text-xs text-muted">共 {providers.length} 家，点击切换</div>
        <ul className="max-h-[70vh] space-y-0.5 overflow-y-auto text-sm">
          {ORG_TYPE_ORDER.filter((t) => visible.some((p) => p.org.type === t)).map((t) => (
            <li key={t}>
              <div className="px-2 pb-0.5 pt-2 text-[11px] font-medium text-muted">{ORG_TYPE_LABELS[t]}</div>
              {visible
                .filter((p) => p.org.type === t)
                .map((p) => (
                  <button
                    key={p.slug}
                    type="button"
                    onClick={() => select(p.slug)}
                    title={`${p.org.name}：${p.offers.length} 条在售报价`}
                    className={`flex w-full items-center justify-between rounded px-2 py-1 text-left hover:bg-gray-100 ${p.slug === current.slug ? 'bg-accent/10 font-medium text-accent' : 'text-ink'}`}
                  >
                    <span className="truncate">{p.org.name}</span>
                    <span className="num ml-2 text-[11px] text-muted">{p.offers.length}</span>
                  </button>
                ))}
            </li>
          ))}
          {visible.length === 0 && <li className="px-2 py-1 text-muted">无匹配供应商</li>}
        </ul>
      </aside>

      {/* 右侧：供应商详情 */}
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold">{org.name}</h1>
              <OrgTypeTag type={org.type} />
              {org.type === 'third_party_relay' && <span className="rounded bg-rose-50 px-1.5 py-px text-[11px] text-rose-700">非官方渠道</span>}
            </div>
            <div className="mt-1 text-sm text-muted">
              在售报价 {offers.length} 条 · 模型 {modelCount} 个 · 计费方式 {billingModes.length} 种
              {current.oldestVerifiedAt && (
                <>
                  {' '}
                  · 报价最早核实于 <span className="num">{fmtDate(current.oldestVerifiedAt)}</span>
                </>
              )}
            </div>
          </div>
          <ExternalLink href={org.official_site}>前往官方：{org.name}</ExternalLink>
        </div>
        {org.type === 'third_party_relay' && <RelayWarning name={org.name} />}
        {org.notes && <p className="text-xs text-muted">{org.notes}</p>}

        {/* 概览 */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Card>
            <div className="text-xs text-muted">最低按量输入价</div>
            {current.minInputMicro == null ? (
              <NullText />
            ) : (
              <>
                <div className="num text-lg font-semibold">
                  {fmtPrice(current.minInputMicro)} <span className="text-xs font-normal text-muted">元/百万 tokens</span>
                </div>
                <div className="truncate text-xs text-muted">{current.minInputOffer?.model.display_name}</div>
              </>
            )}
          </Card>
          <Card>
            <div className="text-xs text-muted">计费方式</div>
            <div className="mt-1 flex flex-wrap gap-1">
              {billingModes.length === 0 && <NullText />}
              {billingModes.map((m) => (
                <span key={m} className="rounded border border-line bg-gray-50 px-1.5 py-px text-[11px]">
                  {MODE_LABELS[m]}
                </span>
              ))}
            </div>
          </Card>
          <Card>
            <div className="text-xs text-muted">SLA</div>
            <div className="num mt-1 text-lg font-semibold">{maxSla == null ? <NullText /> : fmtPercent(maxSla, 2)}</div>
            <div className="text-xs text-muted">{services.length ? `${services.length} 条已核实服务属性` : '暂无已核实的服务属性'}</div>
          </Card>
          <Card>
            <div className="text-xs text-muted">接入条件</div>
            <div className="mt-1 space-y-0.5 text-xs">
              <div>
                部署：
                {deploySet.length === 0 ? (
                  <NullText />
                ) : (
                  deploySet.map((d) => (
                    <span key={d} className="mr-1 rounded border border-line bg-gray-50 px-1.5 py-px text-[11px]">
                      {DEPLOYMENT_LABEL[d]}
                    </span>
                  ))
                )}
              </div>
              <div>
                国内直连：{offers.length === 0 ? <NullText /> : allDirect ? '全部支持' : anyDirect ? '部分支持' : '均不支持'}
              </div>
              <div>
                可开票：{offers.length === 0 ? <NullText /> : allInvoice ? '全部支持' : anyInvoice ? '部分支持' : '均不支持'}
              </div>
            </div>
          </Card>
        </div>

        {/* 支持的模型与计费方式 */}
        <Card>
          <SectionTitle right={<span className="text-xs text-muted">单元格为「输入 / 输出」元/百万 tokens（人民币）</span>}>支持的模型与计费方式</SectionTitle>
          {offers.length === 0 ? (
            <NullText>暂无在售报价</NullText>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead className="border-b border-line bg-gray-50/60 text-left text-[12px] text-muted">
                  <tr>
                    <th className="px-2 py-2 font-medium">模型</th>
                    <th className="px-2 py-2 font-medium">部署</th>
                    {billingModes.map((m) => (
                      <th key={m} className="num px-2 py-2 text-right font-medium">
                        {MODE_LABELS[m]}
                      </th>
                    ))}
                    <th className="px-2 py-2 font-medium">最后核实</th>
                    <th className="px-2 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {offers.map((o) => {
                    const verified = o.pricing_rules.map((r) => r.verified_at).sort()[0];
                    return (
                      <tr key={o.id} className="border-b border-line/60 hover:bg-gray-50/50">
                        <td className="px-2 py-2">
                          <Link href={`/compare/?model=${encodeURIComponent(o.model.display_name)}#top`} className="font-medium text-accent hover:underline">
                            {o.model.display_name}
                          </Link>
                          <div className="text-[11px] text-muted">
                            <code className="rounded bg-gray-100 px-1">{o.provider_model_id ?? o.model.canonical_id}</code>
                            {o.model.context_window ? <span className="ml-1">· 上下文 {fmtInt(o.model.context_window)}</span> : null}
                          </div>
                        </td>
                        <td className="px-2 py-2 text-xs">{DEPLOYMENT_LABEL[o.deployment]}</td>
                        {billingModes.map((m) => {
                          const p = modePrice(o, m);
                          return (
                            <td key={m} className="num px-2 py-2 text-right" title={p?.title || undefined}>
                              {p ? <span className="whitespace-nowrap">{p.text}</span> : <span className="text-muted">—</span>}
                            </td>
                          );
                        })}
                        <td className="num px-2 py-2">
                          {verified ? fmtDate(verified) : NA}
                        </td>
                        <td className="px-2 py-2 text-right">
                          <OfferLink slug={o.slug}>详情</OfferLink>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* 服务属性 */}
        <Card>
          <SectionTitle>服务属性</SectionTitle>
          {services.length === 0 ? (
            <NullText>暂无已核实的服务属性</NullText>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead className="border-b border-line bg-gray-50/60 text-left text-[12px] text-muted">
                  <tr>
                    <th className="px-2 py-2 font-medium">SLA</th>
                    <th className="px-2 py-2 font-medium">口径说明</th>
                    <th className="num px-2 py-2 text-right font-medium">限流 TPM</th>
                    <th className="num px-2 py-2 text-right font-medium">限流 RPM</th>
                    <th className="num px-2 py-2 text-right font-medium">P95 延迟</th>
                    <th className="px-2 py-2 font-medium">私有化</th>
                    <th className="px-2 py-2 font-medium">审计日志</th>
                    <th className="px-2 py-2 font-medium">合规说明</th>
                    <th className="px-2 py-2 font-medium">核实</th>
                  </tr>
                </thead>
                <tbody>
                  {services.map((s, i) => (
                    <tr key={i} className="border-b border-line/60">
                      <td className="num px-2 py-2">{s.sla_percent_micro == null ? <NullText /> : fmtPercent(s.sla_percent_micro, 2)}</td>
                      <td className="px-2 py-2 text-xs">{s.sla_scope_note ?? <NullText />}</td>
                      <td className="num px-2 py-2 text-right">{s.rate_limit_tpm == null ? <NullText /> : fmtInt(s.rate_limit_tpm)}</td>
                      <td className="num px-2 py-2 text-right">{s.rate_limit_rpm == null ? <NullText /> : fmtInt(s.rate_limit_rpm)}</td>
                      <td className="num px-2 py-2 text-right">{s.p95_latency_ms == null ? <NullText /> : `${fmtInt(s.p95_latency_ms)} ms`}</td>
                      <td className="px-2 py-2">{s.private_deployment ? '支持' : <NullText>未提供</NullText>}</td>
                      <td className="px-2 py-2">{s.audit_log ? '支持' : <NullText>未提供</NullText>}</td>
                      <td className="px-2 py-2 text-xs">{s.compliance_notes ?? <NullText />}</td>
                      <td className="px-2 py-2 text-xs">
                        {s.verified_at ? fmtDate(s.verified_at) : NA}
                        {s.source && (
                          <>
                            {' '}
                            <a href={s.source.url} target="_blank" rel="noopener noreferrer nofollow" className="text-accent hover:underline" title={s.source.url}>
                              来源↗
                            </a>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* 来源与核实 */}
        <Card>
          <SectionTitle>来源与核实</SectionTitle>
          {sources.length === 0 ? (
            <NullText>暂无来源</NullText>
          ) : (
            <ul className="space-y-1 text-sm">
              {sources.map((s) => (
                <li key={s.url} className="flex flex-wrap items-center gap-2">
                  <SourceLink url={s.url} publisher={s.publisher} />
                  <span className="text-xs text-muted">{s.publisher ?? ''}</span>
                  {s.fetch_status === 'stale' && <span className="rounded bg-amber-50 px-1 text-[11px] text-amber-700">最近一次抓取失败</span>}
                  <span className="text-[11px] text-muted">{s.source_type === 'official_pricing' ? '官方定价页' : s.source_type === 'official_docs' ? '官方文档' : s.source_type === 'vendor_submitted' ? '厂商提交' : '人工复核'}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-2 text-xs text-muted">各报价的核实时间见上方表格；价格为厂商页面转载，以官方页面为准。</div>
        </Card>

        {/* 变更记录 */}
        <Card>
          <SectionTitle right={<Link href="/changes/" className="text-xs text-accent hover:underline">查看全部变更</Link>}>变更记录</SectionTitle>
          {changes.length === 0 ? (
            <NullText>暂无变更记录</NullText>
          ) : (
            <table className="w-full text-[13px]">
              <thead className="border-b border-line text-left text-[12px] text-muted">
                <tr>
                  <th className="px-2 py-1.5 font-medium">检测时间</th>
                  <th className="px-2 py-1.5 font-medium">模型</th>
                  <th className="px-2 py-1.5 font-medium">变化</th>
                  <th className="px-2 py-1.5 font-medium">状态</th>
                </tr>
              </thead>
              <tbody>
                {changes.slice(0, 10).map((c) => (
                  <tr key={c.id} className="border-b border-line/60">
                    <td className="num px-2 py-1.5">{fmtDateTime(c.detected_at)}</td>
                    <td className="px-2 py-1.5">{c.model_name}</td>
                    <td className="px-2 py-1.5">{changeText(c)}</td>
                    <td className="px-2 py-1.5 text-xs">{STATUS_LABEL[c.review_status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}
