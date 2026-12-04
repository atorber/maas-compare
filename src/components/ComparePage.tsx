'use client';

import { useEffect, useMemo, useState } from 'react';
import type { BillingMode, MicroField, Offer, OrgType, PricingRule } from '@/lib/data';
import { MODELS, OFFERS, usdToCny } from '@/lib/data';
import { fmtDate, fmtMult, fmtPrice, MICRO, MODE_LABELS, NA, ORG_TYPE_LABELS, ORG_TYPE_ORDER } from '@/lib/format';
import { effectiveUnitPrice, DEFAULT_SCENARIO } from '@/lib/pricing';
import { NullText, OfferLink, OrgTypeTag, ProviderLink, SourceLink, VerifiedBadge } from './ui';

type SortKey = 'effective' | 'input' | 'output' | 'cache' | 'batch' | 'provider' | 'model' | 'verified';

interface Row {
  offer: Offer;
  base: PricingRule | null; // 当前计费模式对应规则
  batch: PricingRule | null;
  effective: number | null;
}

const ALL_MODES: BillingMode[] = ['on_demand', 'tiered', 'peak_offpeak', 'batch', 'cache', 'subscription'];

export function ComparePage() {
  const [keyword, setKeyword] = useState('');
  const [pinned, setPinned] = useState<Set<number>>(new Set());
  const [orgTypes, setOrgTypes] = useState<Set<OrgType>>(new Set());
  const [direct, setDirect] = useState(false);
  const [invoice, setInvoice] = useState(false);
  const [deployment, setDeployment] = useState<'' | Offer['deployment']>('');
  const [mode, setMode] = useState<'' | BillingMode>('');
  const [currency, setCurrency] = useState<'CNY' | 'USD'>('CNY');
  const [sortKey, setSortKey] = useState<SortKey>('effective');
  const [sortDir, setSortDir] = useState<1 | -1>(1);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const kw = keyword.trim().toLowerCase();
  // 支持从详情页 /compare/?model=名称 进入时自动指定模型
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('model');
    if (!q) return;
    const m = MODELS.find((x) => x.display_name === q || x.canonical_id === q);
    if (m) setPinned(new Set([m.id]));
  }, []);
  // 选择模型后同步地址栏 ?model=，便于分享；清空时移除参数
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const current = url.searchParams.get('model');
    if (pinned.size === 1) {
      const m = MODELS.find((x) => x.id === [...pinned][0]);
      if (m && current !== m.display_name) {
        url.searchParams.set('model', m.display_name);
        window.history.replaceState(null, '', url);
      }
    } else if (pinned.size === 0 && current) {
      url.searchParams.delete('model');
      window.history.replaceState(null, '', url);
    }
  }, [pinned]);
  const modelHits = useMemo(() => {
    if (!kw) return [];
    return MODELS.filter((m) => [m.display_name, m.canonical_id, ...m.aliases, ...m.provider_aliases].some((s) => s.toLowerCase().includes(kw))).slice(0, 8);
  }, [kw]);

  const rows = useMemo<Row[]>(() => {
    const modelOk = (o: Offer) => {
      if (pinned.size) return pinned.has(o.model.id);
      if (!kw) return true;
      const m = o.model;
      return [m.display_name, m.canonical_id, ...m.aliases, o.provider_model_id ?? ''].some((s) => s.toLowerCase().includes(kw));
    };
    return OFFERS.filter(
      (o) =>
        o.status === 'active' &&
        modelOk(o) &&
        (!orgTypes.size || orgTypes.has(o.provider.type)) &&
        (!direct || o.direct_connect_cn === 1) &&
        (!invoice || o.invoice_support === 1) &&
        (!deployment || o.deployment === deployment) &&
        (!mode || o.pricing_rules.some((r) => r.billing_mode === mode)),
    ).map((offer) => {
      const base = mode ? (offer.pricing_rules.find((r) => r.billing_mode === mode) ?? null) : (offer.pricing_rules.find((r) => r.billing_mode === 'on_demand') ?? offer.pricing_rules.find((r) => r.billing_mode === 'peak_offpeak') ?? offer.pricing_rules[0] ?? null);
      const batch = offer.pricing_rules.find((r) => r.billing_mode === 'batch') ?? null;
      return { offer, base, batch, effective: effectiveUnitPrice(offer, DEFAULT_SCENARIO) };
    });
  }, [kw, pinned, orgTypes, direct, invoice, deployment, mode]);

  const sorted = useMemo(() => {
    const fx = usdToCny();
    const price = (r: PricingRule | null, f: MicroField) => {
      if (!r) return null;
      const v = r[f];
      if (v == null) return null;
      if (currency === 'CNY') return r.currency === 'USD' ? v * (r.fx_rate_micro / MICRO) : v;
      return r.currency === 'USD' ? v : v / fx;
    };
    const val = (row: Row): number | string | null => {
      switch (sortKey) {
        case 'effective':
          return row.effective;
        case 'input':
          return price(row.base, 'input_price_micro');
        case 'output':
          return price(row.base, 'output_price_micro');
        case 'cache':
          return price(row.base, 'cache_hit_input_micro') ?? price(row.offer.pricing_rules.find((r) => r.billing_mode === 'cache') ?? null, 'cache_hit_input_micro');
        case 'batch':
          return price(row.batch, 'batch_input_micro');
        case 'provider':
          return row.offer.provider.name;
        case 'model':
          return row.offer.model.display_name;
        case 'verified':
          return row.base?.verified_at ?? '';
      }
    };
    return [...rows].sort((a, b) => {
      const va = val(a);
      const vb = val(b);
      if (va == null && vb == null) return a.offer.id - b.offer.id;
      if (va == null) return 1; // 未核实永远排最后
      if (vb == null) return -1;
      const c = typeof va === 'string' ? va.localeCompare(vb as string, 'zh-CN') : (va as number) - (vb as number);
      return c * sortDir;
    });
  }, [rows, sortKey, sortDir, currency]);

  const toggle = (set: Set<number | string>, v: number | string) => {
    const n = new Set(set);
    if (n.has(v)) n.delete(v);
    else n.add(v);
    return n;
  };

  const setSort = (k: SortKey) => {
    if (k === sortKey) setSortDir((d) => (d === 1 ? -1 : 1));
    else {
      setSortKey(k);
      setSortDir(k === 'provider' || k === 'model' || k === 'verified' ? 1 : 1);
    }
  };

  const arrow = (k: SortKey) => (sortKey === k ? (sortDir === 1 ? ' ▲' : ' ▼') : '');
  const disp = (r: PricingRule | null, f: MicroField) => {
    if (!r) return <NullText>—</NullText>;
    const v = r[f];
    if (v == null) return <NullText />;
    if (currency === 'CNY') return <>¥{fmtPrice(r.currency === 'USD' ? v * (r.fx_rate_micro / MICRO) : v)}</>;
    const u = r.currency === 'USD' ? v / MICRO : v / MICRO / usdToCny();
    return <>${u.toFixed(u < 1 ? 3 : 2)}</>;
  };

  const Th = ({ k, children, className = '', title }: { k: SortKey; children: React.ReactNode; className?: string; title?: string }) => (
    <th className={`th-sort px-2 py-2 text-left text-[12px] font-medium text-muted ${className}`} onClick={() => setSort(k)} title={title}>
      {children}
      {arrow(k)}
    </th>
  );

  const selectedOffers = OFFERS.filter((o) => selected.has(o.id));
  const diffRows = selectedOffers.length >= 2 ? buildDiff(selectedOffers, currency) : [];

  return (
    <div className="space-y-4">
      {/* 筛选栏 */}
      <div className="card space-y-3 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="field min-w-[200px]"
            value={pinned.size === 1 ? String([...pinned][0]) : pinned.size > 1 ? '__multi__' : ''}
            onChange={(e) => setPinned(e.target.value && e.target.value !== '__multi__' ? new Set([Number(e.target.value)]) : new Set())}
            title="直接选择一个模型，只看它的报价"
          >
            <option value="">全部模型</option>
            {pinned.size > 1 && (
              <option value="__multi__" disabled>
                已指定 {pinned.size} 个模型（用搜索可继续添加）
              </option>
            )}
            {[...MODELS].sort((a, b) => a.display_name.localeCompare(b.display_name, 'zh-CN')).map((m) => (
              <option key={m.id} value={m.id}>
                {m.display_name}（{m.active_offers} 条报价）
              </option>
            ))}
          </select>
          <div className="relative min-w-[240px] flex-1">
            <input className="field w-full" placeholder="搜索模型（名称 / 别名 / 供应商模型 ID），如 glm-5.4、deepseek" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
            {kw && modelHits.length > 0 && (
              <ul className="absolute left-0 right-0 top-full z-10 mt-1 max-h-64 overflow-auto rounded-md border border-line bg-white shadow">
                {modelHits.map((m) => (
                  <li key={m.id}>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between px-3 py-1.5 text-left text-sm hover:bg-gray-50"
                      onClick={() => {
                        setPinned((p) => new Set(p).add(m.id));
                        setKeyword('');
                      }}
                    >
                      <span>
                        {m.display_name} <span className="text-xs text-muted">{m.canonical_id}</span>
                      </span>
                      <span className="text-xs text-muted">{m.active_offers} 条报价</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <select className="field" value={deployment} onChange={(e) => setDeployment(e.target.value as '' | Offer['deployment'])}>
            <option value="">全部部署方式</option>
            <option value="public_api">公有 API</option>
            <option value="hybrid">混合</option>
            <option value="private">私有化</option>
          </select>
          <select className="field" value={mode} onChange={(e) => setMode(e.target.value as '' | BillingMode)}>
            <option value="">价格列：按量计费</option>
            {ALL_MODES.filter((m) => m !== 'on_demand').map((m) => (
              <option key={m} value={m}>
                价格列：{MODE_LABELS[m]}
              </option>
            ))}
          </select>
          <select className="field" value={currency} onChange={(e) => setCurrency(e.target.value as 'CNY' | 'USD')}>
            <option value="CNY">CNY ¥</option>
            <option value="USD">USD $</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-muted">供应商类型：</span>
            {ORG_TYPE_ORDER.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setOrgTypes((s) => toggle(s, t) as Set<OrgType>)}
                className={`rounded-full border px-2.5 py-0.5 ${orgTypes.has(t) ? 'border-accent bg-accent text-white' : 'border-line bg-white text-ink hover:border-accent'}`}
              >
                {ORG_TYPE_LABELS[t]}
              </button>
            ))}
          </div>
          <label className="inline-flex items-center gap-1">
            <input type="checkbox" checked={direct} onChange={(e) => setDirect(e.target.checked)} /> 国内直连
          </label>
          <label className="inline-flex items-center gap-1">
            <input type="checkbox" checked={invoice} onChange={(e) => setInvoice(e.target.checked)} /> 可开票
          </label>
          <span className="text-xs text-muted">
            共 {rows.length} 条报价 · 默认按「{DEFAULT_SCENARIO.label}」有效单价升序（未核实排末尾）
          </span>
        </div>
        {pinned.size > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted">已指定模型：</span>
            {MODELS.filter((m) => pinned.has(m.id)).map((m) => (
              <span key={m.id} className="inline-flex items-center gap-1 rounded bg-gray-100 px-2 py-0.5">
                {m.display_name}
                <button type="button" className="text-muted hover:text-ink" onClick={() => setPinned((p) => toggle(p, m.id) as Set<number>)} title="移除">
                  ×
                </button>
              </span>
            ))}
            <button type="button" className="text-accent hover:underline" onClick={() => setPinned(new Set())}>
              清空
            </button>
          </div>
        )}
      </div>

      {/* 差异对比模式 */}
      {selectedOffers.length >= 2 && selectedOffers.length <= 4 && (
        <div className="card overflow-x-auto p-3">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold">差异对比（{selectedOffers.length} 条，只显示有差异的字段）</h2>
            <button type="button" className="text-xs text-accent hover:underline" onClick={() => setSelected(new Set())}>
              退出对比
            </button>
          </div>
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="px-2 py-1 font-medium">字段</th>
                {selectedOffers.map((o) => (
                  <th key={o.id} className="px-2 py-1 font-medium">
                    {o.provider.name}
                    <span className="block text-[11px] font-normal">{o.model.display_name}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {diffRows.map((r) => (
                <tr key={r.field} className="border-b border-line/60 align-top last:border-0">
                  <td className="px-2 py-1.5 text-muted">{r.label}</td>
                  {r.values.map((v, i) => (
                    <td key={i} className="px-2 py-1.5">
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
              {diffRows.length === 0 && (
                <tr>
                  <td colSpan={selectedOffers.length + 1} className="px-2 py-3 text-center text-muted">
                    所选报价在已核实字段上完全一致
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* 主表 */}
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[1180px] text-[13px]">
          <thead className="border-b border-line bg-gray-50/60">
            <tr>
              <th className="w-8 px-2 py-2 text-left text-[12px] font-medium text-muted" title="勾选 2–4 条进入差异对比">
                对比
              </th>
              <Th k="provider">供应商</Th>
              <Th k="model">模型</Th>
              <Th k="effective" className="bg-blue-50/60" title={`有效单价 = 有效输入价 × ${DEFAULT_SCENARIO.inputWeight} + 有效输出价 × ${DEFAULT_SCENARIO.outputWeight}（缓存命中率 ${DEFAULT_SCENARIO.cacheRatio * 100}%，${DEFAULT_SCENARIO.label}）`}>
                有效单价 ¥
              </Th>
              <Th k="input" title={mode ? MODE_LABELS[mode] : '按量计费'}>
                输入价{mode ? `（${MODE_LABELS[mode]}）` : ''}
              </Th>
              <Th k="output" title={mode ? MODE_LABELS[mode] : '按量计费'}>
                输出价{mode ? `（${MODE_LABELS[mode]}）` : ''}
              </Th>
              <Th k="cache">缓存命中</Th>
              <Th k="batch">Batch 输入 / 输出</Th>
              <th className="px-2 py-2 text-left text-[12px] font-medium text-muted">峰谷 / 闲时</th>
              <th className="px-2 py-2 text-left text-[12px] font-medium text-muted">免费额度</th>
              <th className="px-2 py-2 text-left text-[12px] font-medium text-muted">SLA</th>
              <th className="px-2 py-2 text-left text-[12px] font-medium text-muted">国内直连</th>
              <th className="px-2 py-2 text-left text-[12px] font-medium text-muted">可开票</th>
              <Th k="verified">最后核实</Th>
            </tr>
          </thead>
          <tbody>
            {sorted.map(({ offer, base, batch, effective }) => {
              const peak = offer.pricing_rules.find((r) => r.billing_mode === 'peak_offpeak');
              const cache = offer.pricing_rules.find((r) => r.billing_mode === 'cache');
              const sub = offer.pricing_rules.find((r) => r.billing_mode === 'subscription');
              const cachePrice = base?.cache_hit_input_micro ?? cache?.cache_hit_input_micro ?? null;
              const cacheRule = base?.cache_hit_input_micro != null ? base : cache;
              return (
                <tr key={offer.id} className="border-b border-line/70 hover:bg-blue-50/30">
                  <td className="px-2 py-2">
                    <input
                      type="checkbox"
                      checked={selected.has(offer.id)}
                      onChange={() =>
                        setSelected((s) => {
                          const n = new Set(s);
                          if (n.has(offer.id)) n.delete(offer.id);
                          else if (n.size < 4) n.add(offer.id);
                          return n;
                        })
                      }
                    />
                  </td>
                  <td className="px-2 py-2">
                    <div className="flex items-center gap-1.5">
                      <OfferLink slug={offer.slug}>{offer.provider.name}</OfferLink>
                      <OrgTypeTag type={offer.provider.type} />
                    </div>
                    {offer.provider.type === 'third_party_relay' && <div className="text-[11px] text-rose-600">非官方渠道</div>}
                    {offer.deployment !== 'public_api' && <div className="text-[11px] text-muted">{offer.deployment === 'private' ? '私有化' : '混合部署'}</div>}
                    <ProviderLink seedKey={offer.provider.seed_key} className="text-[11px]">
                      供应商页
                    </ProviderLink>
                  </td>
                  <td className="px-2 py-2">
                    <div>{offer.model.display_name}</div>
                    <div className="text-[11px] text-muted">{offer.provider_model_id ?? offer.model.canonical_id}</div>
                  </td>
                  <td className="num px-2 py-2 font-medium">{effective == null ? <NullText /> : `¥${fmtPrice(effective * MICRO)}`}</td>
                  <td className="num px-2 py-2">{disp(base, 'input_price_micro')}</td>
                  <td className="num px-2 py-2">{disp(base, 'output_price_micro')}</td>
                  <td className="num px-2 py-2">
                    {cachePrice == null ? <NullText /> : disp(cacheRule ?? null, 'cache_hit_input_micro')}
                  </td>
                  <td className="num px-2 py-2">
                    {batch ? (
                      <>
                        {disp(batch, 'batch_input_micro')} / {disp(batch, 'batch_output_micro')}
                      </>
                    ) : (
                      <NullText>—</NullText>
                    )}
                  </td>
                  <td className="num px-2 py-2">
                    {peak ? (
                      <>
                        峰 {fmtMult(peak.peak_multiplier_micro)} · 谷 {fmtMult(peak.offpeak_multiplier_micro)}
                      </>
                    ) : (
                      <NullText>—</NullText>
                    )}
                  </td>
                  <td className="max-w-[180px] px-2 py-2 text-xs text-muted">
                    <span className="line-clamp-2" title={base?.free_quota_desc ?? sub?.free_quota_desc ?? undefined}>
                      {base?.free_quota_desc ?? sub?.free_quota_desc ?? <NullText>—</NullText>}
                    </span>
                  </td>
                  <td className="num px-2 py-2">{offer.service_attributes?.sla_percent_micro == null ? <NullText /> : `${(offer.service_attributes.sla_percent_micro / MICRO).toFixed(2)}%`}</td>
                  <td className="px-2 py-2">{offer.direct_connect_cn ? <span className="text-ok">✓</span> : <span className="text-muted">—</span>}</td>
                  <td className="px-2 py-2">{offer.invoice_support ? <span className="text-ok">✓</span> : <span className="text-muted">—</span>}</td>
                  <td className="px-2 py-2">
                    <SourceLink url={base?.source.url ?? null} publisher={base?.source.publisher} verifiedAt={base?.verified_at} verifiedBy={base?.verified_by} />
                  </td>
                </tr>
              );
            })}
            {sorted.length === 0 && (
              <tr>
                <td colSpan={13} className="px-4 py-8 text-center text-muted">
                  没有匹配的报价，试试放宽筛选条件
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">
        价格单位：元 / 百万 tokens（{currency === 'CNY' ? `USD 报价按 1 USD = ${usdToCny()} CNY 折算` : 'CNY 报价按同一汇率折算为 USD'}）。「{NA}」表示该字段尚未核实，不以 0 或默认值代替。勾选 2–4 条报价可进入差异对比模式。
      </p>
    </div>
  );
}

function buildDiff(offers: Offer[], currency: 'CNY' | 'USD') {
  type Cell = React.ReactNode;
  const same = (xs: Cell[]) => xs.every((x) => JSON.stringify(x) === JSON.stringify(xs[0]));
  const fmt = (rule: PricingRule | null | undefined, f: MicroField): Cell => {
    if (!rule || rule[f] == null) return NA;
    const v = rule[f]!;
    const y = rule.currency === 'USD' ? v * (rule.fx_rate_micro / MICRO) : v;
    return currency === 'CNY' ? `¥${fmtPrice(y)}` : `$${(y / usdToCny() / MICRO).toFixed(3)}`;
  };
  type Field = { key: string; label: string; get: (o: Offer) => Cell };
  const F = (key: string, label: string, get: (o: Offer) => Cell): Field => ({ key, label, get });
  const rule = (o: Offer, m: BillingMode) => o.pricing_rules.find((r) => r.billing_mode === m);
  const perMode: Field[] = (['on_demand', 'peak_offpeak', 'tiered', 'batch', 'cache', 'subscription'] as BillingMode[]).flatMap((m): Field[] => {
    const list: Field[] = [
      F(`${m}.input`, `${MODE_LABELS[m]} · 输入价`, (o) => fmt(rule(o, m), 'input_price_micro')),
      F(`${m}.output`, `${MODE_LABELS[m]} · 输出价`, (o) => fmt(rule(o, m), 'output_price_micro')),
      F(`${m}.cache`, `${MODE_LABELS[m]} · 缓存命中价`, (o) => fmt(rule(o, m), 'cache_hit_input_micro')),
    ];
    if (m === 'batch') list.push(F(`${m}.bin`, `${MODE_LABELS[m]} · Batch 输入 / 输出价`, (o) => `${fmt(rule(o, m), 'batch_input_micro')} / ${fmt(rule(o, m), 'batch_output_micro')}`));
    if (m === 'peak_offpeak')
      list.push(
        F(`${m}.peak`, `${MODE_LABELS[m]} · 高峰倍率`, (o) => fmtMult(rule(o, m)?.peak_multiplier_micro)),
        F(`${m}.offpeak`, `${MODE_LABELS[m]} · 闲时倍率`, (o) => fmtMult(rule(o, m)?.offpeak_multiplier_micro)),
      );
    list.push(F(`${m}.quota`, `${MODE_LABELS[m]} · 免费额度 / 说明`, (o) => rule(o, m)?.free_quota_desc ?? NA));
    return list;
  });
  const fields: Field[] = [
    F('provider', '供应商 / 类型', (o) => `${o.provider.name}（${ORG_TYPE_LABELS[o.provider.type]}）`),
    F('model', '模型 / 供应商模型 ID', (o) => `${o.model.display_name} · ${o.provider_model_id ?? o.model.canonical_id}`),
    F('deployment', '部署方式', (o) => o.deployment),
    F('direct', '国内直连', (o) => (o.direct_connect_cn ? '是' : '否')),
    F('invoice', '可开票', (o) => (o.invoice_support ? '是' : '否')),
    F('retention', '数据留存', (o) => o.data_retention ?? NA),
    ...perMode,
    F('sla', 'SLA', (o) => (o.service_attributes?.sla_percent_micro == null ? NA : `${(o.service_attributes.sla_percent_micro / MICRO).toFixed(2)}%`)),
    F('tpm', '限流 TPM', (o) => (o.service_attributes?.rate_limit_tpm == null ? NA : o.service_attributes.rate_limit_tpm.toLocaleString('zh-CN'))),
    F('context', '上下文窗口', (o) => o.model.context_window ?? NA),
    F('verified', '最后核实', (o) => fmtDate(o.pricing_rules.map((r) => r.verified_at).sort()[0] ?? null)),
  ];
  const out: { field: string; label: string; values: Cell[] }[] = [];
  for (const f of fields) {
    const values = offers.map(f.get);
    if (!same(values)) out.push({ field: f.key, label: f.label, values });
  }
  return out;
}
