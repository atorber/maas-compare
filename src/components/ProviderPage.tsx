'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { listProviders, modePrice } from '@/lib/providers';
import { META, MODELS } from '@/lib/data';
import { FIELD_LABELS, MODE_LABELS, NA, ORG_TYPE_LABELS, ORG_TYPE_ORDER, fmtDate, fmtDateTime, fmtFieldValue, fmtInt, fmtPercent, fmtPrice } from '@/lib/format';
import type { BillingMode, ChangeEvent, MicroField, Offer, OrgType } from '@/lib/data';
import { NullText, OfferLink, RelayWarning, SourceLink } from './ui';
import { cnyToDisplay, convertMicro, currencySymbol } from '@/lib/money';
import { useCurrency } from './currency';
import { IconNorthEast, IconSearch, IconVerified, IconWarning } from './icons';

const DEPLOYMENT_LABEL = { public_api: '公有 API', hybrid: '混合部署', private: '私有化部署' } as const;
const STATUS_LABEL: Record<ChangeEvent['review_status'], string> = { auto_detected: '自动检测', manually_confirmed: '人工确认', rejected: '已否决' };
const SOURCE_TYPE_LABEL: Record<string, string> = { official_pricing: '官方定价页', official_docs: '官方文档', vendor_submitted: '供应商提交', manual_review: '人工复核' };

function changeText(c: ChangeEvent): string {
  if (c.old_value == null && c.new_value == null) return '—';
  const f = FIELD_LABELS[c.field_changed] ?? c.field_changed;
  return `${f}：${fmtFieldValue(c.field_changed, c.old_value)} → ${fmtFieldValue(c.field_changed, c.new_value)}`;
}

export function ProviderPage({ initialSlug }: { initialSlug?: string }) {
  const router = useRouter();
  const { currency, fx } = useCurrency();
  const providers = useMemo(() => listProviders(), []);
  const [query, setQuery] = useState('');
  const [slaOnly, setSlaOnly] = useState(false);
  const [slug, setSlug] = useState(initialSlug ?? providers[0]?.slug ?? '');
  useEffect(() => {
    if (initialSlug) return;
    const p = new URLSearchParams(window.location.search).get('p');
    if (p && providers.some((x) => x.slug === p)) setSlug(p);
  }, [initialSlug, providers]);

  const current = providers.find((p) => p.slug === slug) ?? providers[0];
  const kw = query.trim().toLowerCase();
  const visible = providers.filter(
    (p) => (!kw || p.org.name.toLowerCase().includes(kw) || ORG_TYPE_LABELS[p.org.type].includes(kw)) && (!slaOnly || p.services.some((s) => s.sla_percent_micro != null)),
  );

  const select = (next: string) => {
    setSlug(next);
    // 静态页面：切换后同步地址栏，便于分享；/providers/ 下用 ?p= 参数
    if (initialSlug !== undefined) router.push(`/providers/${next}/`);
    else {
      // 基于当前地址修改查询参数，保留部署时的 basePath 前缀
      const url = new URL(window.location.href);
      url.searchParams.set('p', next);
      window.history.replaceState(null, '', url);
    }
  };

  const sym = currencySymbol(currency);
  const money = (micro: number | null) => (micro == null ? null : `${sym}${fmtPrice(micro)}`);
  /** 按当前币种换算某条规则上的一个价格字段 */
  const conv = (r: Offer['pricing_rules'][number], f: MicroField): number | null => convertMicro(r[f], r, currency, fx);
  /**
   * 单元格：按当前币种显示「输入 / 输出」。
   * 金额、币种与 title 口径说明都取自 modePrice 选中的同一条规则（输入价最低档）：
   * 以前金额用 find() 取第一条、说明用最低档，数据重排后两者可能来自不同规则（跨页面一致性问题）。
   */
  const priceCell = (o: Offer, m: BillingMode) => {
    const p = modePrice(o, m);
    if (!p) return null;
    const a = money(conv(p.rule, 'input_price_micro'));
    const b = money(conv(p.rule, 'output_price_micro'));
    return { text: a || b ? `${a ?? NA} / ${b ?? NA}` : p.text, title: p.title };
  };

  if (!current) return <div className="text-body-sm text-on-surface-variant">暂无供应商数据。</div>;
  const { org, offers, retiredOffers, billingModes, services, sources, changes } = current;
  const modelCount = new Set(offers.map((o) => o.model.id)).size;
  const sla = services.map((s) => s.sla_percent_micro).filter((v): v is number => v != null);
  const maxSla = sla.length ? Math.max(...sla) : null;
  const deploySet = [...new Set(offers.map((o) => o.deployment))];
  const allDirect = offers.length > 0 && offers.every((o) => o.direct_connect_cn === 1);
  const allInvoice = offers.length > 0 && offers.every((o) => o.invoice_support === 1);
  const anyInvoice = offers.some((o) => o.invoice_support === 1);
  // minInputMicro 是人民币微单位；人民币→美元展示用全局汇率，线性换算后仍是微单位
 const minInput = cnyToDisplay(current.minInputMicro, currency, fx);
  // 模型只登记在模型厂商名下：这里列出该供应商研发的模型，以及同集团的其他供应商（云厂商 ↔ 模型厂商）
  const ownedModels = MODELS.filter((m) => m.owner_org_id === org.id);
  const siblings = org.parent_group ? providers.filter((p) => p.org.seed_key !== org.seed_key && p.org.parent_group === org.parent_group) : [];

  return (
    <div className="grid grid-cols-12 items-start gap-gutter-lg">
      {/* 左侧：供应商标签（按类型分组平铺，不设固定高度，全部可见无需滚动） */}
      <aside aria-label="供应商列表" className="col-span-12 overflow-hidden rounded border border-line bg-surface-lowest lg:col-span-3">
        <div className="flex flex-col gap-gutter-sm border-b border-line p-gutter-md">
          <div className="relative">
            <label htmlFor="provider-search" className="sr-only">搜索供应商</label>
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-body-md text-on-surface-variant" />
            <input id="provider-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索供应商…" className="field search-input w-full" />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-label-md text-on-surface-variant">共 {visible.length} 家 · 点击标签切换</span>
            <label className="inline-flex cursor-pointer items-center gap-gutter-xs text-label-md text-on-surface-variant">
              <input type="checkbox" checked={slaOnly} onChange={(e) => setSlaOnly(e.target.checked)} /> 有 SLA
            </label>
          </div>
        </div>
        <div className="flex flex-col gap-gutter-md p-gutter-sm">
          {ORG_TYPE_ORDER.filter((t) => visible.some((p) => p.org.type === t)).map((t) => (
            <div key={t} className="flex flex-col gap-gutter-xs">
              <span className="px-gutter-sm text-label-md text-on-surface-variant">{ORG_TYPE_LABELS[t]}</span>
              <div className="flex flex-wrap gap-gutter-xs">
                {visible
                  .filter((p) => p.org.type === t)
                  .map((p) => {
                    const active = p.slug === current.slug;
                    return (
                      <button
                        key={p.slug}
                        type="button"
                        onClick={() => select(p.slug)}
                        aria-pressed={active}
                        title={`${p.org.name}：${p.offers.length} 条在售报价`}
                        className={`chip gap-gutter-xs ${active ? 'chip-on' : ''}`}
                      >
                        <span className="whitespace-nowrap">{p.org.name}</span>
                        <span className="num font-mono text-mono-sm tabular-nums opacity-70">{p.offers.length}</span>
                      </button>
                    );
                  })}
              </div>
            </div>
          ))}
          {visible.length === 0 && <p className="px-gutter-sm text-body-sm text-on-surface-variant">无匹配供应商</p>}
        </div>
      </aside>

      {/* 右侧：供应商详情 */}
      <section className="col-span-12 flex min-w-0 flex-col gap-gutter-md lg:col-span-9" aria-label="供应商详情">
        <header className="flex flex-wrap items-start justify-between gap-gutter-md rounded border border-line bg-surface-lowest p-gutter-lg">
          <div className="flex flex-col gap-gutter-xs">
            <div className="flex flex-wrap items-center gap-gutter-sm">
              <h1 className="font-headline text-headline-lg">{org.name}</h1>
              <span className="badge badge-neutral">{ORG_TYPE_LABELS[org.type]}</span>
              {maxSla != null ? (
                <span className="badge badge-success">
                  <IconVerified className="text-label-md" /> SLA {fmtPercent(maxSla, 2)}
                </span>
              ) : org.type === 'third_party_relay' ? (
                <span className="badge badge-warning">
                  <IconWarning className="text-label-md" /> 非官方渠道
                </span>
              ) : (
                <span className="badge badge-neutral">SLA 未核实</span>
              )}
            </div>
            <p className="text-body-sm text-on-surface-variant">
              在售报价 {offers.length} 条 · 模型 {modelCount} 个 · 计费方式 {billingModes.length} 种
              {current.latestVerifiedAt && (
                <>
                  {' '}
                  · 报价核实时间 <span className="num">{current.earliestVerifiedAt && current.earliestVerifiedAt !== current.latestVerifiedAt ? `${fmtDate(current.earliestVerifiedAt)} 至 ${fmtDate(current.latestVerifiedAt)}` : fmtDate(current.latestVerifiedAt)}</span>
                </>
              )}
           </p>
            {(org.parent_group || ownedModels.length > 0) && (
              <p className="text-body-sm text-on-surface-variant">
                {org.parent_group && (
                  <>
                    所属集团：{org.parent_group}
                    {siblings.length > 0 && (
                      <>
                        {' '}
                        · 同集团：
                        {siblings.map((p, i) => (
                          <span key={p.slug}>
                            {i > 0 && '、'}
                            <button type="button" onClick={() => select(p.slug)} className="underline underline-offset-2 hover:text-ink">
                              {p.org.name}
                            </button>
                          </span>
                        ))}
                      </>
                    )}
                  </>
                )}
                {ownedModels.length > 0 && (
                  <>
                    {org.parent_group && ' · '}
                    研发模型 {ownedModels.length} 个：
                    {ownedModels.map((m, i) => (
                      <span key={m.id}>
                        {i > 0 && '、'}
                        <Link href={`/models/${encodeURIComponent(m.canonical_id)}/`} className="underline underline-offset-2 hover:text-ink">
                          {m.display_name}
                        </Link>
                      </span>
                    ))}
                  </>
                )}
              </p>
            )}
         </div>
          {org.official_site && (
            <a href={org.official_site} target="_blank" rel="noopener noreferrer nofollow" className="btn btn-primary">
              前往官方：{org.name} <IconNorthEast className="text-body-sm" />
            </a>
          )}
        </header>
        {org.type === 'third_party_relay' && <RelayWarning name={org.name} />}
        {org.notes && <p className="text-label-md text-on-surface-variant">{org.notes}</p>}

        {/* 核心指标 */}
        <section aria-label="核心指标概览" className="grid grid-cols-2 divide-line rounded border border-line bg-surface-lowest md:grid-cols-4 md:divide-x">
          <div className="flex flex-col gap-gutter-xs p-gutter-md">
            <span className="text-label-md text-on-surface-variant">最低按量输入价</span>
            {minInput == null ? (
              <NullText />
            ) : (
              <>
                <span className="num font-mono text-headline-md tabular-nums text-secondary">
                  {sym}{fmtPrice(minInput)} <span className="font-sans text-body-sm font-normal text-on-surface-variant">/ 百万</span>
                </span>
                <span className="text-body-sm text-on-surface-variant">{current.minInputOffer?.model.display_name}</span>
              </>
            )}
          </div>
          <div className="flex flex-col gap-gutter-xs p-gutter-md">
            <span className="text-label-md text-on-surface-variant">支持计费方式</span>
            <div className="flex flex-wrap gap-gutter-xs pt-gutter-xs">
              {billingModes.length === 0 && <NullText />}
              {billingModes.map((m) => (
                <span key={m} className="rounded bg-surface-container px-gutter-sm py-gutter-xs text-label-md">
                  {MODE_LABELS[m]}
                </span>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-gutter-xs p-gutter-md">
            <span className="text-label-md text-on-surface-variant">SLA 服务等级</span>
            <span className="num font-mono text-headline-md tabular-nums">{maxSla == null ? <NullText /> : fmtPercent(maxSla, 2)}</span>
            <span className="text-body-sm text-on-surface-variant">{services.length ? '官方公开 SLA 协议' : '暂无已核实 SLA 协议'}</span>
          </div>
          <div className="flex flex-col gap-gutter-xs p-gutter-md">
            <span className="text-label-md text-on-surface-variant">接入与开票条件</span>
            <span className="text-body-sm">
              部署：{deploySet.length === 0 ? <NullText /> : deploySet.map((d) => DEPLOYMENT_LABEL[d]).join(' / ')}
            </span>
            <span className={`text-body-sm ${allInvoice || anyInvoice ? 'text-secondary' : 'text-error'}`}>
              {offers.length === 0 ? NA : allDirect ? '国内直连' : '部分直连'} · {allInvoice ? '可开票' : anyInvoice ? '部分可开票' : '不可开票'}
            </span>
          </div>
        </section>

        {/* 模型与计费方式 */}
        <section aria-label="支持的模型与计费方式" className="overflow-hidden rounded border border-line bg-surface-lowest">
          <div className="flex flex-wrap items-center justify-between gap-gutter-md border-b border-line bg-surface-low px-gutter-md py-gutter-sm">
            <h2 className="font-headline text-title-md">支持的模型与计费方式</h2>
            <span className="text-label-md text-on-surface-variant">单位：{currency === 'CNY' ? '元' : '美元'} / 百万 tokens（点击模型名可加入比价）</span>
          </div>
          {offers.length === 0 ? (
            <p className="p-gutter-md text-body-sm text-on-surface-variant">
              <NullText>暂无在售报价</NullText>
            </p>
          ) : (
            <div className="w-full overflow-x-auto">
              <table className="w-full border-collapse text-left text-body-md">
                <thead className="border-b border-line bg-surface-low">
                  <tr>
                    <th scope="col" className="px-gutter-md py-gutter-sm text-label-md font-medium text-on-surface-variant">模型 / ID</th>
                    <th scope="col" className="px-gutter-md py-gutter-sm text-label-md font-medium text-on-surface-variant">部署方式</th>
                    {billingModes.map((m) => (
                      <th key={m} scope="col" className="px-gutter-md py-gutter-sm text-right text-label-md font-medium text-on-surface-variant">
                        {MODE_LABELS[m]}
                      </th>
                    ))}
                    <th scope="col" className="px-gutter-md py-gutter-sm text-label-md font-medium text-on-surface-variant">最早规则核实</th>
                    <th scope="col" className="px-gutter-md py-gutter-sm text-right text-label-md font-medium text-on-surface-variant">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {offers.map((o) => {
                    // 行内展示该报价各规则中「最早」的核实时间（最保守口径），完整范围放在 title 里；
                    // 与头部「报价核实时间」的范围口径明确区分，避免两个同名日期含义不同
                    const verifiedAll = o.pricing_rules.map((r) => r.verified_at).sort();
                    const verified = verifiedAll[0];
                    const verifiedTitle = verifiedAll.length > 1 && verifiedAll[0] !== verifiedAll.at(-1) ? `各规则核实时间 ${fmtDate(verifiedAll[0])} 至 ${fmtDate(verifiedAll.at(-1)!)}` : `核实于 ${fmtDate(verified!)}`;
                    return (
                      <tr key={o.id} className="transition-colors duration-100 hover:bg-surface-low">
                        <td className="px-gutter-md py-gutter-md align-middle">
                          <div className="flex flex-col gap-gutter-xs">
                            <Link href={`/models/${encodeURIComponent(o.model.canonical_id)}/`} className="font-medium text-ink hover:text-primary hover:underline">
                              {o.model.display_name}
                            </Link>
                            <span className="font-mono text-mono-sm text-on-surface-variant">
                              {o.provider_model_id ?? o.model.canonical_id}
                              {o.model.context_window ? ` · 上下文 ${fmtInt(o.model.context_window)}` : ''}
                            </span>
                          </div>
                        </td>
                        <td className="px-gutter-md py-gutter-md text-body-sm">{DEPLOYMENT_LABEL[o.deployment]}</td>
                        {billingModes.map((m) => {
                          const p = priceCell(o, m);
                          return (
                            <td key={m} className="num px-gutter-md py-gutter-md text-right font-mono text-mono-md tabular-nums" title={p?.title || undefined}>
                              {p ? <span className="whitespace-nowrap">{p.text}</span> : <span className="font-sans text-on-surface-variant">·</span>}
                            </td>
                          );
                        })}
                        <td className="num px-gutter-md py-gutter-md font-mono text-mono-sm tabular-nums text-on-surface-variant" title={verified ? verifiedTitle : undefined}>{verified ? fmtDate(verified) : NA}</td>
                        <td className="px-gutter-md py-gutter-md text-right">
                          <Link href={`/compare/?model=${encodeURIComponent(o.model.display_name)}`} className="btn btn-secondary">
                            加入比价
                          </Link>
                          <OfferLink slug={o.slug} className="ml-2 text-label-md">
                            详情
                          </OfferLink>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {/* 已下架 / 长期未核实的报价不在上表，但纠错入口与历史变更仍可能指向它们：单独列出并标注状态 */}
          {retiredOffers.length > 0 && (
            <div className="border-t border-line p-gutter-md">
              <h3 className="mb-gutter-xs text-label-md font-medium text-on-surface-variant">已下架或长期未核实的报价（{retiredOffers.length}）</h3>
              <ul className="flex flex-col gap-gutter-xs text-body-sm">
                {retiredOffers.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center gap-gutter-sm">
                    <Link href={`/models/${encodeURIComponent(o.model.canonical_id)}/`} className="font-medium text-ink hover:text-primary hover:underline">
                      {o.model.display_name}
                    </Link>
                    <span className="badge badge-neutral">{o.status === 'deprecated' ? '已下架' : '长期未核实'}</span>
                    <OfferLink slug={o.slug} className="text-label-md">
                      查看历史报价
                    </OfferLink>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* 元数据 2 栏 */}
        <section aria-label="服务属性与核实信息" className="grid gap-gutter-md md:grid-cols-2">
          <div className="rounded border border-line bg-surface-lowest p-gutter-md">
            <h2 className="mb-gutter-sm font-headline text-title-md">服务属性与采购核验</h2>
            {services.length === 0 ? (
              <p className="text-body-sm text-on-surface-variant">
                <NullText>暂无已核实的服务属性</NullText>
              </p>
            ) : (
              <dl className="divide-y divide-line">
                {services.map((s, i) => {
                  const rows: [string, React.ReactNode][] = [
                    ['SLA 协议', s.sla_percent_micro == null ? <NullText /> : <>{fmtPercent(s.sla_percent_micro, 2)}{s.sla_scope_note ? ` · ${s.sla_scope_note}` : ''}</>],
                    ['限流（TPM / RPM）', s.rate_limit_tpm == null && s.rate_limit_rpm == null ? <NullText /> : `${s.rate_limit_tpm ? fmtInt(s.rate_limit_tpm) : NA} / ${s.rate_limit_rpm ? fmtInt(s.rate_limit_rpm) : NA}`],
                    ['P95 延迟', s.p95_latency_ms == null ? <NullText /> : `${fmtInt(s.p95_latency_ms)} ms`],
                    ['私有化部署 / 审计日志', `${s.private_deployment ? '支持' : NA} / ${s.audit_log ? '支持' : NA}`],
                    ['合规说明', s.compliance_notes ?? <NullText />],
                    ['核实时间与来源', <>{s.verified_at ? fmtDate(s.verified_at) : NA}{s.source && <SourceLink url={s.source.url} publisher={s.source.publisher} />}</>],
                  ];
                  return rows.map(([k, v]) => (
                    <div key={`${i}-${k}`} className="flex items-start justify-between gap-gutter-md py-gutter-sm">
                      <dt className="text-label-md text-on-surface-variant">{k}</dt>
                      <dd className="text-right text-body-sm">{v}</dd>
                    </div>
                  ));
                })}
              </dl>
            )}
          </div>

          <div className="flex flex-col justify-between gap-gutter-sm rounded border border-line bg-surface-lowest p-gutter-md">
            <div className="flex flex-col gap-gutter-sm">
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-title-md">来源与变更记录</h2>
                <Link href="/changes/" className="text-label-md text-primary hover:underline">
                  查看全部变更
                </Link>
              </div>
              <ul className="space-y-1 text-body-sm">
                {sources.map((s) => (
                  <li key={s.url} className="flex flex-wrap items-center gap-gutter-sm">
                    <SourceLink url={s.url} publisher={s.publisher} />
                    {s.fetch_status === 'stale' && <span className="badge badge-warning">最近一次抓取失败</span>}
                    <span className="text-label-md text-on-surface-variant">{SOURCE_TYPE_LABEL[s.source_type] ?? s.source_type}</span>
                  </li>
                ))}
                {sources.length === 0 && <li className="text-on-surface-variant">暂无来源</li>}
              </ul>
              <p className="text-body-sm text-on-surface-variant">各报价核实时间见上方表格；价格转载自官方定价页，以官方为准。</p>
            </div>
            <div className="rounded border border-line bg-surface-low p-gutter-sm text-body-sm text-on-surface-variant">
              {changes.length === 0
                ? `${META.snapshot_date} 初始快照入库，暂无后续价格变更记录。`
                : changes.slice(0, 10).map((c) => (
                    <div key={c.id} className="flex flex-wrap items-center justify-between gap-gutter-sm border-b border-line py-gutter-xs last:border-0">
                      <span className="num font-mono text-mono-sm">{fmtDateTime(c.detected_at)}</span>
                      <span className="text-ink">{changeText(c)}</span>
                      <span className="text-label-md">{STATUS_LABEL[c.review_status]}</span>
                    </div>
                  ))}
              {changes.length > 10 && (
                <Link href="/changes/" className="mt-gutter-xs inline-block text-label-md text-primary hover:underline">
                  仅展示最近 10 条，另有 {changes.length - 10} 条
                </Link>
              )}
            </div>
          </div>
        </section>
      </section>
    </div>
  );
}
