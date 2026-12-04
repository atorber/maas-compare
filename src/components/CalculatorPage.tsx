'use client';

import { useEffect, useMemo, useState } from 'react';
import type { OrgType } from '@/lib/data';
import { MODELS, OFFERS } from '@/lib/data';
import { CAP_COMPONENTS, DEFAULT_SCENARIO, DEFAULT_W_COST, SCENARIOS, scoreOffers, type Scenario } from '@/lib/pricing';
import { fmtDate, fmtMult, NA, ORG_TYPE_LABELS, ORG_TYPE_ORDER, fmtPrice } from '@/lib/format';
import { NullText, OrgTypeTag, OfferLink } from './ui';
import { useCurrency } from './currency';
import { cnyToDisplay, currencySymbol, MICRO } from '@/lib/money';
import { IconLink } from './icons';

type Scored = ReturnType<typeof scoreOffers>[number];

const ALL_MODELS = 0; // 模型选择框“全部模型”的值
const MAX_PICK = 4;

export function CalculatorPage() {
  const { currency, fx } = useCurrency();
  const modelsWithOffers = useMemo(() => MODELS.filter((m) => OFFERS.some((o) => o.model.id === m.id && o.status === 'active')), []);
  // 默认「全部模型」：单个模型预选会让用户以为只能比较这一个（REVIEW 4.8）
  const [modelId, setModelId] = useState<number>(ALL_MODELS);
  const [scenarioKey, setScenarioKey] = useState(DEFAULT_SCENARIO.key);
  const [inputTokensM, setInputTokensM] = useState(DEFAULT_SCENARIO.inputTokensM);
  const [outputTokensM, setOutputTokensM] = useState(DEFAULT_SCENARIO.outputTokensM);
  const [cacheRatio, setCacheRatio] = useState(DEFAULT_SCENARIO.cacheRatio);
  const [batchRatio, setBatchRatio] = useState(DEFAULT_SCENARIO.batchRatio);
  const [peakShare, setPeakShare] = useState(DEFAULT_SCENARIO.peakShare);
  const [wCost, setWCost] = useState(DEFAULT_W_COST);
  const [orgTypes, setOrgTypes] = useState<Set<OrgType>>(new Set());
  const [expanded, setExpanded] = useState<number | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [copied, setCopied] = useState(false);

  const scenario = SCENARIOS.find((s) => s.key === scenarioKey)!;
  const supportsModality = (s: Scenario, id: number) => !s.requiresModality || id === ALL_MODELS || (MODELS.find((m) => m.id === id)?.modalities ?? []).includes(s.requiresModality);

  const applyScenario = (key: string) => {
    const s = SCENARIOS.find((x) => x.key === key)!;
    setScenarioKey(key);
    setInputTokensM(s.inputTokensM);
    setOutputTokensM(s.outputTokensM);
    setCacheRatio(s.cacheRatio);
    setBatchRatio(s.batchRatio);
    setPeakShare(s.peakShare);
    // 场景要求图片输入而当前模型不支持时，自动切到第一个支持的模型
    if (!supportsModality(s, modelId)) {
      const first = modelsWithOffers.find((m) => (m.modalities ?? []).includes(s.requiresModality!));
      if (first) setModelId(first.id);
    }
  };

  // 打开带参数的链接时恢复计算条件：?model=all|id&scenario=key&in=&out=&cache=&batch=&peak=&w=
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const sc = SCENARIOS.find((s) => s.key === q.get('scenario'));
    if (sc) applyScenario(sc.key);
    const num = (k: string) => {
      const v = Number(q.get(k));
      return q.has(k) && Number.isFinite(v) && v >= 0 ? v : null;
    };
    const nIn = num('in');
    if (nIn != null) setInputTokensM(nIn);
    const nOut = num('out');
    if (nOut != null) setOutputTokensM(nOut);
    const nCache = Math.min(num('cache') ?? NaN, 100);
    if (Number.isFinite(nCache)) setCacheRatio(nCache);
    const nBatch = Math.min(num('batch') ?? NaN, 100);
    if (Number.isFinite(nBatch)) setBatchRatio(nBatch);
    const nPeak = Math.min(num('peak') ?? NaN, 100);
    if (Number.isFinite(nPeak)) setPeakShare(nPeak);
    const nW = Math.min(num('w') ?? NaN, 100);
    if (Number.isFinite(nW)) setWCost(nW);
    const m = q.get('model');
    if (m === 'all') setModelId(ALL_MODELS);
    else if (m && modelsWithOffers.some((x) => String(x.id) === m)) setModelId(Number(m));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 计算条件同步到地址栏，便于分享和复现
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const q = url.searchParams;
    const set = (k: string, v: string | number) => {
      if (q.get(k) !== String(v)) q.set(k, String(v));
    };
    // 默认值不写进地址栏：只有用户改了模型才带 model 参数，分享链接更像「全部模型」的默认视图
    if (modelId === ALL_MODELS) q.delete('model');
    else set('model', modelId);
    set('in', inputTokensM);
    set('out', outputTokensM);
    set('cache', cacheRatio);
    set('batch', batchRatio);
    set('peak', peakShare);
    set('w', wCost);
    window.history.replaceState(null, '', url);
  }, [modelId, scenarioKey, inputTokensM, outputTokensM, cacheRatio, batchRatio, peakShare, wCost]);

  const candidates = useMemo(
    () =>
      OFFERS.filter(
        (o) =>
          o.status === 'active' &&
          (modelId === ALL_MODELS || o.model.id === modelId) &&
          (!scenario.requiresModality || o.model.modalities.includes(scenario.requiresModality)) &&
          (!orgTypes.size || orgTypes.has(o.provider.type)),
      ),
    [modelId, scenario, orgTypes],
  );

  const scored = useMemo(
    () => scoreOffers(candidates, scenario, Number(inputTokensM) || 0, Number(outputTokensM) || 0, wCost / 100, { cacheRatio: cacheRatio / 100, batchRatio: batchRatio / 100, peakShare: peakShare / 100 }),
    [candidates, scenario, inputTokensM, outputTokensM, wCost, cacheRatio, batchRatio, peakShare],
  );

  const cheapest = useMemo(() => scored.reduce<Scored | null>((best, s) => (s.cost.monthlyCost != null && (!best || s.cost.monthlyCost < best.cost.monthlyCost!) ? s : best), null), [scored]);
  const bestValue = scored.find((s) => s.value != null) ?? null;
  const pickedOffers = scored.filter((s) => picked.has(s.offer.id));

  const toggleType = (t: OrgType) =>
    setOrgTypes((s) => {
      const n = new Set(s);
      if (n.has(t)) n.delete(t);
      else n.add(t);
      return n;
    });
  const togglePick = (id: number) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else if (n.size < MAX_PICK) n.add(id);
      return n;
    });

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
    } catch {
      /* 剪贴板不可用时仍提示已生成链接 */
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  // 金额显示：内部一律按 CNY 计算，按头部币种与全局汇率换算展示（REVIEW 4.5：换算只在 money.ts 实现）
  const sym = currencySymbol(currency);
  const yuan = (v: number | null | undefined, digits = 0) => {
    const shown = cnyToDisplay(v, currency, fx);
    return shown == null ? null : sym + shown.toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  };
  const micro = (v: number | null | undefined) => (v == null ? null : yuan(v / MICRO, 3));

  const currentModelUnsupported = modelId !== ALL_MODELS && !supportsModality(scenario, modelId);
  const wCostPct = Math.round(wCost);
  const wCapPct = Math.round(100 - wCost);

  return (
    <div className="flex flex-col gap-gutter-lg">
      <section className="flex flex-wrap items-end justify-between gap-gutter-md">
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-headline text-headline-lg">场景性价比计算器</h1>
          <p className="text-body-sm text-on-surface-variant">按实际业务用量、缓存命中率与成本/能力权重，即时测算月度账单与性价比排序。计算条件会同步到 URL，可直接分享。</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={share}>
          <IconLink className="text-body-md" /> {copied ? '已复制当前链接' : '分享当前测算链接'}
        </button>
      </section>

      <div className="grid grid-cols-12 items-start gap-gutter-lg">
        {/* 左侧参数面板 */}
        <aside aria-label="场景与用量参数" className="col-span-12 flex flex-col gap-gutter-md rounded border border-line bg-surface-lowest p-gutter-lg lg:col-span-4">
          <h2 className="border-b border-line pb-gutter-sm font-headline text-title-md">场景与用量</h2>

          <div className="flex flex-col gap-gutter-xs">
            <label htmlFor="calc-model" className="text-label-md">
              模型范围
            </label>
            <select id="calc-model" className="field w-full" value={modelId} onChange={(e) => setModelId(Number(e.target.value))}>
              <option value={ALL_MODELS}>全部模型</option>
              {[...modelsWithOffers]
                .sort((a, b) => a.display_name.localeCompare(b.display_name, 'zh-CN'))
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.display_name}（{m.active_offers} 条报价）
                  </option>
                ))}
            </select>
          </div>

          <div className="flex flex-col gap-gutter-xs">
            <span className="text-label-md">场景预设</span>
            <div className="flex flex-wrap gap-gutter-xs" role="group" aria-label="场景预设">
              {SCENARIOS.map((s) => (
                <button key={s.key} type="button" title={s.description} onClick={() => applyScenario(s.key)} className={`rounded-full border px-gutter-sm py-gutter-xs text-label-md transition-colors duration-100 ${scenarioKey === s.key ? 'border-primary bg-primary text-on-primary' : 'border-line bg-surface text-on-surface-variant hover:text-ink'}`}>
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          {scenario.requiresModality && (
            <p className="rounded border border-line bg-surface-low px-gutter-sm py-gutter-xs text-label-md text-tertiary">
              该场景只比较支持{scenario.requiresModality === 'image' ? '图片' : scenario.requiresModality}输入的模型；图片已按 token 折算计入月输入量。
            </p>
          )}
          {currentModelUnsupported && <p className="rounded border border-line bg-warn-bg px-gutter-sm py-gutter-xs text-label-md text-warn-ink">当前模型不支持{scenario.requiresModality}输入，请切换模型或选择“全部模型”。</p>}

          <div className="grid grid-cols-2 gap-gutter-sm">
            <NumField label="月输入（百万 tokens）" value={inputTokensM} onChange={setInputTokensM} />
            <NumField label="月输出（百万 tokens）" value={outputTokensM} onChange={setOutputTokensM} />
          </div>

          <div className="flex flex-col gap-gutter-md pt-gutter-xs">
            <RangeField label="缓存命中率" value={cacheRatio} onChange={setCacheRatio} />
            <RangeField label="Batch 占比" value={batchRatio} onChange={setBatchRatio} />
            <RangeField label="高峰时段占比（其余按闲时计）" value={peakShare} onChange={setPeakShare} />
            <div className="flex flex-col gap-gutter-xs border-t border-line pt-gutter-sm">
              <div className="flex items-center justify-between">
                <span className="text-label-md">权重：成本 vs 能力</span>
                <span className="num font-mono text-mono-sm text-primary">
                  {wCostPct} / {wCapPct}
                </span>
              </div>
              <input type="range" min={0} max={100} step={5} value={wCost} onChange={(e) => setWCost(Number(e.target.value))} className="w-full accent-primary" />
              <span className="text-label-md text-on-surface-variant">
                默认 {DEFAULT_W_COST * 100} / {Math.round((1 - DEFAULT_W_COST) * 100)}，拖动即时重算
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-gutter-xs border-t border-line pt-gutter-sm">
            <span className="text-label-md">供应商类型</span>
            <div className="flex flex-wrap gap-gutter-xs">
              {ORG_TYPE_ORDER.map((t) => (
                <button key={t} type="button" aria-pressed={orgTypes.has(t)} onClick={() => toggleType(t)} className={`chip ${orgTypes.has(t) ? 'chip-on' : ''}`}>
                  {ORG_TYPE_LABELS[t]}
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* 右侧结果 */}
        <section className="col-span-12 flex min-w-0 flex-col gap-gutter-md lg:col-span-8" aria-label="计算结果">
          <div className="overflow-hidden rounded border border-line bg-surface-lowest">
            <div className="flex flex-wrap items-center justify-between gap-gutter-md border-b border-line bg-surface-low px-gutter-lg py-gutter-md">
              <div className="flex items-baseline gap-gutter-md">
                <h2 className="font-headline text-title-md">匹配报价排序</h2>
                <span className="text-label-md text-on-surface-variant">{scored.length} 个候选，按性价比分降序</span>
              </div>
              <span className="badge badge-success">实时计算</span>
            </div>
            {cheapest && (
              <p className="border-b border-line bg-surface-lowest px-gutter-lg py-gutter-sm text-body-sm text-on-surface-variant">
                最低月成本：
                <span className="num font-mono text-mono-sm text-secondary">
                  {cheapest.offer.provider.name} {yuan(cheapest.cost.monthlyCost)}
                </span>
                {bestValue && bestValue !== cheapest && (
                  <>
                    ；在你当前权重（成本 {wCostPct}% / 能力 {wCapPct}%）下最匹配 <span className="text-ink">{bestValue.offer.provider.name}</span>，性价比分 {bestValue.value!.toFixed(1)}，比最低贵 {(bestValue.premium! * 100).toFixed(0)}%
                  </>
                )}
                · 仅在当前候选集合内比较
              </p>
            )}
            <div className="w-full overflow-x-auto">
              <table className="w-full min-w-[960px] border-collapse text-left text-body-md">
                <thead className="border-b border-line bg-surface-low">
                  <tr>
                    <th scope="col" className="px-gutter-md py-gutter-sm text-label-md font-medium text-on-surface-variant">对比</th>
                    <th scope="col" className="px-gutter-md py-gutter-sm text-label-md font-medium text-on-surface-variant">#</th>
                    <th scope="col" className="px-gutter-md py-gutter-sm text-label-md font-medium text-on-surface-variant">供应商 / 模型</th>
                    <th scope="col" className="num px-gutter-md py-gutter-sm text-right text-label-md font-medium text-on-surface-variant">有效输入 / 输出</th>
                    <th scope="col" className="num px-gutter-md py-gutter-sm text-right text-label-md font-medium text-on-surface-variant">月成本</th>
                    <th scope="col" className="num px-gutter-md py-gutter-sm text-right text-label-md font-medium text-on-surface-variant">成本 / 能力分位</th>
                    <th scope="col" className="num px-gutter-md py-gutter-sm text-right text-label-md font-medium text-primary">性价比分</th>
                    <th scope="col" className="px-gutter-md py-gutter-sm text-right text-label-md font-medium text-on-surface-variant">分项</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {scored.map((s, i) => {
                    const open = expanded === s.offer.id;
                    const isCheapest = cheapest?.offer.id === s.offer.id;
                    return (
                      <tr key={s.offer.id} className={`align-top transition-colors duration-100 ${open ? 'bg-surface-low' : 'hover:bg-surface-low'}`}>
                        <td className="px-gutter-md py-gutter-md">
                          <input type="checkbox" checked={picked.has(s.offer.id)} disabled={!picked.has(s.offer.id) && picked.size >= MAX_PICK} onChange={() => togglePick(s.offer.id)} title="勾选 2–4 条进行对比" />
                        </td>
                        <td className="num px-gutter-md py-gutter-md font-mono text-mono-md tabular-nums text-on-surface-variant">{i + 1}</td>
                        <td className="px-gutter-md py-gutter-md">
                          <div className="flex flex-col gap-gutter-xs">
                            <div className="flex items-center gap-gutter-xs">
                              <OfferLink slug={s.offer.slug} className="font-medium text-ink hover:text-primary">
                                {s.offer.provider.name}
                              </OfferLink>
                              <OrgTypeTag type={s.offer.provider.type} />
                            </div>
                            <span className="font-mono text-mono-sm text-on-surface-variant">
                              {s.offer.model.display_name}
                              {s.cost.basis && ` · ${s.cost.rulesUsed.map((r) => r.billing_mode).join(' + ')}`}
                            </span>
                            <span className="text-label-md text-on-surface-variant">
                              基于 {s.cost.verifiedCount} 条已核实报价{s.cost.lastVerified ? `，最后核实 ${fmtDate(s.cost.lastVerified)}` : ''}
                            </span>
                          </div>
                        </td>
                        <td className="num px-gutter-md py-gutter-md text-right font-mono text-mono-sm tabular-nums">
                          {s.cost.effInputMicro == null && s.cost.effOutputMicro == null ? <NullText /> : `${micro(s.cost.effInputMicro) ?? NA} / ${micro(s.cost.effOutputMicro) ?? NA}`}
                        </td>
                        <td className="num px-gutter-md py-gutter-md text-right">
                          <div className="flex flex-col items-end gap-gutter-xs">
                            <span className={`font-mono text-mono-md tabular-nums ${isCheapest ? 'text-secondary' : ''}`}>{yuan(s.cost.monthlyCost) ?? <NullText />}</span>
                            {s.premium != null && <span className={`text-label-md ${s.premium === 0 ? 'text-secondary' : 'text-on-surface-variant'}`}>{s.premium === 0 ? '最低' : `相对最低 +${(s.premium * 100).toFixed(0)}%`}</span>}
                          </div>
                        </td>
                        <td className="num px-gutter-md py-gutter-md text-right font-mono text-mono-sm tabular-nums text-on-surface-variant">
                          {s.costPct == null && s.cap.score == null ? <NullText /> : `${s.costPct == null ? NA : Math.round(s.costPct * 100)} / ${s.cap.score == null ? NA : s.cap.score.toFixed(0)}`}
                        </td>
                        <td className="num px-gutter-md py-gutter-md text-right font-mono text-mono-md tabular-nums text-primary">{s.value == null ? <NullText /> : s.value.toFixed(1)}</td>
                        <td className="px-gutter-md py-gutter-md text-right">
                          <button type="button" className="text-label-md text-primary hover:underline" onClick={() => setExpanded(open ? null : s.offer.id)}>
                            {open ? '收起' : '展开分项'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {scored.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-gutter-lg py-gutter-lg text-center text-on-surface-variant">
                        {currentModelUnsupported ? '当前模型不满足该场景的输入模态要求' : '暂无候选报价'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {expanded != null &&
              (() => {
                const s = scored.find((x) => x.offer.id === expanded);
                if (!s) return null;
                return <Breakdown wCost={wCost / 100} s={s} yuan={yuan} />;
              })()}
          </div>

          {/* 勾选对比 */}
          {picked.size >= 2 && (
            <div className="overflow-hidden rounded border border-line bg-surface-lowest">
              <div className="flex items-center justify-between border-b border-line bg-surface-low px-gutter-lg py-gutter-md">
                <h2 className="font-headline text-title-md">勾选对比</h2>
                <span className="ml-auto text-label-md text-on-surface-variant">{pickedOffers.length} 条，最多 {MAX_PICK} 条</span>
                <button type="button" className="text-label-md text-primary hover:underline" onClick={() => setPicked(new Set())}>
                  清除勾选
                </button>
              </div>
              <div className="w-full overflow-x-auto">
                <table className="w-full border-collapse text-left text-body-sm">
                  <thead className="border-b border-line">
                    <tr>
                      <th className="px-gutter-md py-gutter-sm text-left text-label-md font-medium text-on-surface-variant">项目</th>
                      {pickedOffers.map((s) => (
                        <th key={s.offer.id} className="px-gutter-md py-gutter-sm text-left text-label-md font-medium text-on-surface-variant">
                          {s.offer.provider.name} <span className="text-on-surface-variant">{s.offer.model.display_name}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <CompareRow label="计费依据" values={pickedOffers.map((s) => s.cost.rulesUsed.map((r) => r.billing_mode).join(' + ') || '—')} />
                    <CompareRow label={`有效输入价（${currency === 'CNY' ? '元' : '美元'}/百万 tokens）`} values={pickedOffers.map((s) => micro(s.cost.effInputMicro) ?? NA)} highlight="min" nums={pickedOffers.map((s) => s.cost.effInputMicro)} />
                    <CompareRow label={`有效输出价（${currency === 'CNY' ? '元' : '美元'}/百万 tokens）`} values={pickedOffers.map((s) => micro(s.cost.effOutputMicro) ?? NA)} highlight="min" nums={pickedOffers.map((s) => s.cost.effOutputMicro)} />
                    <CompareRow label="月输入成本" values={pickedOffers.map((s) => yuan(s.cost.inputCost) ?? NA)} highlight="min" nums={pickedOffers.map((s) => s.cost.inputCost)} />
                    <CompareRow label="月输出成本" values={pickedOffers.map((s) => yuan(s.cost.outputCost) ?? NA)} highlight="min" nums={pickedOffers.map((s) => s.cost.outputCost)} />
                    <CompareRow label="月成本" values={pickedOffers.map((s) => yuan(s.cost.monthlyCost) ?? NA)} highlight="min" nums={pickedOffers.map((s) => s.cost.monthlyCost)} strong />
                    <CompareRow label="相对最低" values={pickedOffers.map((s) => (s.premium == null ? NA : s.premium === 0 ? '最低' : `+${(s.premium * 100).toFixed(0)}%`))} />
                    <CompareRow label="成本分位 / 能力分" values={pickedOffers.map((s) => `${s.costPct == null ? NA : Math.round(s.costPct * 100)} / ${s.cap.score == null ? NA : s.cap.score.toFixed(0)}`)} />
                    <CompareRow label={`性价比分（成本 ${wCostPct}% / 能力 ${wCapPct}%）`} values={pickedOffers.map((s) => (s.value == null ? NA : s.value.toFixed(1)))} highlight="max" nums={pickedOffers.map((s) => s.value)} strong />
                    <CompareRow label="SLA" values={pickedOffers.map((s) => s.cap.parts.find((p) => p.key === 'sla')?.raw ?? NA)} />
                    <CompareRow label="限流（TPM）" values={pickedOffers.map((s) => s.cap.parts.find((p) => p.key === 'rate_limit')?.raw ?? NA)} />
                    <CompareRow label="上下文窗口" values={pickedOffers.map((s) => s.cap.parts.find((p) => p.key === 'context')?.raw ?? NA)} />
                    <CompareRow label="部署 / 国内直连 / 可开票" values={pickedOffers.map((s) => `${s.offer.deployment} / ${s.offer.direct_connect_cn == null ? NA : s.offer.direct_connect_cn ? '是' : '否'} / ${s.offer.invoice_support == null ? NA : s.offer.invoice_support ? '是' : '否'}`)} />
                    <CompareRow label="最后核实" values={pickedOffers.map((s) => (s.cost.lastVerified ? fmtDate(s.cost.lastVerified) : NA))} />
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 公式透明说明 */}
          <section aria-label="计算公式说明" className="flex flex-col gap-gutter-sm rounded border border-line bg-surface-lowest p-gutter-lg">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-title-md">计算公式</h2>
              <span className="text-label-md text-on-surface-variant">未核实字段不参与能力分计算</span>
            </div>
            <div className="grid gap-gutter-md pt-gutter-xs md:grid-cols-2">
              <div className="flex flex-col gap-gutter-xs rounded border border-line bg-surface-low p-gutter-md">
                <span className="text-label-md">1. 有效单价与月成本</span>
                <p className="font-mono text-mono-sm text-on-surface-variant">有效输入价 = 输入价 × (1 − 缓存命中率 {cacheRatio}%) + 缓存命中价 × {cacheRatio}%</p>
                <p className="font-mono text-mono-sm text-on-surface-variant">
                  月成本 = 有效输入价 × 月输入 {inputTokensM}M + 有效输出价 × 月输出 {outputTokensM}M
                </p>
                <p className="text-label-md text-on-surface-variant">Batch 占比 {batchRatio}% 的部分取 min(有效输入价, Batch 输入价)（二者不可叠加，展开分项会说明）；峰谷按高峰占比 {peakShare}% 加权倍率；USD 报价按汇率折算。</p>
              </div>
              <div className="flex flex-col gap-gutter-xs rounded border border-line bg-surface-low p-gutter-md">
                <span className="text-label-md">2. 性价比分加权</span>
                <p className="text-body-sm text-on-surface-variant">
                  能力分 = {CAP_COMPONENTS.map((c) => `${c.label} ${(c.weight * 100).toFixed(0)}%`).join(' + ')}。各分项在候选集合内百分位归一化后加权；未核实字段不参与并重新归一化，不把未知当最差。
                </p>
                <p className="font-mono text-mono-sm text-primary">性价比分 = 成本分位 × {wCostPct}% + 能力分位 × {wCapPct}%</p>
                <p className="text-label-md text-on-surface-variant">只在当前候选集合内比较，不输出“总冠军”；订阅 / 套餐类规则无法按 token 估算，未纳入月成本。</p>
              </div>
            </div>
          </section>
        </section>
      </div>
    </div>
  );
}

function CompareRow({ label, values, nums, highlight, strong }: { label: string; values: string[]; nums?: (number | null)[]; highlight?: 'min' | 'max'; strong?: boolean }) {
  const known = (nums ?? []).filter((x): x is number => x != null);
  const target = known.length ? (highlight === 'min' ? Math.min(...known) : Math.max(...known)) : null;
  return (
    <tr className="border-b border-line align-top">
      <td className="px-gutter-md py-gutter-sm text-on-surface-variant">{label}</td>
      {values.map((v, i) => {
        const best = target != null && nums?.[i] === target;
        return (
          <td key={i} className={`num px-gutter-md py-gutter-sm ${strong ? 'font-medium' : ''} ${best ? 'text-secondary' : ''}`}>
            {v}
          </td>
        );
      })}
    </tr>
  );
}

function Breakdown({ s, wCost, yuan }: { s: Scored; wCost: number; yuan: (v: number | null | undefined, d?: number) => string | null }) {
  return (
    <div className="grid gap-gutter-md border-t border-line bg-surface-low p-gutter-md text-body-sm md:grid-cols-3">
      <div>
        <div className="mb-gutter-xs text-label-md">成本构成</div>
        <ul className="space-y-0.5">
          {s.cost.notes.length === 0 && <li>无额外折算</li>}
          {s.cost.notes.map((n) => (
            <li key={n}>· {n}</li>
          ))}
          <li>
            · 使用缓存：{s.cost.usedCache ? '是' : '否'}；峰谷：{s.cost.usedPeak ? '是' : '否'}；Batch：{s.cost.usedBatch ? '是' : '否'}
          </li>
          <li>
            · 输入部分 {yuan(s.cost.inputCost)} + 输出部分 {yuan(s.cost.outputCost)}
          </li>
          {s.cost.usedPeak && s.cost.basis && <li>· 峰谷倍率：高峰 {fmtMult(s.cost.rulesUsed.find((r) => r.billing_mode === 'peak_offpeak')?.peak_multiplier_micro)} / 闲时 {fmtMult(s.cost.rulesUsed.find((r) => r.billing_mode === 'peak_offpeak')?.offpeak_multiplier_micro)}</li>}
        </ul>
        <div className="mt-gutter-sm">
          基于 <strong>{s.cost.verifiedCount}</strong> 条已核实报价{s.cost.lastVerified ? <>，最后核实 {fmtDate(s.cost.lastVerified)}</> : ''}
        </div>
      </div>
      <div>
        <div className="mb-gutter-xs text-label-md">能力分分项</div>
        <div className="mb-gutter-xs text-label-sm text-on-surface-variant">候选集内分位</div>
        <ul className="space-y-0.5">
          {s.cap.parts.map((p) => (
            <li key={p.key}>
              {p.label}：{p.raw} → {p.pct == null ? <span className="text-error">未计入</span> : `${(p.pct * 100).toFixed(0)} 分位`} · 权重 {(p.weight * 100).toFixed(0)}%
            </li>
          ))}
        </ul>
        {s.cap.excluded.length > 0 && <div className="mt-1 text-error">因 {s.cap.excluded.join('、')} 字段未核实，该项未计入</div>}
      </div>
      <div>
        <div className="mb-gutter-xs text-label-md">合成分</div>
        <div>成本分位：{s.costPct == null ? NA : `${(s.costPct * 100).toFixed(0)}`} × {Math.round(wCost * 100)}%</div>
        <div>能力分位：{s.capPct == null ? NA : `${(s.capPct * 100).toFixed(0)}`} × {Math.round((1 - wCost) * 100)}%</div>
        <div className="mt-gutter-xs font-medium">性价比分：{s.value == null ? NA : s.value.toFixed(1)}</div>
      </div>
    </div>
  );
}

function NumField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex flex-col gap-gutter-xs">
      <span className="text-label-md">{label}</span>
      <input type="number" min={0} step={10} className="field num w-full font-mono" value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function RangeField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex flex-col gap-gutter-xs">
      <span className="flex items-center justify-between">
        <span className="text-label-md">{label}</span>
        <span className="num font-mono text-mono-sm text-primary">{value}%</span>
      </span>
      <input type="range" min={0} max={100} step={5} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-primary" />
    </label>
  );
}
