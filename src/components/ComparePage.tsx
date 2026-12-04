'use client';

import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { BillingMode, MicroField, Offer, OrgType, PricingRule } from '@/lib/data';
import { META, MODELS, OFFERS, usdToCny } from '@/lib/data';
import { fmtDate, fmtInt, fmtMult, fmtPrice, MICRO, MODE_LABELS, NA, ORG_TYPE_LABELS, ORG_TYPE_ORDER } from '@/lib/format';
import { DEFAULT_SCENARIO, effectiveUnitPrice, scoreOffers } from '@/lib/pricing';
import { NullText, OfferLink, OrgTypeTag, ProviderLink, SourceLink } from './ui';
import { useCurrency } from './currency';
import { IconArrowLeft, IconCalculate, IconClose, IconCompare, IconLink, IconNorthEast, IconRows, IconSearch, IconTable } from './icons';

type SortKey = 'effective' | 'input' | 'output' | 'cache' | 'batch' | 'provider' | 'model' | 'verified';
type View = 'table' | 'grouped';

interface Row {
  offer: Offer;
  base: PricingRule | null; // 当前「价格列」计费模式对应的规则
  batch: PricingRule | null;
  effective: number | null; // 有效单价（元 / 百万 tokens，CNY）
}

const ALL_MODES: BillingMode[] = ['on_demand', 'tiered', 'peak_offpeak', 'batch', 'cache', 'subscription'];
const MAX_PICK = 4;

/** 差异对比页的月度成本预设 */
const COST_PRESETS = [
  { key: 'dev', label: '轻量开发 · 10M tokens/月', inM: 10, outM: 3, batch: 0, peak: 0.7 },
  { key: 'prod', label: '生产后端 · 100M tokens/月', inM: 100, outM: 30, batch: 0, peak: 0.7 },
  { key: 'batch', label: '高并发批处理 · 500M tokens/月', inM: 500, outM: 150, batch: 0.8, peak: 0 },
];

export function ComparePage() {
  const { currency, fx } = useCurrency();
  const [keyword, setKeyword] = useState('');
  const [pinned, setPinned] = useState<Set<number>>(new Set());
  const [orgTypes, setOrgTypes] = useState<Set<OrgType>>(new Set());
  const [direct, setDirect] = useState(false);
  const [invoice, setInvoice] = useState(false);
  const [slaOnly, setSlaOnly] = useState(false);
  const [deployment, setDeployment] = useState<'' | Offer['deployment']>('');
  const [mode, setMode] = useState<'' | BillingMode>('');
  const [sortKey, setSortKey] = useState<SortKey>('effective');
  const [sortDir, setSortDir] = useState<1 | -1>(1);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [view, setView] = useState<View>('table');
  const [showDiff, setShowDiff] = useState(false);
  const [diffOnly, setDiffOnly] = useState(false);
  const [costPreset, setCostPreset] = useState('prod');
  const [drawerId, setDrawerId] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  const deferredKeyword = useDeferredValue(keyword);
  const kw = deferredKeyword.trim().toLowerCase();

  // 打开页面时恢复 ?model=（指定模型）与 ?compare=（差异对比模式）
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const m = q.get('model');
    if (m) {
      const hit = MODELS.find((x) => x.display_name === m || x.canonical_id === m);
      if (hit) setPinned(new Set([hit.id]));
    }
    const c = q.get('compare');
    if (c) {
      const slugs = c.split(',').filter(Boolean);
      const ids = OFFERS.filter((o) => slugs.includes(o.slug)).slice(0, MAX_PICK).map((o) => o.id);
      if (ids.length >= 2) {
        setSelected(new Set(ids));
        setShowDiff(true);
      }
    }
  }, []);

  // 选择单个模型时同步地址栏 ?model=，便于分享；清空时移除参数
  useEffect(() => {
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

  // 差异对比模式写入地址栏 ?compare=slug1,slug2
  useEffect(() => {
    const url = new URL(window.location.href);
    const next = showDiff && selected.size >= 2 ? OFFERS.filter((o) => selected.has(o.id)).map((o) => o.slug).join(',') : '';
    if (url.searchParams.get('compare') !== next) {
      if (next) url.searchParams.set('compare', next);
      else url.searchParams.delete('compare');
      window.history.replaceState(null, '', url);
    }
  }, [showDiff, selected]);

  useEffect(() => {
    if (selected.size < 2) setShowDiff(false);
  }, [selected.size]);

  /** 与搜索词、模型选择无关的筛选条件（供应商类型、直连、开票、SLA、部署方式、计费模式） */
  const matchFacets = (o: Offer) =>
    (!orgTypes.size || orgTypes.has(o.provider.type)) &&
    (!direct || o.direct_connect_cn === 1) &&
    (!invoice || o.invoice_support === 1) &&
    (!slaOnly || o.service_attributes?.sla_percent_micro != null) &&
    (!deployment || o.deployment === deployment) &&
    (!mode || o.pricing_rules.some((r) => r.billing_mode === mode));

  /** 当前筛选下仍有在售报价的模型；用于模型下拉框与搜索联想，避免列出已被筛掉的模型 */
  const eligibleModels = useMemo(() => {
    const ids = new Set<number>();
    for (const o of OFFERS) if (o.status === 'active' && matchFacets(o)) ids.add(o.model.id);
    return ids;
  }, [orgTypes, direct, invoice, slaOnly, deployment, mode]);

  const modelHits = useMemo(() => {
    if (!kw) return [];
    return MODELS.filter(
      (m) =>
        eligibleModels.has(m.id) &&
        [m.display_name, m.canonical_id, ...m.aliases, ...m.provider_aliases].some((s) => s.toLowerCase().includes(kw)),
    ).slice(0, 8);
  }, [kw, eligibleModels]);

  const rows = useMemo<Row[]>(() => {
    const modelOk = (o: Offer) => {
      if (pinned.size) return pinned.has(o.model.id);
      if (!kw) return true;
      const m = o.model;
      return [m.display_name, m.canonical_id, ...m.aliases, o.provider_model_id ?? '', o.provider.name].some((s) => s.toLowerCase().includes(kw));
    };
    return OFFERS.filter((o) => o.status === 'active' && matchFacets(o) && modelOk(o)).map((offer) => {
      const base = mode
        ? (offer.pricing_rules.find((r) => r.billing_mode === mode) ?? null)
        : (offer.pricing_rules.find((r) => r.billing_mode === 'on_demand') ?? offer.pricing_rules.find((r) => r.billing_mode === 'peak_offpeak') ?? offer.pricing_rules[0] ?? null);
      const batch = offer.pricing_rules.find((r) => r.billing_mode === 'batch') ?? null;
      return { offer, base, batch, effective: effectiveUnitPrice(offer, DEFAULT_SCENARIO) };
    });
  }, [kw, pinned, orgTypes, direct, invoice, slaOnly, deployment, mode]);

  /** 规则字段换算为当前币种的数值（微单位）；Batch 行允许只填 input/output_price_micro，缺 batch_*_micro 时回退 */
  const conv = (r: PricingRule | null | undefined, f: MicroField): number | null => {
    if (!r) return null;
    const fallback = f === 'batch_input_micro' ? 'input_price_micro' : f === 'batch_output_micro' ? 'output_price_micro' : null;
    const raw = r[f] ?? (fallback ? r[fallback] : null);
    if (raw == null) return null;
    const v = raw;
    const cny = r.currency === 'USD' ? v * (r.fx_rate_micro / MICRO) : v;
    return currency === 'CNY' ? cny : cny / fx;
  };
  const sym = currency === 'CNY' ? '¥' : '$';
  const money = (micro: number | null, digits = 2) => (micro == null ? <NullText /> : `${sym}${fmtPrice(micro, digits)}`);
  /** 纯文本版本（用于拼接字符串，避免把 JSX 塞进模板字符串） */
  const moneyText = (micro: number | null, digits = 2): string | null => (micro == null ? null : `${sym}${fmtPrice(micro, digits)}`);
  const pairText = (r: PricingRule | null | undefined, f: MicroField, g: MicroField): string | null => {
    const a = moneyText(conv(r, f));
    const b = moneyText(conv(r, g));
    return a == null && b == null ? null : `${a ?? NA} / ${b ?? NA}`;
  };

  const sorted = useMemo(() => {
    const val = (row: Row): number | string | null => {
      switch (sortKey) {
        case 'effective':
          return row.effective;
        case 'input':
          return conv(row.base, 'input_price_micro');
        case 'output':
          return conv(row.base, 'output_price_micro');
        case 'cache':
          return conv(row.base, 'cache_hit_input_micro') ?? conv(row.offer.pricing_rules.find((r) => r.billing_mode === 'cache'), 'cache_hit_input_micro');
        case 'batch':
          return conv(row.batch, 'batch_input_micro');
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sortKey, sortDir, currency, fx]);

  // 同模型最低有效单价（用于「同模型最低」徽章与绿色高亮）
  const minEffByModel = useMemo(() => {
    const m = new Map<number, number>();
    for (const r of rows) {
      if (r.effective == null) continue;
      const cur = m.get(r.offer.model.id);
      if (cur == null || r.effective < cur) m.set(r.offer.model.id, r.effective);
    }
    return m;
  }, [rows]);

  const toggle = <T,>(set: Set<T>, v: T) => {
    const n = new Set(set);
    if (n.has(v)) n.delete(v);
    else n.add(v);
    return n;
  };
  const setSort = (k: SortKey) => {
    if (k === sortKey) setSortDir((d) => (d === 1 ? -1 : 1));
    else {
      setSortKey(k);
      setSortDir(1);
    }
  };
  const togglePick = (id: number) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else if (n.size < MAX_PICK) n.add(id);
      return n;
    });

  const SortSpan = ({ k, children, className = '' }: { k: SortKey; children: React.ReactNode; className?: string }) => (
    <button
      type="button"
      onClick={() => setSort(k)}
      className={`inline-flex items-center gap-1 ${sortKey === k ? 'text-primary' : 'hover:text-ink'} ${className}`}
      title="点击排序"
    >
      {children}
      {sortKey === k && <span className="text-[10px]">{sortDir === 1 ? '▲' : '▼'}</span>}
    </button>
  );

  const drawer = drawerId == null ? null : OFFERS.find((o) => o.id === drawerId) ?? null;
  const selectedOffers = OFFERS.filter((o) => selected.has(o.id));

  // 差异对比模式：并排矩阵
  if (showDiff && selectedOffers.length >= 2) {
    return (
      <div className="flex flex-col gap-gutter-lg">
        <section className="flex flex-wrap items-center justify-between gap-gutter-md">
          <div className="flex flex-col gap-gutter-xs">
            <button type="button" onClick={() => setShowDiff(false)} className="inline-flex items-center gap-gutter-xs self-start text-label-md text-primary hover:underline">
              <IconArrowLeft /> 返回比价总览
            </button>
            <div className="flex items-center gap-gutter-sm">
              <h1 className="font-headline text-headline-lg text-ink">报价差异对比</h1>
              <span className="inline-flex min-w-[24px] items-center justify-center rounded-full bg-primary px-gutter-sm py-0 font-mono text-label-md text-on-primary">{selectedOffers.length}</span>
            </div>
            <p className="text-body-sm text-on-surface-variant">最多支持 4 条报价并排对比，同维度最优项已自动高亮，并给出与最低有效单价的相对差幅。</p>
          </div>
          <div className="flex items-center gap-gutter-sm">
            <label className="inline-flex cursor-pointer items-center gap-gutter-xs rounded border border-line bg-surface-lowest px-gutter-md py-gutter-sm">
              <input type="checkbox" checked={diffOnly} onChange={(e) => setDiffOnly(e.target.checked)} />
              <span className="text-label-md">仅显示存在差异的行</span>
            </label>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(window.location.href);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
              className="btn btn-secondary"
            >
              <IconLink /> {copied ? '已复制' : '复制对比链接'}
            </button>
          </div>
        </section>

        <section aria-label="场景月度成本估算" className="flex flex-wrap items-center justify-between gap-gutter-md rounded border border-line bg-surface-low p-gutter-md">
          <div className="flex items-center gap-gutter-sm">
            <IconCalculate className="text-body-md text-primary" />
            <span className="text-label-lg">按调用场景估算月度成本：</span>
          </div>
          <div className="flex flex-wrap items-center gap-gutter-xs" role="group" aria-label="月度用量预设">
            {COST_PRESETS.map((p) => (
              <button key={p.key} type="button" onClick={() => setCostPreset(p.key)} className={`chip ${costPreset === p.key ? 'chip-on' : ''}`}>
                {p.label}
              </button>
            ))}
          </div>
        </section>

        <DiffMatrix offers={selectedOffers} currency={currency} fx={fx} diffOnly={diffOnly} preset={COST_PRESETS.find((p) => p.key === costPreset)!} />
      </div>
    );
  }

  const th = 'px-gutter-md py-gutter-sm text-left text-label-md font-medium text-on-surface-variant';

  return (
    <div className="flex flex-col gap-gutter-md">
      {/* 标题与视图切换 */}
      <section className="flex flex-wrap items-end justify-between gap-gutter-md">
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-headline text-headline-lg text-ink">大模型 API 比价总览</h1>
          <p className="text-body-sm text-on-surface-variant">
            数据快照 {META.snapshot_date} · {META.counts.organizations} 家供应商 / {MODELS.length} 个模型 / {rows.length} 条报价 · 单位：{currency === 'CNY' ? '元' : '美元'} / 百万 tokens（按「{DEFAULT_SCENARIO.label}」有效单价{sortKey === 'effective' ? (sortDir === 1 ? '升序' : '降序') : '可排序'}）
          </p>
        </div>
        <div className="inline-flex items-center rounded border border-line bg-surface-container p-gutter-xs" role="tablist" aria-label="视图切换">
          {(
            [
              ['table', '全量明细表', IconTable],
              ['grouped', '按模型聚合', IconRows],
            ] as const
          ).map(([v, label, Icon]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={`inline-flex items-center gap-gutter-xs rounded-sm px-gutter-md py-gutter-xs text-label-md transition-colors duration-100 ${
                view === v ? 'border border-line bg-surface-lowest text-primary' : 'text-on-surface-variant hover:text-ink'
              }`}
            >
              <Icon className="text-body-md" />
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* 筛选工具栏 */}
      <section aria-label="筛选与搜索" className="flex flex-col gap-gutter-md rounded border border-line bg-surface-lowest p-gutter-md">
        <div className="grid grid-cols-2 items-center gap-gutter-sm md:grid-cols-12">
          <div className="md:col-span-3">
            <select
              className="field w-full"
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
              {[...MODELS]
                .filter((m) => eligibleModels.has(m.id) || pinned.has(m.id))
                .sort((a, b) => a.display_name.localeCompare(b.display_name, 'zh-CN'))
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.display_name}（{m.active_offers} 条报价）
                  </option>
                ))}
            </select>
          </div>
          <div className="relative md:col-span-5">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-body-md text-on-surface-variant" />
            <input
              className="field search-input w-full"
              placeholder="搜索模型名称、别名或供应商模型 ID，如 glm-5.4、deepseek-v4、qwen3.5…"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
            {kw && modelHits.length > 0 && (
              <ul className="absolute left-0 right-0 top-full z-10 mt-1 max-h-64 overflow-auto rounded border border-line bg-surface-lowest shadow">
                {modelHits.map((m) => (
                  <li key={m.id}>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between px-gutter-md py-1.5 text-left text-body-sm hover:bg-surface-low"
                      onClick={() => {
                        setPinned((p) => new Set(p).add(m.id));
                        setKeyword('');
                      }}
                    >
                      <span>
                        {m.display_name} <span className="font-mono text-mono-sm text-on-surface-variant">{m.canonical_id}</span>
                      </span>
                      <span className="text-label-md text-on-surface-variant">{m.active_offers} 条报价</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="md:col-span-2">
            <select className="field w-full" value={deployment} onChange={(e) => setDeployment(e.target.value as '' | Offer['deployment'])} aria-label="部署方式">
              <option value="">全部部署方式</option>
              <option value="public_api">公有 API</option>
              <option value="hybrid">混合部署</option>
              <option value="private">私有化</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <select className="field w-full" value={mode} onChange={(e) => setMode(e.target.value as '' | BillingMode)} aria-label="价格列计费模式">
              <option value="">价格列：按量计费</option>
              {ALL_MODES.filter((m) => m !== 'on_demand').map((m) => (
                <option key={m} value={m}>
                  价格列：{MODE_LABELS[m]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-gutter-md border-t border-line pt-gutter-sm">
          <div className="flex flex-wrap items-center gap-gutter-xs">
            <span className="mr-gutter-xs text-label-md text-on-surface-variant">供应商类型：</span>
            {ORG_TYPE_ORDER.map((t) => (
              <button key={t} type="button" aria-pressed={orgTypes.has(t)} onClick={() => setOrgTypes((s) => toggle(s, t))} className={`chip ${orgTypes.has(t) ? 'chip-on' : ''}`}>
                {ORG_TYPE_LABELS[t]}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-gutter-md">
            <label className="inline-flex cursor-pointer items-center gap-gutter-xs text-label-md">
              <input type="checkbox" checked={direct} onChange={(e) => setDirect(e.target.checked)} /> 国内直连
            </label>
            <label className="inline-flex cursor-pointer items-center gap-gutter-xs text-label-md">
              <input type="checkbox" checked={invoice} onChange={(e) => setInvoice(e.target.checked)} /> 可开票
            </label>
            <label className="inline-flex cursor-pointer items-center gap-gutter-xs text-label-md">
              <input type="checkbox" checked={slaOnly} onChange={(e) => setSlaOnly(e.target.checked)} /> 已核实 SLA
            </label>
            <span className="num border-l border-line pl-gutter-sm text-label-md tabular-nums text-on-surface-variant">显示 {rows.length} 条报价</span>
          </div>
        </div>
        {pinned.size > 1 && (
          <div className="flex flex-wrap items-center gap-gutter-xs text-label-md">
            <span className="text-on-surface-variant">已指定模型：</span>
            {MODELS.filter((m) => pinned.has(m.id)).map((m) => (
              <span key={m.id} className="inline-flex items-center gap-gutter-xs rounded border border-line bg-surface-lowest pl-gutter-sm pr-gutter-xs py-[2px]">
                {m.display_name}
                <button type="button" className="inline-flex h-4 w-4 items-center justify-center rounded-sm text-on-surface-variant hover:text-ink" onClick={() => setPinned((p) => toggle(p, m.id))} aria-label={`移除 ${m.display_name}`}>
                  <IconClose className="text-label-md" />
                </button>
              </span>
            ))}
            <button type="button" className="text-primary hover:underline" onClick={() => setPinned(new Set())}>
              清空
            </button>
          </div>
        )}
      </section>

      {/* 对比栏 */}
      <section aria-label="已选对比报价" className="flex flex-wrap items-center justify-between gap-gutter-md rounded border border-line bg-surface-low px-gutter-md py-gutter-sm">
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <span className="text-label-md">对比栏</span>
          <span className="text-label-md text-on-surface-variant">勾选 2–4 条报价</span>
          <div className="flex flex-wrap items-center gap-gutter-xs">
            {selectedOffers.length === 0 && <span className="text-body-sm text-on-surface-variant">暂未勾选报价，点击表格左侧复选框即可加入对比</span>}
            {selectedOffers.map((o) => (
              <span key={o.id} className="inline-flex items-center gap-gutter-xs rounded border border-line bg-surface-lowest pl-gutter-sm pr-gutter-xs py-[2px]">
                <span className="text-label-md">
                  {o.provider.name} · {o.model.display_name}
                </span>
                <button type="button" onClick={() => togglePick(o.id)} aria-label={`移除 ${o.provider.name} ${o.model.display_name}`} className="inline-flex h-4 w-4 items-center justify-center rounded-sm text-on-surface-variant hover:text-ink">
                  <IconClose className="text-label-md" />
                </button>
              </span>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-gutter-sm">
          <button type="button" className="btn btn-secondary" onClick={() => setSelected(new Set())}>
            清空
          </button>
          <button type="button" className="btn btn-primary" disabled={selectedOffers.length < 2} onClick={() => setShowDiff(true)}>
            <IconCompare /> 进入差异对比 ({selectedOffers.length})
          </button>
        </div>
      </section>

      {/* 视图 1：明细表 */}
      {view === 'table' ? (
        <section className="overflow-hidden rounded border border-line bg-surface-lowest">
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[1180px] border-collapse text-left text-body-md">
              <thead className="border-b border-line bg-surface-low">
                <tr>
                  <th scope="col" className="w-16 px-gutter-md py-gutter-sm">
                    <span className="text-label-md font-medium text-on-surface-variant" title="勾选 2–4 条进入差异对比">
                      对比
                    </span>
                  </th>
                  <th scope="col" className={th}>
                    <SortSpan k="provider">供应商</SortSpan>
                  </th>
                  <th scope="col" className={th}>
                    <SortSpan k="model">模型</SortSpan>
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    <SortSpan k="effective" className={sortKey === 'effective' ? '' : 'text-primary'}>
                      有效单价
                    </SortSpan>
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    <SortSpan k="input">输入</SortSpan>
                    {mode && <span className="block text-label-sm font-normal">{MODE_LABELS[mode]}计费</span>}
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    <SortSpan k="output">输出</SortSpan>
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    <SortSpan k="cache">缓存命中</SortSpan>
                  </th>
                  <th scope="col" className={th}>
                    进阶计费 / 额度
                  </th>
                  <th scope="col" className={th}>
                    SLA · 合规
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    <SortSpan k="verified">核实与来源</SortSpan>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {sorted.map(({ offer, base, batch, effective }) => {
                  const checked = selected.has(offer.id);
                  const peak = offer.pricing_rules.find((r) => r.billing_mode === 'peak_offpeak');
                  const cacheRule = base?.cache_hit_input_micro != null ? base : offer.pricing_rules.find((r) => r.billing_mode === 'cache');
                  const sub = offer.pricing_rules.find((r) => r.billing_mode === 'subscription');
                  const quota = base?.free_quota_desc ?? sub?.free_quota_desc ?? null;
                  const isLowest = effective != null && minEffByModel.get(offer.model.id) === effective;
                  const special = peak
                    ? `峰 ${fmtMult(peak.peak_multiplier_micro)} · 谷 ${fmtMult(peak.offpeak_multiplier_micro)}`
                    : batch
                      ? `Batch ${pairText(batch, 'batch_input_micro', 'batch_output_micro') ?? ''}`.trim()
                      : quota ?? null;
                  const sla = offer.service_attributes?.sla_percent_micro;
                  return (
                    <tr
                      key={offer.id}
                      aria-selected={checked}
                      onClick={() => setDrawerId(offer.id)}
                      className={`cursor-pointer transition-colors duration-100 hover:bg-surface-low ${checked ? 'bg-surface-low' : 'bg-surface-lowest'}`}
                    >
                      <td className="px-gutter-md py-gutter-md align-middle" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={checked} onChange={() => togglePick(offer.id)} aria-label={`选择 ${offer.provider.name} ${offer.model.display_name}`} />
                      </td>
                      <td className="px-gutter-md py-gutter-md align-middle">
                        <div className="flex flex-col gap-gutter-xs">
                          <div className="flex flex-wrap items-center gap-gutter-xs">
                            <ProviderLink seedKey={offer.provider.seed_key} className="font-medium text-ink hover:text-primary">
                              {offer.provider.name}
                            </ProviderLink>
                            {offer.provider.type === 'third_party_relay' && <span className="badge badge-warning">非官方</span>}
                          </div>
                          <span className="text-label-md text-on-surface-variant">
                            {ORG_TYPE_LABELS[offer.provider.type]} · {offer.deployment === 'public_api' ? '公有 API' : offer.deployment === 'hybrid' ? '混合部署' : '私有化'}
                          </span>
                        </div>
                      </td>
                      <td className="px-gutter-md py-gutter-md align-middle">
                        <div className="flex flex-col gap-gutter-xs">
                          <div className="flex items-center gap-gutter-xs">
                            <OfferLink slug={offer.slug} className="font-medium text-ink hover:text-primary">
                              {offer.model.display_name}
                            </OfferLink>
                            {isLowest && <span className="badge badge-success">同模型最低</span>}
                          </div>
                          <span className="font-mono text-mono-sm text-on-surface-variant">{offer.provider_model_id ?? offer.model.canonical_id}</span>
                        </div>
                      </td>
                      <td className="num px-gutter-md py-gutter-md text-right align-middle">
                        {effective == null ? (
                          <NullText />
                        ) : (
                          <span className={`font-mono text-mono-md font-semibold tabular-nums ${isLowest ? 'text-secondary' : ''}`}>{money(effective * MICRO)}</span>
                        )}
                      </td>
                      <td className="num px-gutter-md py-gutter-md text-right align-middle font-mono text-mono-sm tabular-nums">
                        {money(conv(base, 'input_price_micro'))}
                      </td>
                      <td className="num px-gutter-md py-gutter-md text-right align-middle font-mono text-mono-sm tabular-nums">
                        {money(conv(base, 'output_price_micro'))}
                      </td>
                      <td className="num px-gutter-md py-gutter-md text-right align-middle font-mono text-mono-sm tabular-nums text-on-surface-variant">
                        {conv(cacheRule, 'cache_hit_input_micro') == null ? '·' : money(conv(cacheRule, 'cache_hit_input_micro'))}
                      </td>
                      <td className="px-gutter-md py-gutter-md align-middle">
                        <span className={`line-clamp-2 max-w-[220px] text-body-sm ${special ? 'text-ink' : 'text-on-surface-variant'}`} title={quota ?? undefined}>
                          {special ?? '·'}
                        </span>
                      </td>
                      <td className="px-gutter-md py-gutter-md align-middle">
                        <div className="flex flex-col gap-gutter-xs">
                          <span className={`text-label-md ${sla == null ? 'text-on-surface-variant' : 'text-secondary'}`}>{sla == null ? 'SLA ·' : `SLA ${(sla / MICRO).toFixed(2)}%`}</span>
                          <span className="text-label-md text-on-surface-variant">
                            {offer.direct_connect_cn ? '直连' : '中转'} · {offer.invoice_support ? '可开票' : '无发票'}
                          </span>
                        </div>
                      </td>
                      <td className="px-gutter-md py-gutter-md text-right align-middle" onClick={(e) => e.stopPropagation()}>
                        <div className="flex flex-col items-end gap-gutter-xs">
                          <button type="button" onClick={() => setDrawerId(offer.id)} className="text-label-md text-primary hover:underline">
                            详情
                          </button>
                          <SourceLink url={base?.source.url ?? null} publisher={base?.source.publisher} verifiedAt={base?.verified_at} verifiedBy={base?.verified_by} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {sorted.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-gutter-lg py-8 text-center text-on-surface-variant">
                      没有匹配的报价，试试放宽筛选条件
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        // 视图 2：按模型聚合
        <section className="flex flex-col gap-gutter-md" aria-label="按模型聚合对比">
          {Object.entries(
            sorted.reduce<Record<string, Row[]>>((acc, r) => {
              (acc[r.offer.model.display_name] ??= []).push(r);
              return acc;
            }, {}),
          ).map(([modelName, list]) => {
            const minEff = list.reduce<number | null>((m, r) => (r.effective != null && (m == null || r.effective < m) ? r.effective : m), null);
            return (
              <article key={modelName} className="overflow-hidden rounded border border-line bg-surface-lowest">
                <header className="flex flex-wrap items-center justify-between gap-gutter-md border-b border-line bg-surface-low px-gutter-md py-gutter-sm">
                  <div className="flex items-center gap-gutter-sm">
                    <h2 className="font-headline text-title-md">{modelName}</h2>
                    <span className="rounded bg-surface-container px-gutter-sm py-[2px] text-label-md text-on-surface-variant">{list.length} 家供应商</span>
                  </div>
                  <span className="num font-mono text-mono-md tabular-nums text-secondary">最低有效单价 {money(minEff == null ? null : minEff * MICRO)}</span>
                </header>
                <div className="divide-y divide-line">
                  {list.map(({ offer, base, effective }) => {
                    const checked = selected.has(offer.id);
                    const sla = offer.service_attributes?.sla_percent_micro;
                    return (
                      <div key={offer.id} className={`flex items-center justify-between gap-gutter-md px-gutter-md py-gutter-md transition-colors duration-100 hover:bg-surface-low ${checked ? 'bg-surface-low' : ''}`}>
                        <div className="flex items-center gap-gutter-md">
                          <input type="checkbox" checked={checked} onChange={() => togglePick(offer.id)} aria-label={`选择 ${offer.provider.name} ${offer.model.display_name}`} />
                          <div className="flex flex-col gap-gutter-xs">
                            <ProviderLink seedKey={offer.provider.seed_key} className="font-medium text-ink hover:text-primary">
                              {offer.provider.name}
                            </ProviderLink>
                            <span className="text-label-md text-on-surface-variant">
                              {ORG_TYPE_LABELS[offer.provider.type]} · {offer.deployment === 'public_api' ? '公有 API' : offer.deployment === 'hybrid' ? '混合部署' : '私有化'} · {sla == null ? 'SLA ·' : `SLA ${(sla / MICRO).toFixed(2)}%`}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-gutter-xl">
                          <div className="flex flex-col items-end gap-gutter-xs">
                            <span className={`num font-mono text-mono-md tabular-nums ${effective != null && effective === minEff ? 'text-secondary' : ''}`}>{money(effective == null ? null : effective * MICRO)}</span>
                            <span className="num font-mono text-mono-sm tabular-nums text-on-surface-variant">
                              输入 {money(conv(base, 'input_price_micro'))} / 输出 {money(conv(base, 'output_price_micro'))}
                            </span>
                          </div>
                          <button type="button" onClick={() => setDrawerId(offer.id)} className="btn btn-secondary">
                            查看详情
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
          {sorted.length === 0 && <p className="rounded border border-line bg-surface-lowest px-gutter-lg py-8 text-center text-on-surface-variant">没有匹配的报价，试试放宽筛选条件</p>}
        </section>
      )}

      <p className="text-label-md text-on-surface-variant">
        价格单位：{currency === 'CNY' ? `元 / 百万 tokens（USD 报价按 1 USD = ${usdToCny()} CNY 折算）` : `美元 / 百万 tokens（CNY 报价按 1 USD = ${fx} CNY 折算）`}。点击任意行可查看 Batch、峰谷与备注详情；「{NA}」表示该字段尚未核实，不以 0 或默认值代替。
      </p>

      {/* 详情抽屉 */}
      {drawer && <DetailDrawer offer={drawer} onClose={() => setDrawerId(null)} money={money} conv={conv} />}
    </div>
  );
}

/** 右侧报价详情抽屉（渐进披露次要字段） */
function DetailDrawer({ offer, onClose, money, conv }: { offer: Offer; onClose: () => void; money: (m: number | null, d?: number) => React.ReactNode; conv: (r: PricingRule | null | undefined, f: MicroField) => number | null }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const base = offer.pricing_rules.find((r) => r.billing_mode === 'on_demand') ?? offer.pricing_rules[0] ?? null;
  const batch = offer.pricing_rules.find((r) => r.billing_mode === 'batch') ?? null;
  const peak = offer.pricing_rules.find((r) => r.billing_mode === 'peak_offpeak') ?? null;
  const cache = base?.cache_hit_input_micro != null ? base : offer.pricing_rules.find((r) => r.billing_mode === 'cache') ?? null;
  const sub = offer.pricing_rules.find((r) => r.billing_mode === 'subscription') ?? null;
  const eff = effectiveUnitPrice(offer, DEFAULT_SCENARIO);
  const sa = offer.service_attributes;
  const row = (k: string, v: React.ReactNode) => (
    <div key={k} className="flex items-center justify-between gap-gutter-md py-gutter-sm">
      <dt className="text-label-md text-on-surface-variant">{k}</dt>
      <dd className="text-right text-body-sm">{v}</dd>
    </div>
  );
  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside aria-label="报价详情" className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col justify-between overflow-y-auto border-l border-line bg-surface-lowest p-gutter-lg">
        <div className="flex flex-col gap-gutter-md">
          <div className="flex items-start justify-between gap-gutter-md border-b border-line pb-gutter-md">
            <div className="flex flex-col gap-gutter-xs">
              <span className="text-label-md text-primary">
                {offer.provider.name} · {ORG_TYPE_LABELS[offer.provider.type]} · {offer.deployment === 'public_api' ? '公有 API' : offer.deployment === 'hybrid' ? '混合部署' : '私有化'}
              </span>
              <h2 className="font-headline text-headline-md">{offer.model.display_name}</h2>
              <span className="font-mono text-mono-sm text-on-surface-variant">{offer.provider_model_id ?? offer.model.canonical_id}</span>
            </div>
            <button type="button" onClick={onClose} aria-label="关闭详情" className="inline-flex h-8 w-8 items-center justify-center rounded text-on-surface-variant hover:bg-surface-container hover:text-ink">
              <IconClose className="text-body-md" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-gutter-sm rounded border border-line bg-surface-low p-gutter-md">
            {[
              ['有效单价', <span className="font-mono text-headline-md text-primary tabular-nums">{money(eff == null ? null : eff * MICRO)}</span>],
              ['缓存命中', <span className="font-mono text-headline-md tabular-nums">{money(conv(cache, 'cache_hit_input_micro'))}</span>],
              ['输入单价', <span className="font-mono text-mono-md tabular-nums">{money(conv(base, 'input_price_micro'))}</span>],
              ['输出单价', <span className="font-mono text-mono-md tabular-nums">{money(conv(base, 'output_price_micro'))}</span>],
            ].map(([k, v]) => (
              <div key={String(k)} className="flex flex-col gap-gutter-xs">
                <span className="text-label-md text-on-surface-variant">{k}</span>
                {v}
              </div>
            ))}
          </div>
          <dl className="divide-y divide-line border-y border-line">
            {row('Batch 批处理', batch ? `${money(conv(batch, 'batch_input_micro'))} / ${money(conv(batch, 'batch_output_micro'))}` : <NullText>未提供</NullText>)}
            {row('峰谷 / 闲时优惠', peak ? `峰 ${fmtMult(peak.peak_multiplier_micro)} · 谷 ${fmtMult(peak.offpeak_multiplier_micro)}` : <NullText>无</NullText>)}
            {row('免费额度 / 备注', base?.free_quota_desc ?? sub?.free_quota_desc ?? <NullText>—</NullText>)}
            {row('SLA 保障', sa?.sla_percent_micro == null ? <NullText>未核实</NullText> : <span className="font-mono text-mono-sm">{(sa.sla_percent_micro / MICRO).toFixed(2)}%</span>)}
            {row('限流 TPM / RPM', sa?.rate_limit_tpm == null && sa?.rate_limit_rpm == null ? <NullText>未核实</NullText> : `${sa?.rate_limit_tpm ? fmtInt(sa.rate_limit_tpm) : NA} / ${sa?.rate_limit_rpm ? fmtInt(sa.rate_limit_rpm) : NA}`)}
            {row('上下文窗口', offer.model.context_window ? fmtInt(offer.model.context_window) : <NullText />)}
            {row('国内直连 / 可开票', `${offer.direct_connect_cn ? '支持直连' : '不支持'} · ${offer.invoice_support ? '可开票' : '不可开票'}`)}
            {row('数据留存', offer.data_retention ?? <NullText />)}
            {row('最后核实日期', <span className="font-mono text-mono-sm text-on-surface-variant">{base ? fmtDate(base.verified_at) : NA}</span>)}
          </dl>
        </div>
        <div className="flex items-center justify-between gap-gutter-sm border-t border-line pt-gutter-md">
          {base?.source.url ? (
            <a href={base.source.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-gutter-xs text-label-lg text-primary hover:underline">
              查看官方定价页 <IconNorthEast className="text-body-sm" />
            </a>
          ) : (
            <span className="text-label-lg text-on-surface-variant">无来源链接</span>
          )}
          <div className="flex items-center gap-gutter-sm">
            <OfferLink slug={offer.slug} className="text-label-md">
              报价详情页
            </OfferLink>
            <button type="button" onClick={onClose} className="btn btn-secondary">
              关闭
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}

/** 并排对比矩阵：核心单价 / 高阶计费 / 企业采购与合规，自动高亮同维度最优项 */
function DiffMatrix({ offers, currency, fx, diffOnly, preset }: { offers: Offer[]; currency: 'CNY' | 'USD'; fx: number; diffOnly: boolean; preset: (typeof COST_PRESETS)[number] }) {
  const sym = currency === 'CNY' ? '¥' : '$';
  const money = (micro: number | null, digits = 2) => (micro == null ? NA : `${sym}${fmtPrice(micro, digits)}`);
  const conv = (r: PricingRule | null | undefined, f: MicroField): number | null => {
    if (!r || r[f] == null) return null;
    const v = r[f]!;
    const cny = r.currency === 'USD' ? v * (r.fx_rate_micro / MICRO) : v;
    return currency === 'CNY' ? cny : cny / fx;
  };
  const rule = (o: Offer, m: BillingMode) => o.pricing_rules.find((r) => r.billing_mode === m) ?? null;
  const onDemand = (o: Offer) => rule(o, 'on_demand') ?? rule(o, 'peak_offpeak') ?? o.pricing_rules[0] ?? null;
  const eff = offers.map((o) => effectiveUnitPrice(o, DEFAULT_SCENARIO));
  const effMin = Math.min(...eff.filter((v): v is number => v != null));
  const costs = scoreOffers(offers, DEFAULT_SCENARIO, preset.inM, preset.outM, 0.6, { cacheRatio: 0.2, batchRatio: preset.batch, peakShare: preset.peak });
  const costOf = (o: Offer) => costs.find((c) => c.offer.id === o.id)?.cost ?? null;

  type Cell = { v: React.ReactNode; n?: number | null };
  type R = { label: string; cells: Cell[]; best?: 'min' | 'max'; strong?: boolean };
  const price = (r: PricingRule | null | undefined, f: MicroField): Cell => ({ v: money(conv(r, f)), n: conv(r, f) });
  const same = (cells: Cell[]) => cells.every((c) => String(c.v) === String(cells[0].v));

  const core: R[] = [
    {
      label: '有效单价（生产后端权重）',
      strong: true,
      best: 'min',
      cells: offers.map((o, i) => ({
        v: eff[i] == null ? NA : eff[i] === effMin ? money(eff[i]! * MICRO) : `${money(eff[i]! * MICRO)} +${(((eff[i]! - effMin) / effMin) * 100).toFixed(1)}%`,
        n: eff[i],
      })),
    },
    { label: '预估月度账单', best: 'min', cells: offers.map((o) => ({ v: costOf(o)?.monthlyCost == null ? NA : `${money(costOf(o)!.monthlyCost)} / 月`, n: costOf(o)?.monthlyCost ?? null })) },
    { label: '输入单价', best: 'min', cells: offers.map((o) => price(onDemand(o), 'input_price_micro')) },
    { label: '输出单价', best: 'min', cells: offers.map((o) => price(onDemand(o), 'output_price_micro')) },
    { label: '缓存命中单价', best: 'min', cells: offers.map((o) => price(onDemand(o)?.cache_hit_input_micro != null ? onDemand(o) : rule(o, 'cache'), 'cache_hit_input_micro')) },
  ];
  const advanced: R[] = [
    { label: '峰谷 / 闲时折扣', cells: offers.map((o) => { const p = rule(o, 'peak_offpeak'); return { v: p ? `峰 ${fmtMult(p.peak_multiplier_micro)} · 谷 ${fmtMult(p.offpeak_multiplier_micro)}` : '· 无分时折扣' }; }) },
    { label: 'Batch 批处理', cells: offers.map((o) => { const b = rule(o, 'batch'); return { v: b ? `${money(conv(b, 'batch_input_micro'))} / ${money(conv(b, 'batch_output_micro'))}` : '· 未提供' }; }) },
    { label: '免费额度 / 套餐说明', cells: offers.map((o) => ({ v: onDemand(o)?.free_quota_desc ?? rule(o, 'subscription')?.free_quota_desc ?? '—' })) },
    ...(['tiered', 'cache', 'subscription'] as BillingMode[]).flatMap((m) =>
      offers.some((o) => rule(o, m))
        ? [{ label: `${MODE_LABELS[m]} · 输入 / 输出`, cells: offers.map((o) => { const r = rule(o, m); return { v: r ? `${money(conv(r, 'input_price_micro'))} / ${money(conv(r, 'output_price_micro'))}` : '· 未提供' }; }) }]
        : [],
    ),
  ];
  const compliance: R[] = [
    { label: 'SLA 服务承诺', cells: offers.map((o) => ({ v: o.service_attributes?.sla_percent_micro == null ? '未核实' : `${(o.service_attributes!.sla_percent_micro! / MICRO).toFixed(2)}%（已核实）` })) },
    { label: '国内直连 / 可开票', cells: offers.map((o) => ({ v: `${o.direct_connect_cn ? '支持直连' : '不支持'} · ${o.invoice_support ? '可开票' : '不可开票'}` })) },
    { label: '限流 TPM / 上下文', cells: offers.map((o) => ({ v: `${o.service_attributes?.rate_limit_tpm ? fmtInt(o.service_attributes.rate_limit_tpm) : NA} / ${o.model.context_window ? fmtInt(o.model.context_window) : NA}` })) },
    { label: '数据留存', cells: offers.map((o) => ({ v: o.data_retention ?? NA })) },
  ];
  const sections: { title: string; rows: R[] }[] = [
    { title: '核心单价（元 / 百万 tokens）', rows: core },
    { title: '高阶计费与折扣', rows: advanced },
    { title: '企业采购与合规', rows: compliance },
  ];
  const minIn = Math.min(...offers.map((o) => conv(onDemand(o), 'input_price_micro') ?? Infinity));
  const minSla = Math.max(...offers.map((o) => o.service_attributes?.sla_percent_micro ?? -Infinity));
  const badge = (o: Offer, i: number) => {
    const r = onDemand(o);
    if (eff[i] != null && eff[i] === effMin) return <span className="badge badge-success">有效单价最低</span>;
    if (conv(r, 'input_price_micro') != null && conv(r, 'input_price_micro') === minIn) return <span className="badge badge-neutral">输入单价最低</span>;
    if (o.service_attributes?.sla_percent_micro != null && o.service_attributes.sla_percent_micro === minSla && minSla > 0) return <span className="badge badge-success">SLA 已核实</span>;
    return null;
  };

  const Section = ({ title, rows }: { title: string; rows: R[] }) => (
    <>
      <tr className="bg-surface-container">
        <td colSpan={offers.length + 1} className="px-gutter-md py-gutter-xs text-label-md">
          {title}
        </td>
      </tr>
      {rows.map((r) => {
        if (diffOnly && same(r.cells)) return null;
        const nums = r.cells.map((c) => c.n ?? null);
        const known = nums.filter((x): x is number => x != null);
        const target = known.length && r.best ? (r.best === 'min' ? Math.min(...known) : Math.max(...known)) : null;
        return (
          <tr key={r.label} className={`${diffOnly ? '' : ''}`}>
            <th scope="row" className="px-gutter-md py-gutter-md text-left text-label-md font-medium text-on-surface-variant">
              {r.label}
            </th>
            {r.cells.map((c, i) => {
              const isBest = target != null && nums[i] === target;
              const isFirstRow = r.label.startsWith('有效单价');
              return (
                <td key={i} className={`border-l border-line px-gutter-md py-gutter-md ${r.strong ? 'font-mono text-headline-md' : 'font-mono text-mono-md'} tabular-nums ${isBest ? 'text-secondary' : 'text-ink'}`}>
                  {isFirstRow && isBest ? (
                    <span className="flex items-baseline gap-gutter-sm">
                      {c.v}
                      <span className="font-sans text-label-md text-secondary">基准最低</span>
                    </span>
                  ) : (
                    <>
                      {c.v} {isBest && <span className="ml-1 font-sans text-label-md text-secondary">最优</span>}
                    </>
                  )}
                </td>
              );
            })}
          </tr>
        );
      })}
    </>
  );

  return (
    <section aria-label="并排对比矩阵" className="overflow-hidden rounded border border-line bg-surface-lowest">
      <div className="w-full overflow-x-auto">
        <table className="w-full table-fixed border-collapse text-left">
          <colgroup>
            <col className="w-56" />
            {offers.map((o) => (
              <col key={o.id} className="w-72" />
            ))}
          </colgroup>
          <thead className="border-b border-line bg-surface-low">
            <tr>
              <th scope="col" className="p-gutter-md align-bottom text-label-md font-medium text-on-surface-variant">
                对比维度
              </th>
              {offers.map((o, i) => (
                <th scope="col" key={o.id} className="border-l border-line p-gutter-md align-top">
                  <div className="flex flex-col gap-gutter-xs">
                    <div className="flex items-center justify-between gap-gutter-xs">
                      <span className="text-label-md text-on-surface-variant">
                        {ORG_TYPE_LABELS[o.provider.type]} · {o.deployment === 'public_api' ? '公有 API' : o.deployment === 'hybrid' ? '混合部署' : '私有化'}
                      </span>
                      {badge(o, i)}
                    </div>
                    <span className="font-headline text-title-md">
                      <ProviderLink seedKey={o.provider.seed_key} className="text-ink hover:text-primary">
                        {o.provider.name}
                      </ProviderLink>
                    </span>
                    <span className="text-body-sm">
                      {o.model.display_name} <span className="font-mono text-mono-sm text-on-surface-variant">({o.provider_model_id ?? o.model.canonical_id})</span>
                    </span>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {sections.map((s) => (
              <Section key={s.title} {...s} />
            ))}
            <tr>
              <th scope="row" className="px-gutter-md py-gutter-md text-left text-label-md font-medium text-on-surface-variant">
                核实日期与来源
              </th>
              {offers.map((o) => {
                const r = onDemand(o);
                return (
                  <td key={o.id} className="border-l border-line px-gutter-md py-gutter-md">
                    <SourceLink url={r?.source.url ?? null} publisher={r?.source.publisher} verifiedAt={r?.verified_at} verifiedBy={r?.verified_by} />
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
