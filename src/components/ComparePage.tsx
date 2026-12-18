'use client';

import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { BillingMode, MicroField, Offer, OrgType, PricingRule } from '@/lib/data';
import { LISTED_MODELS, META, MODELS, OFFERS, TOKEN_PLANS, usdToCny } from '@/lib/data';
import { fmtDate, fmtInt, fmtMult, fmtPrice, MICRO, MODE_LABELS, NA, ORG_TYPE_LABELS, ORG_TYPE_ORDER, peakOffpeakText } from '@/lib/format';
import { convertMicro as convertMoneyMicro, fmtYuan, currencySymbol } from '@/lib/money';
import { DEFAULT_SCENARIO, DEFAULT_W_COST, scoreOffers, type CostResult } from '@/lib/pricing';
import { NullText, OfferLink, OrgTypeTag, ProviderLink, SourceLink } from './ui';
import { useCurrency } from './currency';
// 与计算器共用的输入校验、地址栏读写、估算完整性标记等工具暂放在 CalculatorPage.tsx 末尾（本轮只允许改这两个组件文件）
import { IncompleteFlag, UsageField, copyShareUrl, orgTypesParam, readListParam, readNumberParam, summarizeCost, syncUrlParams, tierRangeLabel, type CostSummary } from './CalculatorPage';
import { IconArrowLeft, IconCalculate, IconClose, IconCompare, IconLink, IconNorthEast, IconRows, IconSearch, IconTable } from './icons';

type SortKey = 'input' | 'output' | 'cache' | 'batch' | 'provider' | 'model' | 'verified';
type View = 'table' | 'grouped';

interface Row {
  offer: Offer;
  base: PricingRule | null; // 当前「价格列」计费模式对应的规则
  batch: PricingRule | null;
}

const ALL_MODES: BillingMode[] = ['on_demand', 'tiered', 'peak_offpeak', 'batch', 'cache'];
const SORT_KEYS: SortKey[] = ['input', 'output', 'cache', 'batch', 'provider', 'model', 'verified'];
const MAX_PICK = 4;

/**
 * 差异对比页的月度成本预设。标签写输入 + 输出的合计用量，与实际参与计算的用量一致
 * （F17：此前写 10M / 100M / 500M，实际输入 + 输出是 13M / 130M / 650M）
 */
const COST_PRESETS = [
  { key: 'dev', label: '轻量开发 · 13M tokens/月', inM: 10, outM: 3, batch: 0, peak: 0.7 },
  { key: 'prod', label: '生产后端 · 130M tokens/月', inM: 100, outM: 30, batch: 0, peak: 0.7 },
  { key: 'batch', label: '高并发批处理 · 650M tokens/月', inM: 500, outM: 150, batch: 0.8, peak: 0 },
];
const DEFAULT_COST_PRESET = COST_PRESETS[1].key;
/** 差异对比的账单估算固定假设 20% 缓存命中（与默认场景一致）；页面上的「估算假设」说明必须与此同步 */
const DIFF_CACHE_RATIO = 0.2;

/** 规则字段换算为当前展示币种的数值（微单位）；Batch 行允许只填 input/output_price_micro，缺 batch_*_micro 时回退 */
function convertMicro(r: PricingRule | null | undefined, f: MicroField, currency: 'CNY' | 'USD', fx: number): number | null {
  if (!r) return null;
  const fallback = f === 'batch_input_micro' ? 'input_price_micro' : f === 'batch_output_micro' ? 'output_price_micro' : null;
  const raw = r[f] ?? (fallback ? r[fallback] : null);
  return convertMoneyMicro(raw, r, currency, fx);
}

/** 金额（单位：元，不是微单位）按当前展示币种格式化 */
function formatYuan(v: number, currency: 'CNY' | 'USD', fx: number): string {
  return fmtYuan(v, currency, fx);
}

/** 阶梯报价的最低一档（按档位下界排序）。它是「满足长度条件时的最低价」，展示时需要与按量价区分 */
function firstTierRule(offer: Offer): PricingRule | null {
  return offer.pricing_rules.filter((r) => r.billing_mode === 'tiered').sort((a, b) => (a.tier_min_tokens ?? 0) - (b.tier_min_tokens ?? 0))[0] ?? null;
}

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
  const [sortKey, setSortKey] = useState<SortKey>('input');
  const [sortDir, setSortDir] = useState<1 | -1>(1);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [view, setView] = useState<View>('table');
  const [showDiff, setShowDiff] = useState(false);
  const [diffOnly, setDiffOnly] = useState(false);
  const [costPreset, setCostPreset] = useState(DEFAULT_COST_PRESET);
  // 单次请求输入长度（tokens）：账单估算中阶梯报价的选档依据，默认与默认场景一致
  const [requestInputTokens, setRequestInputTokens] = useState(DEFAULT_SCENARIO.requestInputTokens);
  const [drawerId, setDrawerId] = useState<number | null>(null);

  // 打开抽屉的触发元素（整行或「详情」按钮）：关闭后把焦点还给它，键盘用户不会丢失位置
  const drawerTriggerRef = useRef<HTMLElement | null>(null);
  const openDrawer = (id: number, e?: { currentTarget: HTMLElement | null }) => {
    drawerTriggerRef.current = e?.currentTarget ?? null;
    setDrawerId(id);
  };
  const [copied, setCopied] = useState(false);

  const deferredKeyword = useDeferredValue(keyword);
  const kw = deferredKeyword.trim().toLowerCase();

  // 打开分享链接时恢复：?model=（指定模型）、?compare=（差异对比模式），以及账单预设、仅看差异、筛选与排序。
  // 非法或缺失的参数直接跳过、保持默认值，不会抛错。
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const m = q.get('model');
    if (m) {
      // 只接受有报价的模型：没有任何报价的模型在词元市场里没有可展示的行
      const hit = LISTED_MODELS.find((x) => x.display_name === m || x.canonical_id === m);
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
    const preset = COST_PRESETS.find((p) => p.key === q.get('preset'));
    if (preset) setCostPreset(preset.key);
    if (q.get('diff') === '1') setDiffOnly(true);
    const reqin = readNumberParam(q, 'reqin');
    if (reqin != null) setRequestInputTokens(reqin);
    const org = readListParam(q, 'org', ORG_TYPE_ORDER);
    if (org.length) setOrgTypes(new Set(org));
    if (q.get('direct') === '1') setDirect(true);
    if (q.get('invoice') === '1') setInvoice(true);
    if (q.get('sla') === '1') setSlaOnly(true);
    const deploy = q.get('deploy');
    if (deploy === 'public_api' || deploy === 'hybrid' || deploy === 'private') setDeployment(deploy);
    const mode = q.get('mode');
    if (mode && ALL_MODES.includes(mode as BillingMode)) setMode(mode as BillingMode);
    const sort = q.get('sort') as SortKey | null;
    if (sort && SORT_KEYS.includes(sort)) {
      setSortKey(sort);
      if (q.get('order') === 'desc') setSortDir(-1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * 分享契约（只写非默认值）：compare=报价 slug 逗号分隔、model=模型名、preset=账单预设、diff=1 仅看差异、
   * reqin=单次请求输入 tokens、org=供应商类型逗号分隔、direct / invoice / sla=1、deploy、mode、sort、order=desc
   */
  const sharePatch = useMemo<Record<string, string | null>>(
    () => ({
      model: pinned.size === 1 ? (MODELS.find((x) => x.id === [...pinned][0])?.display_name ?? null) : null,
      compare: showDiff && selected.size >= 2 ? OFFERS.filter((o) => selected.has(o.id)).map((o) => o.slug).join(',') : null,
      preset: costPreset === DEFAULT_COST_PRESET ? null : costPreset,
      diff: showDiff && diffOnly ? '1' : null,
      reqin: requestInputTokens === DEFAULT_SCENARIO.requestInputTokens ? null : String(requestInputTokens),
      org: orgTypesParam(orgTypes),
      direct: direct ? '1' : null,
      invoice: invoice ? '1' : null,
      sla: slaOnly ? '1' : null,
      deploy: deployment || null,
      mode: mode || null,
      sort: sortKey === 'input' ? null : sortKey,
      order: sortDir === -1 ? 'desc' : null,
    }),
    [pinned, showDiff, selected, costPreset, diffOnly, requestInputTokens, orgTypes, direct, invoice, slaOnly, deployment, mode, sortKey, sortDir],
  );

  // 以上条件同步到地址栏，便于分享和复现。首次渲染后状态仍是默认值（?compare= 等参数的恢复在上面的 effect 里完成），
  // 跳过这一次，避免把默认值写回地址栏、冲掉刚恢复出来的分享链接
  const synced = useRef(false);
  useEffect(() => {
    if (!synced.current) {
      synced.current = true;
      return;
    }
    syncUrlParams(sharePatch);
  }, [sharePatch]);

  const share = async () => {
    // 先按当前状态生成链接再复制，不依赖地址栏同步 effect 的执行时机
    await copyShareUrl(sharePatch);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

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
      // 价格列的依据：按量 > 峰谷 > 阶梯（取最低一档，属于「条件最低价」，展示时与按量价区分）
      const base = mode
        ? (mode === 'tiered' ? firstTierRule(offer) : (offer.pricing_rules.find((r) => r.billing_mode === mode) ?? null))
        : (offer.pricing_rules.find((r) => r.billing_mode === 'on_demand') ?? offer.pricing_rules.find((r) => r.billing_mode === 'peak_offpeak') ?? firstTierRule(offer) ?? offer.pricing_rules[0] ?? null);
      const batch = offer.pricing_rules.find((r) => r.billing_mode === 'batch') ?? null;
      return { offer, base, batch };
    });
  }, [kw, pinned, orgTypes, direct, invoice, slaOnly, deployment, mode]);

  /** 价格列能否参与「同模型最低」比较：阶梯首档是满足长度条件时的最低价，只有整列都在看阶梯价时才相互比较 */
  const comparablePrice = (r: Row) => mode === 'tiered' || r.base?.billing_mode !== 'tiered';

  /** 规则字段换算为当前币种的数值（微单位）；Batch 行允许只填 input/output_price_micro，缺 batch_*_micro 时回退 */
  const conv = (r: PricingRule | null | undefined, f: MicroField) => convertMicro(r, f, currency, fx);
  const sym = currencySymbol(currency);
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

  // 同模型最低输入单价（用于「同模型最低」徽章与绿色高亮）
  const minInputByModel = useMemo(() => {
    const m = new Map<number, number>();
    for (const r of rows) {
      const v = conv(r.base, 'input_price_micro');
      if (v == null || !comparablePrice(r)) continue;
      const cur = m.get(r.offer.model.id);
      if (cur == null || v < cur) m.set(r.offer.model.id, v);
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, currency, fx, mode]);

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
  // 少于 2 条时退出差异对比。放在这里而不是 useEffect 里：effect 会在首次渲染时用空的 selected
  // 再执行一次，把 ?compare= 链接恢复出来的 showDiff=true 覆盖掉
  const togglePick = (id: number) => {
    const n = new Set(selected);
    if (n.has(id)) n.delete(id);
    else if (n.size < MAX_PICK) n.add(id);
    setSelected(n);
    if (n.size < 2) setShowDiff(false);
  };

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
  /** 当前生效的账单预设（costPreset 只会是 COST_PRESETS 里的 key） */
  const activePreset = COST_PRESETS.find((p) => p.key === costPreset) ?? COST_PRESETS[1];

  // 差异对比模式：并排矩阵
  if (showDiff && selectedOffers.length >= 2) {
    return (
      <div className="flex flex-col gap-gutter-lg">
        <section className="flex flex-wrap items-center justify-between gap-gutter-md">
          <div className="flex flex-col gap-gutter-xs">
            <button type="button" onClick={() => setShowDiff(false)} className="inline-flex items-center gap-gutter-xs self-start text-label-md text-primary hover:underline">
              <IconArrowLeft /> 返回词元市场
            </button>
            <div className="flex items-center gap-gutter-sm">
              <h1 className="font-headline text-headline-lg text-ink">报价差异对比</h1>
              <span className="inline-flex min-w-[24px] items-center justify-center rounded-full bg-primary px-gutter-sm py-0 font-mono text-label-md text-on-primary">{selectedOffers.length}</span>
            </div>
            <p className="text-body-sm text-on-surface-variant">最多支持 4 条报价并排对比，同维度最优项已自动高亮，并给出与最低价的相对差幅；价格不完整或无法估算的账单会单独标注，不参与「最优」高亮。</p>
          </div>
          <div className="flex items-center gap-gutter-sm">
            <label className="inline-flex cursor-pointer items-center gap-gutter-xs rounded border border-line bg-surface-lowest px-gutter-md py-gutter-sm">
              <input type="checkbox" checked={diffOnly} onChange={(e) => setDiffOnly(e.target.checked)} />
              <span className="text-label-md">仅显示存在差异的行</span>
            </label>
            <button type="button" onClick={share} className="btn btn-secondary">
              <IconLink /> {copied ? '已复制' : '复制对比链接'}
            </button>
          </div>
        </section>

        <section aria-label="场景月度成本估算" className="flex flex-col gap-gutter-sm rounded border border-line bg-surface-low p-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-gutter-md">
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
          </div>
          <div className="flex flex-wrap items-center gap-gutter-md">
            <UsageField compact id="diff-reqin" label="单次请求输入长度（tokens）" value={requestInputTokens} onChange={setRequestInputTokens} step={1000} />
            <span className="text-label-md text-on-surface-variant">
              估算假设：月输入 {activePreset.inM}M + 月输出 {activePreset.outM}M tokens，缓存命中率 {Math.round(DIFF_CACHE_RATIO * 100)}%，Batch 占比 {Math.round(activePreset.batch * 100)}%，高峰时段占比 {Math.round(activePreset.peak * 100)}%。
              单次请求输入长度只用于给阶梯报价选档，属于估算假设而非厂商数据。
            </span>
          </div>
        </section>

        <DiffMatrix offers={selectedOffers} currency={currency} fx={fx} diffOnly={diffOnly} preset={activePreset} requestInputTokens={requestInputTokens} />
      </div>
    );
  }

  const th = 'px-gutter-md py-gutter-sm text-left text-label-md font-medium text-on-surface-variant';

  return (
    <div className="flex flex-col gap-gutter-md">
      {/* 标题与视图切换 */}
      <section className="flex flex-wrap items-end justify-between gap-gutter-md">
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-headline text-headline-lg text-ink">词元市场</h1>
          <p className="text-body-sm text-on-surface-variant">
            数据快照 {META.snapshot_date} · {META.counts.selling_organizations} 家供应商 / {LISTED_MODELS.length} 个模型 / {rows.length} 条报价 · 单位：{currency === 'CNY' ? '元' : '美元'} / 百万 tokens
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
              {[...LISTED_MODELS]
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
          <button type="button" className="btn btn-secondary" onClick={() => { setSelected(new Set()); setShowDiff(false); }}>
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
                {sorted.map(({ offer, base, batch }) => {
                  const checked = selected.has(offer.id);
                  const peak = offer.pricing_rules.find((r) => r.billing_mode === 'peak_offpeak');
                  const cacheRule = base?.cache_hit_input_micro != null ? base : offer.pricing_rules.find((r) => r.billing_mode === 'cache');
                  const offerPlans = TOKEN_PLANS.filter((p) => p.offer_id === offer.id);
                  const quota = base?.free_quota_desc ?? (offerPlans.length ? `Token Plan：${offerPlans.map((p) => p.name).join('、')}` : null);
                  const inputMicro = conv(base, 'input_price_micro');
                  // 价格列取的是阶梯首档时，它是「满足长度条件时的最低价」，不参与「同模型最低」比较，改为单独标注
                  const tierBase = base?.billing_mode === 'tiered';
                  const isLowest = inputMicro != null && (mode === 'tiered' || !tierBase) && minInputByModel.get(offer.model.id) === inputMicro;
                  const tiers = offer.pricing_rules.filter((r) => r.billing_mode === 'tiered').sort((a, b) => (a.tier_min_tokens ?? 0) - (b.tier_min_tokens ?? 0));
                  const special = peak
                    ? peakOffpeakText(peak)
                    : batch
                      ? `Batch ${pairText(batch, 'batch_input_micro', 'batch_output_micro') ?? ''}`.trim()
                      : tiers.length
                        ? `阶梯 ${tiers.length} 档，首档（${tierRangeLabel(tiers[0])}）${pairText(tiers[0], 'input_price_micro', 'output_price_micro') ?? ''}`
                        : quota ?? null;
                  const sla = offer.service_attributes?.sla_percent_micro;
                  return (
                    <tr
                      key={offer.id}
                      aria-selected={checked}
                      // 行本身不进 Tab 顺序：键盘入口是行尾的「详情」按钮（给 tr 加 role=button 会破坏表格语义）。
                      // tabIndex=-1 只用于关闭抽屉后把焦点还给被点击的行，此时按 Enter / 空格可重新打开
                      tabIndex={-1}
                      onClick={(e) => openDrawer(offer.id, e)}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
                        e.preventDefault();
                        openDrawer(offer.id, e);
                      }}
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
                        <div className="flex flex-col items-end gap-gutter-xs">
                          <span className="font-mono text-mono-md font-semibold tabular-nums">{inputMicro == null ? <NullText /> : <span className={isLowest ? 'text-secondary' : ''}>{money(inputMicro)}</span>}</span>
                          {tierBase && (
                            <span className="badge badge-neutral" title="阶梯报价：该价格只在单次请求输入长度落在首档区间内时适用，实际按长度选档计费">
                              阶梯首档
                            </span>
                          )}
                        </div>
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
                            {offer.direct_connect_cn == null ? '未核实' : offer.direct_connect_cn ? '直连' : '中转'} · {offer.invoice_support == null ? '未核实' : offer.invoice_support ? '可开票' : '无发票'}
                          </span>
                        </div>
                      </td>
                      <td className="px-gutter-md py-gutter-md text-right align-middle" onClick={(e) => e.stopPropagation()}>
                        <div className="flex flex-col items-end gap-gutter-xs">
                          <button type="button" onClick={(e) => openDrawer(offer.id, e)} className="text-label-md text-primary hover:underline">
                            详情
                          </button>
                          <SourceLink url={base?.source.url ?? null} publisher={base?.source.publisher} verifiedAt={base?.verified_at} verifiedBy={base?.verified_by} stacked />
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
              // 按模型主键聚合：同名不同模型不应被合并（REVIEW 4.8）
              (acc[String(r.offer.model.id)] ??= []).push(r);
              return acc;
            }, {}),
          ).map(([modelId, list]) => {
            const modelName = list[0]?.offer.model.display_name ?? modelId;
            // 「最低输入单价」只在可比的价格之间比较；阶梯首档是条件最低价，整组都是阶梯价时才相互比较
            const minInput = list.reduce<number | null>((m, r) => {
              const v = comparablePrice(r) ? conv(r.base, 'input_price_micro') : null;
              return v != null && (m == null || v < m) ? v : m;
            }, null);
            return (
              <article key={modelName} className="overflow-hidden rounded border border-line bg-surface-lowest">
                <header className="flex flex-wrap items-center justify-between gap-gutter-md border-b border-line bg-surface-low px-gutter-md py-gutter-sm">
                  <div className="flex items-center gap-gutter-sm">
                    <h2 className="font-headline text-title-md">{modelName}</h2>
                    <span className="rounded bg-surface-container px-gutter-sm py-[2px] text-label-md text-on-surface-variant">{list.length} 家供应商</span>
                  </div>
                  <span className="num font-mono text-mono-md tabular-nums text-secondary">最低输入单价 {money(minInput)}</span>
                </header>
                <div className="divide-y divide-line">
                  {list.map(({ offer, base }) => {
                    const checked = selected.has(offer.id);
                    const sla = offer.service_attributes?.sla_percent_micro;
                    const inputMicro = conv(base, 'input_price_micro');
                    const tierBase = base?.billing_mode === 'tiered';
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
                            <span className={`num font-mono text-mono-md font-semibold tabular-nums ${inputMicro != null && inputMicro === minInput ? 'text-secondary' : ''}`}>
                              {money(inputMicro)}
                              {tierBase && (
                                <span className="badge badge-neutral ml-1 font-sans font-normal" title="阶梯报价：该价格只在单次请求输入长度落在首档区间内时适用">
                                  阶梯首档
                                </span>
                              )}
                            </span>
                            <span className="num font-mono text-mono-sm tabular-nums text-on-surface-variant">
                              输出 {money(conv(base, 'output_price_micro'))}
                            </span>
                          </div>
                          <button type="button" onClick={(e) => openDrawer(offer.id, e)} className="btn btn-secondary">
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
        价格单位：{currency === 'CNY' ? `元 / 百万 tokens（USD 报价按 1 USD = ${usdToCny()} CNY 折算）` : `美元 / 百万 tokens（CNY 报价按 1 USD = ${fx} CNY 折算）`}。点击任意行（键盘用户可使用行尾的「详情」按钮）可查看 Batch、峰谷与备注详情；「{NA}」表示该字段尚未核实，不以 0 或默认值代替。
      </p>

      {/* 详情抽屉 */}
      {drawer && <DetailDrawer offer={drawer} returnFocusTo={drawerTriggerRef.current} onClose={() => setDrawerId(null)} money={money} conv={conv} />}
    </div>
  );
}

/** 「估算说明」单元格的纯文本：采用的阶梯档、价格缺口与补齐用的默认假设 */
function estimateNote(c: CostResult | null): string {
  if (!c) return NA;
  const parts = [c.notes.find((n) => n.startsWith('阶梯价')), ...summarizeCost(c).reasons].filter((n): n is string => !!n);
  if (parts.length) return parts.join('；');
  return c.monthlyCost == null ? '无法估算' : '按已核实的价格估算，无额外假设';
}

/**
 * 预估月度账单单元格：金额 + 「不完整 / 价格不完整 / 无法估算」标记。
 * 并排对比时悬停提示不够醒目，所以原因直接写在金额下方；总价未知时同时列出已知的分项（F08）。
 */
function EstimateCell({ cost, currency, fx }: { cost: CostResult; currency: 'CNY' | 'USD'; fx: number }) {
  const summary = summarizeCost(cost);
  const known = [
    cost.inputCost == null ? null : `输入部分 ${formatYuan(cost.inputCost, currency, fx)}`,
    cost.outputCost == null ? null : `输出部分 ${formatYuan(cost.outputCost, currency, fx)}`,
  ].filter((s): s is string => s != null);
  const notes = [...(cost.monthlyCost == null ? known : []), ...summary.reasons];
  return (
    <span className="flex flex-col gap-gutter-xs">
      <span className="inline-flex items-center gap-gutter-xs font-mono text-mono-md tabular-nums">
        {cost.monthlyCost == null ? summary.label : `${formatYuan(cost.monthlyCost, currency, fx)} / 月`}
        <IncompleteFlag summary={summary} />
      </span>
      {summary.state && notes.length > 0 && <span className="font-sans text-label-sm text-on-surface-variant">{notes.join('；')}</span>}
    </span>
  );
}

/** 右侧报价详情抽屉（渐进披露次要字段） */
function DetailDrawer({ offer, onClose, returnFocusTo, money, conv }: { offer: Offer; onClose: () => void; returnFocusTo: HTMLElement | null; money: (m: number | null, d?: number) => React.ReactNode; conv: (r: PricingRule | null | undefined, f: MicroField) => number | null }) {
  const panelRef = useRef<HTMLElement>(null);
  // 打开时把焦点移入对话框：内容较长，先落在对话框本身，按 Tab 再进入内部控件；
  // 关闭时把焦点还给打开它的元素（「详情」按钮或被点击的行），键盘用户不会丢失位置
  const triggerRef = useRef<HTMLElement | null>(returnFocusTo);
  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
    return () => triggerRef.current?.focus?.({ preventScroll: true });
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  // 焦点限制在对话框内：Tab / Shift+Tab 在最后一个与第一个可聚焦元素之间循环，不会跑到背后的页面
  const trapFocus = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Tab') return;
    const nodes = panelRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])');
    if (!nodes?.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === panelRef.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };
  // 展示单价的依据与列表的价格列一致：按量 > 峰谷 > 阶梯首档
  const base = offer.pricing_rules.find((r) => r.billing_mode === 'on_demand') ?? offer.pricing_rules.find((r) => r.billing_mode === 'peak_offpeak') ?? firstTierRule(offer) ?? offer.pricing_rules[0] ?? null;
  const batch = offer.pricing_rules.find((r) => r.billing_mode === 'batch') ?? null;
  const peak = offer.pricing_rules.find((r) => r.billing_mode === 'peak_offpeak') ?? null;
  const tiers = offer.pricing_rules.filter((r) => r.billing_mode === 'tiered').sort((a, b) => (a.tier_min_tokens ?? 0) - (b.tier_min_tokens ?? 0));
  const cache = base?.cache_hit_input_micro != null ? base : offer.pricing_rules.find((r) => r.billing_mode === 'cache') ?? null;
  const offerPlans = TOKEN_PLANS.filter((p) => p.offer_id === offer.id);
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
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="报价详情"
        ref={panelRef}
        tabIndex={-1}
        onKeyDown={trapFocus}
        className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col justify-between overflow-y-auto border-l border-line bg-surface-lowest p-gutter-lg outline-none"
      >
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
              ['输入单价', <span className="font-mono text-headline-md text-primary tabular-nums">{money(conv(base, 'input_price_micro'))}</span>],
              ['输出单价', <span className="font-mono text-headline-md tabular-nums">{money(conv(base, 'output_price_micro'))}</span>],
              ['缓存命中', <span className="font-mono text-mono-md tabular-nums">{money(conv(cache, 'cache_hit_input_micro'))}</span>],
              ['SLA', <span className="font-mono text-mono-md tabular-nums">{sa?.sla_percent_micro == null ? NA : `${(sa.sla_percent_micro / MICRO).toFixed(2)}%`}</span>],
            ].map(([k, v]) => (
              <div key={String(k)} className="flex flex-col gap-gutter-xs">
                <span className="text-label-md text-on-surface-variant">{k}</span>
                {v}
              </div>
            ))}
          </div>
          <dl className="divide-y divide-line border-y border-line">
            {row('Batch 批处理', batch ? `${money(conv(batch, 'batch_input_micro'))} / ${money(conv(batch, 'batch_output_micro'))}` : <NullText>未提供</NullText>)}
            {row('峰谷 / 闲时优惠', peak ? peakOffpeakText(peak) : <NullText>无</NullText>)}
            {tiers.length > 0 &&
              row(
                '阶梯计费（输入 / 输出）',
                tiers.map((r, i) => (
                  <span key={r.id}>
                    {i > 0 && <br />}
                    {tierRangeLabel(r)}：{money(conv(r, 'input_price_micro'))} / {money(conv(r, 'output_price_micro'))}
                  </span>
                )),
              )}
            {row('免费额度 / 备注', base?.free_quota_desc ?? (offerPlans.length ? `Token Plan：${offerPlans.map((p) => p.name).join('、')}` : <NullText>—</NullText>))}
            {row('SLA 保障', sa?.sla_percent_micro == null ? <NullText>未核实</NullText> : <span className="font-mono text-mono-sm">{(sa.sla_percent_micro / MICRO).toFixed(2)}%</span>)}
            {row('限流 TPM / RPM', sa?.rate_limit_tpm == null && sa?.rate_limit_rpm == null ? <NullText>未核实</NullText> : `${sa?.rate_limit_tpm ? fmtInt(sa.rate_limit_tpm) : NA} / ${sa?.rate_limit_rpm ? fmtInt(sa.rate_limit_rpm) : NA}`)}
            {row('上下文窗口', offer.model.context_window ? fmtInt(offer.model.context_window) : <NullText />)}
            {row('国内直连 / 可开票', `${offer.direct_connect_cn == null ? '未核实' : offer.direct_connect_cn ? '支持直连' : '不支持'} · ${offer.invoice_support == null ? '未核实' : offer.invoice_support ? '可开票' : '不可开票'}`)}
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
function DiffMatrix({ offers, currency, fx, diffOnly, preset, requestInputTokens }: { offers: Offer[]; currency: 'CNY' | 'USD'; fx: number; diffOnly: boolean; preset: (typeof COST_PRESETS)[number]; requestInputTokens: number }) {
  const sym = currencySymbol(currency);
  const money = (micro: number | null, digits = 2) => (micro == null ? NA : `${sym}${fmtPrice(micro, digits)}`);
  const conv = (r: PricingRule | null | undefined, f: MicroField) => convertMicro(r, f, currency, fx);
  const rule = (o: Offer, m: BillingMode) => o.pricing_rules.find((r) => r.billing_mode === m) ?? null;
  // 单价列的依据：按量 > 峰谷 > 阶梯首档（条件最低价，单元格内单独标注）
  const onDemand = (o: Offer) => rule(o, 'on_demand') ?? rule(o, 'peak_offpeak') ?? firstTierRule(o) ?? o.pricing_rules[0] ?? null;
  const inputPrices = offers.map((o) => ({ v: conv(onDemand(o), 'input_price_micro'), tier: onDemand(o)?.billing_mode === 'tiered' }));
  // 「基准最低」优先在按量 / 峰谷价之间比较；只有整列都是阶梯价时才拿阶梯首档互比，避免把条件最低价当成基准
  const solid = inputPrices.filter((p) => p.v != null && !p.tier);
  const minIn = Math.min(...(solid.length ? solid : inputPrices.filter((p) => p.v != null)).map((p) => p.v ?? Infinity));
  /** 条件最低价（阶梯首档）不参与「最优」高亮，除非整列都是阶梯价（否则没有可比的基准） */
  const comparable = (o: Offer, v: number | null) => (v == null || onDemand(o)?.billing_mode !== 'tiered' || solid.length === 0 ? v : null);
  const costs = scoreOffers(offers, DEFAULT_SCENARIO, preset.inM, preset.outM, DEFAULT_W_COST, { cacheRatio: DIFF_CACHE_RATIO, batchRatio: preset.batch, peakShare: preset.peak, requestInputTokens });
  const costOf = (o: Offer) => costs.find((c) => c.offer.id === o.id)?.cost ?? null;

  /** t 是用于「仅显示差异」比较的纯文本；v 是 ReactNode，直接 String() 会变成 [object Object] 而永远相等 */
  type Cell = { v: React.ReactNode; n?: number | null; t?: string };
  type R = { label: string; cells: Cell[]; best?: 'min' | 'max'; strong?: boolean };
  const price = (r: PricingRule | null | undefined, f: MicroField): Cell => ({ v: money(conv(r, f)), n: conv(r, f) });
  const same = (cells: Cell[]) => cells.every((c) => (c.t ?? String(c.v)) === (cells[0].t ?? String(cells[0].v)));
  const tierTag = <span className="badge badge-neutral ml-1 font-sans font-normal">阶梯首档</span>;

  const core: R[] = [
    {
      label: '输入单价',
      strong: true,
      best: 'min',
      cells: offers.map((o) => {
        const v = conv(onDemand(o), 'input_price_micro');
        const tier = onDemand(o)?.billing_mode === 'tiered';
        // 阶梯首档可能低于按量最低价，相对差幅会出现负数：符号跟着数值走，避免出现「+-12.0%」
        const diff = v == null || v === minIn || !(minIn > 0) ? null : ((v - minIn) / minIn) * 100;
        return {
          v: v == null ? NA : (
            <>
              {diff == null ? money(v) : `${money(v)} ${diff > 0 ? '+' : ''}${diff.toFixed(1)}%`}
              {tier && (
                <span title="阶梯报价：该价格只在单次请求输入长度落在首档区间内时适用，实际按长度选档计费">{tierTag}</span>
              )}
            </>
          ),
          t: `${v == null ? NA : money(v)}${tier ? '（阶梯首档）' : ''}`,
          n: comparable(o, v),
        };
      }),
    },
    {
      label: '预估月度账单',
      best: 'min',
      // monthlyCost 的单位是「元」（见 pricing.ts），不能再按微单位除以 MICRO。
      // 总价未知时显示「无法估算 / 价格不完整」；靠默认假设补齐的总价带「不完整」标记，且不参与「最优」高亮（F08）
      cells: offers.map((o) => {
        const c = costOf(o);
        const sum = c ? summarizeCost(c) : null;
        return {
          v: c && sum ? <EstimateCell cost={c} currency={currency} fx={fx} /> : NA,
          t: c && sum ? `${c.monthlyCost == null ? '' : formatYuan(c.monthlyCost, currency, fx)}${sum.state ? `（${sum.label}）` : ''}` : NA,
          n: c?.costComplete ? c.monthlyCost : null,
        };
      }),
    },
    {
      // 估算用了哪些假设、价格缺口是什么：月成本相同但假设不同时，这一行是唯一能看出差别的位置
      label: '估算说明',
      cells: offers.map((o) => {
        const text = estimateNote(costOf(o));
        return { v: <span className="font-sans text-label-md text-on-surface-variant">{text}</span>, t: text };
      }),
    },
    { label: '输出单价', best: 'min', cells: offers.map((o) => ({ ...price(onDemand(o), 'output_price_micro'), n: comparable(o, conv(onDemand(o), 'output_price_micro')) })) },
    { label: '缓存命中单价', best: 'min', cells: offers.map((o) => price(onDemand(o)?.cache_hit_input_micro != null ? onDemand(o) : rule(o, 'cache'), 'cache_hit_input_micro')) },
  ];
  const planText = (o: Offer) => {
    const plans = TOKEN_PLANS.filter((p) => p.offer_id === o.id);
    return plans.length ? `Token Plan：${plans.map((p) => p.name).join('、')}` : '—';
  };
  /** 阶梯报价列出全部档位，并标出本次估算按「单次请求输入长度」选中的档位 */
  const tierCell = (o: Offer): Cell => {
    const tiers = o.pricing_rules.filter((r) => r.billing_mode === 'tiered').sort((a, b) => (a.tier_min_tokens ?? 0) - (b.tier_min_tokens ?? 0));
    if (!tiers.length) return { v: '· 未提供', t: '· 未提供' };
    const used = costOf(o);
    const picked = (r: PricingRule) => used?.usedTiered && used.basis === r;
    return {
      v: tiers.map((r, i) => (
        <span key={r.id}>
          {i > 0 && <br />}
          {tierRangeLabel(r)}：{money(conv(r, 'input_price_micro'))} / {money(conv(r, 'output_price_micro'))}
          {picked(r) && <span className="badge badge-neutral ml-1 font-sans font-normal">本次估算采用</span>}
        </span>
      )),
      t: tiers.map((r) => `${tierRangeLabel(r)}：${money(conv(r, 'input_price_micro'))} / ${money(conv(r, 'output_price_micro'))}${picked(r) ? '（本次估算采用）' : ''}`).join('；'),
    };
  };
  const advanced: R[] = [
    { label: '峰谷 / 闲时折扣', cells: offers.map((o) => { const p = rule(o, 'peak_offpeak'); return { v: p ? peakOffpeakText(p) : '· 无分时折扣' }; }) },
    { label: 'Batch 批处理', cells: offers.map((o) => { const b = rule(o, 'batch'); return { v: b ? `${money(conv(b, 'batch_input_micro'))} / ${money(conv(b, 'batch_output_micro'))}` : '· 未提供' }; }) },
    { label: '免费额度 / 套餐说明', cells: offers.map((o) => ({ v: onDemand(o)?.free_quota_desc ?? planText(o) })) },
    ...(offers.some((o) => rule(o, 'tiered')) ? [{ label: '阶梯计费 · 输入 / 输出', cells: offers.map(tierCell) }] : []),
    ...(offers.some((o) => rule(o, 'cache'))
      ? [{ label: `${MODE_LABELS.cache} · 输入 / 输出`, cells: offers.map((o) => { const r = rule(o, 'cache'); return { v: r ? `${money(conv(r, 'input_price_micro'))} / ${money(conv(r, 'output_price_micro'))}` : '· 未提供' }; }) }]
      : []),
  ];
  const compliance: R[] = [
    { label: 'SLA 服务承诺', cells: offers.map((o) => ({ v: o.service_attributes?.sla_percent_micro == null ? '未核实' : `${(o.service_attributes!.sla_percent_micro! / MICRO).toFixed(2)}%（已核实）` })) },
    { label: '国内直连 / 可开票', cells: offers.map((o) => ({ v: `${o.direct_connect_cn == null ? '未核实' : o.direct_connect_cn ? '支持直连' : '不支持'} · ${o.invoice_support == null ? '未核实' : o.invoice_support ? '可开票' : '不可开票'}` })) },
    { label: '限流 TPM / 上下文', cells: offers.map((o) => ({ v: `${o.service_attributes?.rate_limit_tpm ? fmtInt(o.service_attributes.rate_limit_tpm) : NA} / ${o.model.context_window ? fmtInt(o.model.context_window) : NA}` })) },
    { label: '数据留存', cells: offers.map((o) => ({ v: o.data_retention ?? NA })) },
  ];
  const sections: { title: string; rows: R[] }[] = [
    { title: `核心单价（${currency === 'CNY' ? '元' : '美元'} / 百万 tokens）`, rows: core },
    { title: '高阶计费与折扣', rows: advanced },
    { title: '企业采购与合规', rows: compliance },
  ];
  const minSla = Math.max(...offers.map((o) => o.service_attributes?.sla_percent_micro ?? -Infinity));
  const badge = (o: Offer) => {
    const r = onDemand(o);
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
              const isFirstRow = r.strong;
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
              {offers.map((o) => (
                <th scope="col" key={o.id} className="border-l border-line p-gutter-md align-top">
                  <div className="flex flex-col gap-gutter-xs">
                    <div className="flex items-center justify-between gap-gutter-xs">
                      <span className="text-label-md text-on-surface-variant">
                        {ORG_TYPE_LABELS[o.provider.type]} · {o.deployment === 'public_api' ? '公有 API' : o.deployment === 'hybrid' ? '混合部署' : '私有化'}
                      </span>
                      {badge(o)}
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
