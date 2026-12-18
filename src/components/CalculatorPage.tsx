'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { OrgType, PricingRule } from '@/lib/data';
import { MODELS, OFFERS } from '@/lib/data';
import { CAP_COMPONENTS, DEFAULT_SCENARIO, DEFAULT_W_COST, SCENARIOS, scoreOffers, type CostResult, type Scenario } from '@/lib/pricing';
import { fmtDate, fmtInt, fmtMult, NA, ORG_TYPE_LABELS, ORG_TYPE_ORDER, peakOffpeakText } from '@/lib/format';
import { NullText, OrgTypeTag, OfferLink } from './ui';
import { useCurrency } from './currency';
import { cnyToDisplay, currencySymbol, MICRO } from '@/lib/money';
import { IconLink } from './icons';

type Scored = ReturnType<typeof scoreOffers>[number];

const ALL_MODELS = 0; // 模型选择框“全部模型”的值
const MAX_PICK = 4;

/** 与场景预设绑定的用量条件。比例类字段统一用 0~100 的百分比保存（与滑块、地址栏一致），只在调用 pricing.ts 时换算成 0~1 的比例 */
interface UsageConditions {
  scenarioKey: string;
  inM: number;
  outM: number;
  cachePct: number;
  batchPct: number;
  peakPct: number;
  /** 单次请求输入长度（tokens）：估算假设，只用于阶梯报价选档 */
  requestInputTokens: number;
}

/** 场景预设 + 显式覆盖值。点场景按钮与恢复分享链接共用这一个函数，保证两处的默认口径一致（F07） */
function resolveConditions(scenario: Scenario, over: Partial<UsageConditions> = {}): UsageConditions {
  return {
    scenarioKey: scenario.key,
    inM: scenario.inputTokensM,
    outM: scenario.outputTokensM,
    cachePct: scenario.cacheRatio * 100,
    batchPct: scenario.batchRatio * 100,
    peakPct: scenario.peakShare * 100,
    requestInputTokens: scenario.requestInputTokens,
    ...over,
  };
}

/**
 * 地址栏参数 → 场景与覆盖值。参数名：scenario、in、out、cache、batch、peak、reqin、org。
 * 非法或缺失的项不会出现在返回的覆盖值里，之后由 resolveConditions 回退到场景预设，不会抛错（F07）。
 */
function conditionsFromUrl(q: URLSearchParams): { scenario: Scenario; over: Partial<UsageConditions>; orgTypes: OrgType[] } {
  const scenario = SCENARIOS.find((s) => s.key === q.get('scenario')) ?? DEFAULT_SCENARIO;
  const over: Partial<UsageConditions> = {};
  const take = (field: keyof UsageConditions, param: string, read: (key: string) => number | null) => {
    const v = read(param);
    if (v != null) Object.assign(over, { [field]: v });
  };
  take('inM', 'in', (k) => readNumberParam(q, k));
  take('outM', 'out', (k) => readNumberParam(q, k));
  take('cachePct', 'cache', (k) => readPercentParam(q, k));
  take('batchPct', 'batch', (k) => readPercentParam(q, k));
  take('peakPct', 'peak', (k) => readPercentParam(q, k));
  take('requestInputTokens', 'reqin', (k) => readNumberParam(q, k));
  return { scenario, over, orgTypes: readListParam(q, 'org', ORG_TYPE_ORDER) };
}

/** 地址栏 model 参数 → 模型主键。新链接写 canonical_id；兼容 seed_key、展示名，以及修复 F07 前写入的数字 ID。无法识别时回退「全部模型」 */
function modelIdFromKey(key: string | null, listed: typeof MODELS): number {
  if (!key || key === 'all') return ALL_MODELS;
  const hit = listed.find((m) => m.canonical_id === key || m.seed_key === key || m.display_name === key) ?? (/^\d+$/.test(key) ? listed.find((m) => String(m.id) === key) : undefined);
  return hit?.id ?? ALL_MODELS;
}

export function CalculatorPage() {
  const { currency, fx } = useCurrency();
  const modelsWithOffers = useMemo(() => MODELS.filter((m) => OFFERS.some((o) => o.model.id === m.id && o.status === 'active')), []);
  // 默认「全部模型」：单个模型预选会让用户以为只能比较这一个（REVIEW 4.8）
  const [modelId, setModelId] = useState<number>(ALL_MODELS);
  const [scenarioKey, setScenarioKey] = useState(DEFAULT_SCENARIO.key);
  const [inputTokensM, setInputTokensM] = useState(DEFAULT_SCENARIO.inputTokensM);
  const [outputTokensM, setOutputTokensM] = useState(DEFAULT_SCENARIO.outputTokensM);
  // 比例类状态统一用 0~100 的百分比保存，只在调用 pricing.ts 时换算成 0~1 的比例。
  // 修复前这里直接存了场景的 0~1 比例，滑块和地址栏却按百分比理解，实际命中率缩小了 100 倍（F01）
  const [cachePct, setCachePct] = useState(DEFAULT_SCENARIO.cacheRatio * 100);
  const [batchPct, setBatchPct] = useState(DEFAULT_SCENARIO.batchRatio * 100);
  const [peakPct, setPeakPct] = useState(DEFAULT_SCENARIO.peakShare * 100);
  const [wCostPct, setWCostPct] = useState(DEFAULT_W_COST * 100);
  // 单次请求输入长度（tokens）：估算假设，只用于阶梯报价选档，默认取所选场景的 requestInputTokens
  const [requestInputTokens, setRequestInputTokens] = useState(DEFAULT_SCENARIO.requestInputTokens);
  const [orgTypes, setOrgTypes] = useState<OrgType[]>([]);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [copied, setCopied] = useState(false);

  const scenario = SCENARIOS.find((s) => s.key === scenarioKey)!;
  const supportsModality = (s: Scenario, id: number) => !s.requiresModality || id === ALL_MODELS || (MODELS.find((m) => m.id === id)?.modalities ?? []).includes(s.requiresModality);

  /** 把一份完整的用量条件写进各个状态 */
  const applyConditions = (c: UsageConditions) => {
    setScenarioKey(c.scenarioKey);
    setInputTokensM(c.inM);
    setOutputTokensM(c.outM);
    setCachePct(c.cachePct);
    setBatchPct(c.batchPct);
    setPeakPct(c.peakPct);
    setRequestInputTokens(c.requestInputTokens);
  };

  const applyScenario = (key: string) => {
    const s = SCENARIOS.find((x) => x.key === key)!;
    // 场景预设会整体替换用量与各项覆盖值（含单次请求输入长度）；成本权重与供应商过滤不是场景参数，保持不变
    applyConditions(resolveConditions(s));
    // 场景要求图片输入而当前模型不支持时，自动切到第一个支持的模型
    if (!supportsModality(s, modelId)) {
      const first = modelsWithOffers.find((m) => (m.modalities ?? []).includes(s.requiresModality!));
      if (first) setModelId(first.id);
    }
  };

  // 打开分享链接时恢复计算条件（F07）：场景、用量、各项覆盖值、单次请求输入长度、成本权重、模型与供应商过滤。
  // 非法或缺失的参数在 conditionsFromUrl 里已被丢弃，这里拿到的一定是可用值，不会抛错。
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const parsed = conditionsFromUrl(q);
    applyConditions(resolveConditions(parsed.scenario, parsed.over));
    const w = readPercentParam(q, 'w');
    if (w != null) setWCostPct(w);
    if (parsed.orgTypes.length) setOrgTypes(parsed.orgTypes);
    // 链接里的模型不满足场景的输入模态要求时，与点击场景按钮的处理一致：切到第一个支持的模型
    const id = modelIdFromKey(q.get('model'), modelsWithOffers);
    setModelId(supportsModality(parsed.scenario, id) ? id : (modelsWithOffers.find((m) => (m.modalities ?? []).includes(parsed.scenario.requiresModality!))?.id ?? id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 计算条件 → 地址栏参数：用量与各项覆盖值全部显式写出，保证链接还原后与分享者看到的一致（F07） */
  const urlParams = (): Record<string, string | number | null> => ({
    // 默认「全部模型」不写 model：链接更像默认视图；模型用稳定的 canonical_id 而不是重建后会变的数字 ID
    model: modelId === ALL_MODELS ? null : (MODELS.find((m) => m.id === modelId)?.canonical_id ?? null),
    scenario: scenarioKey,
    in: inputTokensM,
    out: outputTokensM,
    cache: cachePct,
    batch: batchPct,
    peak: peakPct,
    w: wCostPct,
    reqin: requestInputTokens,
    org: orgTypesParam(orgTypes),
  });

  // 计算条件同步到地址栏，便于分享和复现。首次渲染后状态仍是默认值（恢复在上一个 effect 里完成），跳过这一次，避免把默认值写回地址栏
  const synced = useRef(false);
  useEffect(() => {
    if (!synced.current) {
      synced.current = true;
      return;
    }
    syncUrlParams(urlParams());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelId, scenarioKey, inputTokensM, outputTokensM, cachePct, batchPct, peakPct, wCostPct, requestInputTokens, orgTypes]);

  const candidates = useMemo(
    () =>
      OFFERS.filter(
        (o) =>
          o.status === 'active' &&
          (modelId === ALL_MODELS || o.model.id === modelId) &&
          (!scenario.requiresModality || o.model.modalities.includes(scenario.requiresModality)) &&
          (!orgTypes.length || orgTypes.includes(o.provider.type)),
      ),
    [modelId, scenario, orgTypes],
  );

  // 切换模型、场景或供应商筛选后，去掉已经不在候选列表里的勾选：否则这些看不见的旧选择会一直占着对比名额（F16）
  const candidateIds = useMemo(() => new Set(candidates.map((o) => o.id)), [candidates]);
  useEffect(() => {
    setPicked((s) => {
      const n = new Set([...s].filter((id) => candidateIds.has(id)));
      return n.size === s.size ? s : n;
    });
  }, [candidateIds]);

  const scored = useMemo(
    // 状态里的比例是 0~100 的百分比，pricing.ts 需要 0~1 的比例：只在这一处换算
    () =>
      scoreOffers(candidates, scenario, inputTokensM, outputTokensM, wCostPct / 100, {
        cacheRatio: cachePct / 100,
        batchRatio: batchPct / 100,
        peakShare: peakPct / 100,
        requestInputTokens,
      }),
    [candidates, scenario, inputTokensM, outputTokensM, wCostPct, cachePct, batchPct, peakPct, requestInputTokens],
  );

  const cheapest = useMemo(() => scored.reduce<Scored | null>((best, s) => (s.cost.monthlyCost != null && (!best || s.cost.monthlyCost! < best.cost.monthlyCost!) ? s : best), null), [scored]);
  const bestValue = scored.find((s) => s.value != null) ?? null;
  const summaries = useMemo(() => new Map(scored.map((s) => [s.offer.id, summarizeCost(s.cost)] as const)), [scored]);
  const unranked = scored.filter((s) => s.value == null).length;
  const pickedOffers = scored.filter((s) => picked.has(s.offer.id));

  const toggleType = (t: OrgType) => setOrgTypes((s) => (s.includes(t) ? s.filter((x) => x !== t) : [...s, t]));
  const togglePick = (id: number) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else if (pickedOffers.length < MAX_PICK) n.add(id);
      return n;
    });

  const share = async () => {
    // 先按当前状态生成链接再复制，不依赖地址栏同步 effect 的执行时机
    await copyShareUrl(urlParams());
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
  const wCapPct = Math.round(100 - wCostPct);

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

          {/* 用量输入在输入层拦截负数、NaN、Infinity，非法值不会进入计算（F19） */}
          <div className="grid grid-cols-2 gap-gutter-sm">
            <UsageField id="calc-in" label="月输入（百万 tokens）" value={inputTokensM} onChange={setInputTokensM} step={10} />
            <UsageField id="calc-out" label="月输出（百万 tokens）" value={outputTokensM} onChange={setOutputTokensM} step={10} />
          </div>

          <UsageField
            id="calc-reqin"
            label="单次请求输入长度（tokens）"
            value={requestInputTokens}
            onChange={setRequestInputTokens}
            step={1000}
            hint="估算假设：仅有阶梯报价的报价按这个长度选择档位，实际费用以每次请求的真实输入长度为准。"
          />

          <div className="flex flex-col gap-gutter-md pt-gutter-xs">
            <RangeField label="缓存命中率" value={cachePct} onChange={setCachePct} />
            <RangeField label="Batch 占比" value={batchPct} onChange={setBatchPct} />
            <RangeField label="高峰时段占比（其余按闲时计）" value={peakPct} onChange={setPeakPct} />
            <div className="flex flex-col gap-gutter-xs border-t border-line pt-gutter-sm">
              <div className="flex items-center justify-between">
                <span className="text-label-md">权重：成本 vs 能力</span>
                <span className="num font-mono text-mono-sm text-primary">
                  {Math.round(wCostPct)} / {wCapPct}
                </span>
              </div>
              <input type="range" min={0} max={100} step={5} value={wCostPct} onChange={(e) => setWCostPct(Number(e.target.value))} className="w-full accent-primary" />
              <span className="text-label-md text-on-surface-variant">
                默认 {DEFAULT_W_COST * 100} / {Math.round((1 - DEFAULT_W_COST) * 100)}，拖动即时重算
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-gutter-xs border-t border-line pt-gutter-sm">
            <span className="text-label-md">供应商类型</span>
            <div className="flex flex-wrap gap-gutter-xs">
              {ORG_TYPE_ORDER.map((t) => (
                <button key={t} type="button" aria-pressed={orgTypes.includes(t)} onClick={() => toggleType(t)} className={`chip ${orgTypes.includes(t) ? 'chip-on' : ''}`}>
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
                <span className="text-label-md text-on-surface-variant">
                  {scored.length} 个候选，按性价比分降序{unranked > 0 ? `，其中 ${unranked} 条因成本或能力分无法估算未排名` : ''}
                </span>
              </div>
              <span className="badge badge-success">实时计算</span>
            </div>
            {cheapest && (
              <p className="border-b border-line bg-surface-lowest px-gutter-lg py-gutter-sm text-body-sm text-on-surface-variant">
                最低月成本：
                <span className="num font-mono text-mono-sm text-secondary">
                  {cheapest.offer.provider.name} {yuan(cheapest.cost.monthlyCost)}
                </span>
                {summaries.get(cheapest.offer.id)?.state && (
                  <>
                    {' '}
                    <IncompleteFlag summary={summaries.get(cheapest.offer.id)!} />
                    <span className="text-warn-ink">（{summaries.get(cheapest.offer.id)!.reasons.join('；')}）</span>
                  </>
                )}
                {bestValue && bestValue !== cheapest && (
                  // 成本未知的报价没有溢价可言：不再把 null 显示成「比最低贵 0%」（F04）
                  bestValue.premium != null ? (
                    <>
                      ；在你当前权重（成本 {Math.round(wCostPct)}% / 能力 {wCapPct}%）下最匹配 <span className="text-ink">{bestValue.offer.provider.name}</span>，性价比分 {bestValue.value!.toFixed(1)}，比最低贵 {(bestValue.premium * 100).toFixed(0)}%
                      {/* 最匹配报价的总价若靠默认假设补齐，溢价并非全按已核实价格算出，需要提示可信度（F08） */}
                      {summaries.get(bestValue.offer.id)?.state && <span className="text-warn-ink">（{bestValue.offer.provider.name} 的估算标有「不完整」，溢价仅供参考）</span>}
                    </>
                  ) : (
                    <>
                      ；<span className="text-ink">{bestValue.offer.provider.name}</span> 在你当前权重下性价比分最高，但它的成本无法估算，未参与价格比较
                    </>
                  )
                )}
                {' '}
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
                    const sum = summaries.get(s.offer.id) ?? null;
                    const ranked = s.value != null;
                    const noTotal = sum?.state === 'unknown' || sum?.state === 'partial';
                    return (
                      <tr key={s.offer.id} className={`align-top transition-colors duration-100 ${open ? 'bg-surface-low' : 'hover:bg-surface-low'}`}>
                        <td className="px-gutter-md py-gutter-md">
                          <input type="checkbox" checked={picked.has(s.offer.id)} disabled={!picked.has(s.offer.id) && pickedOffers.length >= MAX_PICK} onChange={() => togglePick(s.offer.id)} title="勾选 2–4 条进行对比" />
                        </td>
                        <td className="num px-gutter-md py-gutter-md font-mono text-mono-md tabular-nums text-on-surface-variant">
                          {ranked ? i + 1 : <span title={s.incompleteReasons.join('；') || '成本或能力分无法计算，不参与排名'}>—</span>}
                        </td>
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
                            {s.cost.usedTiered && s.cost.basis && (
                              // 阶梯报价说明选中的档位：这是按「单次请求输入长度」得出的估算假设，不是厂商给出的统一价格
                              <span className="text-label-md text-on-surface-variant">按单次输入 {fmtInt(requestInputTokens)} tokens 选用阶梯档 {tierRangeLabel(s.cost.basis)}</span>
                            )}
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
                            {/* 总价未知时写明「无法估算 / 价格不完整」并列出已知的分项，不把未知当成 0（F08） */}
                            <span className={`font-mono text-mono-md tabular-nums ${isCheapest ? 'text-secondary' : ''}`}>
                              {noTotal ? <span className="font-sans text-body-sm text-on-surface-variant">{sum!.label}</span> : yuan(s.cost.monthlyCost)}
                            </span>
                            {(sum?.state || s.premium != null) && (
                              <span className="flex items-center justify-end gap-gutter-xs">
                                {sum?.state && <IncompleteFlag summary={sum} />}
                                {s.premium != null && <span className={`text-label-md ${s.premium === 0 ? 'text-secondary' : 'text-on-surface-variant'}`}>{s.premium === 0 ? '最低' : `相对最低 +${(s.premium * 100).toFixed(0)}%`}</span>}
                              </span>
                            )}
                            {sum?.state === 'partial' && (
                              <span className="text-label-sm text-on-surface-variant">
                                已知分项：输入 {yuan(s.cost.inputCost) ?? '—'} · 输出 {yuan(s.cost.outputCost) ?? '—'}
                              </span>
                            )}
                            {sum?.state && ranked && <CostReasons summary={sum} />}
                          </div>
                        </td>
                        <td className="num px-gutter-md py-gutter-md text-right font-mono text-mono-sm tabular-nums text-on-surface-variant">
                          {s.costPct == null && s.cap.score == null ? <NullText /> : `${s.costPct == null ? NA : Math.round(s.costPct * 100)} / ${s.cap.score == null ? NA : s.cap.score.toFixed(0)}`}
                        </td>
                        <td className="num px-gutter-md py-gutter-md text-right font-mono text-mono-md tabular-nums text-primary">
                          {s.value != null ? (
                            s.value.toFixed(1)
                          ) : (
                            <>
                              <span className="font-sans text-body-sm text-on-surface-variant">未排名</span>
                              {/* 用库给出的原因解释为什么不排名（F04） */}
                              {s.incompleteReasons.length > 0 && <span className="block font-sans text-label-sm font-normal text-on-surface-variant">{s.incompleteReasons.join('；')}</span>}
                            </>
                          )}
                        </td>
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
                return <Breakdown wCost={wCostPct / 100} s={s} yuan={yuan} />;
              })()}
          </div>

          {/* 勾选对比 */}
          {pickedOffers.length >= 2 && (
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
                    {/* 跨报价比较总价的地方同样带上完整性标记：靠默认假设补齐的估算标注「不完整」，总价未知的不参与高亮（F08） */}
                    <CompareRow
                      label="月成本"
                      values={pickedOffers.map((s) => {
                        const sum = summaries.get(s.offer.id);
                        return s.cost.monthlyCost == null ? (sum?.label ?? NA) : `${yuan(s.cost.monthlyCost)}${sum?.state ? `（${sum.label}）` : ''}`;
                      })}
                      highlight="min"
                      nums={pickedOffers.map((s) => (s.cost.costComplete ? s.cost.monthlyCost : null))}
                      strong
                    />
                    <CompareRow
                      label="估算说明"
                      values={pickedOffers.map((s) => {
                        const sum = summaries.get(s.offer.id);
                        return !sum?.state ? '价格完整' : sum.reasons.length ? sum.reasons.join('；') : sum.label;
                      })}
                    />
                    <CompareRow label="相对最低" values={pickedOffers.map((s) => (s.premium == null ? '无法比较' : s.premium === 0 ? '最低' : `+${(s.premium * 100).toFixed(0)}%`))} />
                    <CompareRow label="成本分位 / 能力分" values={pickedOffers.map((s) => `${s.costPct == null ? NA : Math.round(s.costPct * 100)} / ${s.cap.score == null ? NA : s.cap.score.toFixed(0)}`)} />
                    <CompareRow label={`性价比分（成本 ${Math.round(wCostPct)}% / 能力 ${wCapPct}%）`} values={pickedOffers.map((s) => (s.value == null ? '未排名' : s.value.toFixed(1)))} highlight="max" nums={pickedOffers.map((s) => s.value)} strong />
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
                <p className="font-mono text-mono-sm text-on-surface-variant">有效输入价 = 输入价 × (1 − 缓存命中率 {cachePct}%) + 缓存命中价 × {cachePct}%</p>
                <p className="font-mono text-mono-sm text-on-surface-variant">
                  月成本 = 有效输入价 × 月输入 {inputTokensM}M + 有效输出价 × 月输出 {outputTokensM}M
                </p>
                <p className="text-label-md text-on-surface-variant">Batch 占比 {batchPct}% 的部分取 min(有效输入价, Batch 输入价)（二者不可叠加，展开分项会说明）；峰谷按高峰占比 {peakPct}% 加权倍率；USD 报价按汇率折算。</p>
                <p className="text-label-md text-on-surface-variant">仅有阶梯报价的报价按「单次请求输入长度」{fmtInt(requestInputTokens)} tokens 选档，属于估算假设。</p>
              </div>
              <div className="flex flex-col gap-gutter-xs rounded border border-line bg-surface-low p-gutter-md">
                <span className="text-label-md">2. 性价比分加权</span>
                <p className="text-body-sm text-on-surface-variant">
                  能力分 = {CAP_COMPONENTS.map((c) => `${c.label} ${(c.weight * 100).toFixed(0)}%`).join(' + ')}。各分项在候选集合内百分位归一化后加权；未核实字段不参与并重新归一化，不把未知当最差。
                </p>
                <p className="font-mono text-mono-sm text-primary">性价比分 = 成本分位 × {Math.round(wCostPct)}% + 能力分位 × {wCapPct}%</p>
                <p className="text-label-md text-on-surface-variant">
                  只在当前候选集合内比较，不输出“总冠军”；订阅 / 套餐类规则无法按 token 估算，未纳入月成本。成本无法估算的报价不参与排名，并注明原因；候选里有其他报价核实了某项价格、而这条报价只能按默认假设补齐时，估算标注「不完整」且不参与「最低」高亮。
                </p>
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
  const sum = summarizeCost(s.cost);
  return (
    <div className="grid gap-gutter-md border-t border-line bg-surface-low p-gutter-md text-body-sm md:grid-cols-3">
      <div>
        <div className="mb-gutter-xs text-label-md">成本构成</div>
        <ul className="space-y-0.5">
          {sum.state && (
            <li className="text-warn-ink">
              估算{sum.label}：{sum.reasons.length ? sum.reasons.join('；') : '部分价格维度未核实'}
            </li>
          )}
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
          {s.cost.usedPeak && s.cost.basis && <li>· 峰谷计费：{peakOffpeakText(s.cost.rulesUsed.find((r) => r.billing_mode === 'peak_offpeak')!)}</li>}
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
        <div className="mt-gutter-xs font-medium">性价比分：{s.value == null ? '未排名' : s.value.toFixed(1)}</div>
        {s.value == null && s.incompleteReasons.length > 0 && <div className="text-label-md text-on-surface-variant">未排名原因：{s.incompleteReasons.join('；')}</div>}
      </div>
    </div>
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

// ======================================================================
// 以下为计算器与比价页（ComparePage）共用的工具与小组件。
// 本轮任务只允许修改这两个组件文件，所以暂放这里并由 ComparePage 引入；
// 之后如需给更多页面使用，可把这一段整体搬到 src/lib 下，调用方只需改引入路径。
// ======================================================================

/** 用量类数字是否可用于估算：必须是有限的非负数（NaN、Infinity、负数都不算） */
export function isValidUsage(v: number): boolean {
  return Number.isFinite(v) && v >= 0;
}

/** 把输入框或地址栏里的文本解析成用量；空串与非法值返回 null（Number('') 是 0，必须单独排除） */
export function parseUsageInput(raw: string): number | null {
  if (raw.trim() === '') return null;
  const v = Number(raw);
  return isValidUsage(v) ? v : null;
}

/** 读取非负有限数参数；缺失、空串、NaN、Infinity、负数都返回 null，由调用方回退默认值 */
export function readNumberParam(q: URLSearchParams, key: string): number | null {
  return q.has(key) ? parseUsageInput(q.get(key) ?? '') : null;
}

/**
 * 读取 0~100 的百分比参数。兼容修复 F01 之前生成的链接：当时把 0~1 的比例直接写进了地址栏（如 cache=0.2 表示 20%），
 * 而滑块写出的百分比都是整数，所以 (0,1) 之间的小数按旧链接还原成百分比。
 */
export function readPercentParam(q: URLSearchParams, key: string): number | null {
  const v = readNumberParam(q, key);
  if (v == null || v > 100) return null;
  return v > 0 && v < 1 ? v * 100 : v;
}

/** 读取逗号分隔的枚举参数，未知取值直接丢弃，结果按 allowed 的顺序排列 */
export function readListParam<T extends string>(q: URLSearchParams, key: string, allowed: readonly T[]): T[] {
  const raw = q.get(key);
  if (!raw) return [];
  const want = new Set(raw.split(',').map((s) => s.trim()));
  return allowed.filter((t) => want.has(t));
}

/** 供应商类型筛选 ↔ 地址栏 org 参数：按固定顺序输出，同一个筛选状态只对应一种写法 */
export function orgTypesParam(types: Iterable<OrgType>): string | null {
  const want = new Set(types);
  const list = ORG_TYPE_ORDER.filter((t) => want.has(t));
  return list.length ? list.join(',') : null;
}

/** 在当前地址上套用一组参数并返回新的 URL（不写地址栏）；值为 null 表示删除该参数，未列出的参数（如币种 cc）原样保留 */
export function urlWithParams(patch: Record<string, string | number | null>): URL | null {
  if (typeof window === 'undefined') return null;
  try {
    const url = new URL(window.location.href);
    for (const [k, v] of Object.entries(patch)) {
      if (v == null) url.searchParams.delete(k);
      else url.searchParams.set(k, String(v));
    }
    return url;
  } catch {
    return null; // 地址不可解析时放弃同步，不影响页面计算
  }
}

/** 把参数写回地址栏；没有任何变化时不调用 replaceState，地址栏不可写时（如本地文件打开）静默忽略 */
export function syncUrlParams(patch: Record<string, string | number | null>): void {
  const url = urlWithParams(patch);
  if (!url || url.search === window.location.search) return;
  try {
    window.history.replaceState(null, '', url);
  } catch {
    /* 地址栏不可写不影响计算 */
  }
}

/** 复制分享链接：先按最新状态写好参数再复制，不依赖地址栏同步 effect 的执行时机；剪贴板不可用时不抛错 */
export async function copyShareUrl(patch: Record<string, string | number | null>): Promise<void> {
  const url = urlWithParams(patch);
  if (!url) return;
  try {
    window.history.replaceState(null, '', url);
  } catch {
    /* 地址栏不可写时仍然复制链接 */
  }
  try {
    await navigator.clipboard.writeText(url.href);
  } catch {
    /* 剪贴板不可用时链接已写入地址栏，可手动复制 */
  }
}

/** 月成本在页面上的展示状态 */
export interface CostSummary {
  /** unknown=无法估算（没有可用价格或用量非法）；partial=价格不完整（有已知分项但总价未知）；incomplete=总价已知但有维度靠默认假设补齐；null=完整 */
  state: 'unknown' | 'partial' | 'incomplete' | null;
  /** 状态对应的短标签 */
  label: string;
  /** 给用户看的原因 */
  reasons: string[];
}

/**
 * 把库里的价格缺口整理成原因清单：notes 里已是完整句子，直接展示；
 * 只列影响可比性的维度（blockingParts：候选里另有报价核实过的缺口），避免人人都不记录的价格项把每行都标花；
 * 维度只有名字（如缺输入价）而 notes 没有对应说明时，补成一句「缺少…」
 */
export function priceGapReasons(c: CostResult): string[] {
  const unnamed = c.blockingParts.filter((p) => !c.notes.some((n) => n.includes(p)));
  // 一个价格都没有时（没选到阶梯档、只有订阅套餐），库只给了一句说明，直接展示
  const base = c.effInputMicro == null && c.effOutputMicro == null ? c.notes : c.notes.filter((n) => c.blockingParts.some((p) => n.includes(p)));
  return [...base, ...(unnamed.length ? [`缺少${unnamed.join('、')}`] : [])];
}

/** 总价未知时显示「无法估算 / 价格不完整」；总价有一项靠默认假设补齐、而候选里另有报价核实过这一项时标记「不完整」，不与完整报价比「最低」（F08） */
export function summarizeCost(c: CostResult): CostSummary {
  const reasons = priceGapReasons(c);
  if (c.monthlyCost == null) {
    const hasPart = c.inputCost != null || c.outputCost != null;
    return { state: hasPart ? 'partial' : 'unknown', label: hasPart ? '价格不完整' : '无法估算', reasons };
  }
  if (!c.costComplete) return { state: 'incomplete', label: '不完整', reasons };
  return { state: null, label: '', reasons: [] };
}

/** 「不完整 / 无法估算 / 价格不完整」标记，悬停可看原因 */
export function IncompleteFlag({ summary }: { summary: CostSummary }) {
  if (!summary.state) return null;
  return (
    <span className={`badge ${summary.state === 'incomplete' ? 'badge-warning' : 'badge-neutral'}`} title={summary.reasons.join('；') || summary.label}>
      {summary.label}
    </span>
  );
}

/** 估算不完整或无法估算的原因说明 */
export function CostReasons({ summary }: { summary: CostSummary | null }) {
  if (!summary?.state || summary.reasons.length === 0) return null;
  return <span className="text-label-sm text-on-surface-variant">{summary.reasons.join('；')}</span>;
}

/** 阶梯档位的区间文案，如「0 ~ 256,000 tokens」「512,000 tokens 以上」 */
export function tierRangeLabel(r: PricingRule): string {
  const min = r.tier_min_tokens ?? 0;
  return r.tier_max_tokens == null ? `${fmtInt(min)} tokens 以上` : `${fmtInt(min)} ~ ${fmtInt(r.tier_max_tokens)} tokens`;
}

/**
 * 带校验的数字输入（F19）：负数、NaN、Infinity、空串都不回传，上层始终保留最后一次的有效值；
 * 输入框下方提示当前仍按哪个值估算，而不是等算出负数账单才发现。
 */
export function UsageField({ id, label, value, onChange, step = 1, hint, compact = false }: { id: string; label: string; value: number; onChange: (v: number) => void; step?: number; hint?: string; compact?: boolean }) {
  const [text, setText] = useState(String(value));
  const [invalid, setInvalid] = useState(false);
  const invalidRef = useRef(false);
  // 记录本组件最近一次回传的值：只有外部改值（场景预设、分享链接）才重写输入框，用户自己输入的「10.」不会被立刻格式化成「10」
  const emitted = useRef(value);
  useEffect(() => {
    if (value === emitted.current && !invalidRef.current) return;
    emitted.current = value;
    invalidRef.current = false;
    setInvalid(false);
    setText(String(value));
  }, [value]);
  const noteId = `${id}-note`;
  const note = invalid ? `请输入大于等于 0 的数字，当前仍按 ${fmtInt(value)} 估算` : hint;
  const noteClass = `text-label-sm ${invalid ? 'text-error' : 'text-on-surface-variant'}`;
  const input = (
    <input
      id={id}
      type="number"
      min={0}
      step={step}
      inputMode="decimal"
      className={`field num font-mono ${compact ? 'w-28 text-label-md' : 'w-full'} ${invalid ? 'border-error' : ''}`}
      value={text}
      aria-invalid={invalid}
      aria-describedby={note ? noteId : undefined}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        const v = parseUsageInput(raw);
        invalidRef.current = v == null;
        setInvalid(v == null);
        if (v == null) return;
        emitted.current = v;
        onChange(v);
      }}
    />
  );
  if (compact) {
    return (
      <span className="inline-flex flex-wrap items-center gap-gutter-xs">
        <label htmlFor={id} className="text-label-md">
          {label}
        </label>
        {input}
        {note && (
          <span id={noteId} className={noteClass}>
            {note}
          </span>
        )}
      </span>
    );
  }
  return (
    <div className="flex flex-col gap-gutter-xs">
      <label htmlFor={id} className="text-label-md">
        {label}
      </label>
      {input}
      {note && (
        <span id={noteId} className={noteClass}>
          {note}
        </span>
      )}
    </div>
  );
}
