'use client';

import { useMemo, useState } from 'react';
import type { OrgType } from '@/lib/data';
import { MODELS, OFFERS } from '@/lib/data';
import { CAP_COMPONENTS, DEFAULT_SCENARIO, DEFAULT_W_COST, SCENARIOS, fmtMoney, scoreOffers, type Scenario } from '@/lib/pricing';
import { fmtDate, NA, ORG_TYPE_LABELS, ORG_TYPE_ORDER } from '@/lib/format';
import { Card, NullText, OfferLink, OrgTypeTag, SectionTitle } from './ui';

export function CalculatorPage() {
  const modelsWithOffers = useMemo(() => MODELS.filter((m) => OFFERS.some((o) => o.model.id === m.id && o.status === 'active')), []);
  const [modelId, setModelId] = useState<number>(modelsWithOffers[0]?.id ?? 0);
  const [scenarioKey, setScenarioKey] = useState(DEFAULT_SCENARIO.key);
  const [inputTokensM, setInputTokensM] = useState(DEFAULT_SCENARIO.inputTokensM);
  const [outputTokensM, setOutputTokensM] = useState(DEFAULT_SCENARIO.outputTokensM);
  const [cacheRatio, setCacheRatio] = useState(DEFAULT_SCENARIO.cacheRatio);
  const [batchRatio, setBatchRatio] = useState(DEFAULT_SCENARIO.batchRatio);
  const [peakShare, setPeakShare] = useState(DEFAULT_SCENARIO.peakShare);
  const [wCost, setWCost] = useState(DEFAULT_W_COST);
  const [orgTypes, setOrgTypes] = useState<Set<OrgType>>(new Set());
  const [expanded, setExpanded] = useState<number | null>(null);

  const scenario = SCENARIOS.find((s) => s.key === scenarioKey)!;
  const applyScenario = (key: string) => {
    const s = SCENARIOS.find((x) => x.key === key)!;
    setScenarioKey(key);
    setInputTokensM(s.inputTokensM);
    setOutputTokensM(s.outputTokensM);
    setCacheRatio(s.cacheRatio);
    setBatchRatio(s.batchRatio);
    setPeakShare(s.peakShare);
  };

  const candidates = useMemo(
    () => OFFERS.filter((o) => o.status === 'active' && o.model.id === modelId && (!orgTypes.size || orgTypes.has(o.provider.type))),
    [modelId, orgTypes],
  );

  const scored = useMemo(
    () => scoreOffers(candidates, scenario, Number(inputTokensM) || 0, Number(outputTokensM) || 0, wCost / 100, { cacheRatio: cacheRatio / 100, batchRatio: batchRatio / 100, peakShare: peakShare / 100 }),
    [candidates, scenario, inputTokensM, outputTokensM, wCost, cacheRatio, batchRatio, peakShare],
  );

  const toggleType = (t: OrgType) =>
    setOrgTypes((s) => {
      const n = new Set(s);
      if (n.has(t)) n.delete(t);
      else n.add(t);
      return n;
    });

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">场景性价比计算器</h1>
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        {/* 输入 */}
        <Card className="space-y-3 self-start">
          <SectionTitle>场景与用量</SectionTitle>
          <label className="block text-sm">
            <span className="text-muted">模型</span>
            <select className="field mt-1 w-full" value={modelId} onChange={(e) => setModelId(Number(e.target.value))}>
              {modelsWithOffers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.display_name}（{m.active_offers} 条报价）
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="text-muted">场景预设（会覆盖下方默认用量）</span>
            <select className="field mt-1 w-full" value={scenarioKey} onChange={(e) => applyScenario(e.target.value)}>
              {SCENARIOS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label} — {s.description}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <NumField label="月输入（百万 tokens）" value={inputTokensM} onChange={setInputTokensM} />
            <NumField label="月输出（百万 tokens）" value={outputTokensM} onChange={setOutputTokensM} />
          </div>
          <RangeField label="缓存命中率" value={cacheRatio} onChange={setCacheRatio} />
          <RangeField label="Batch 占比" value={batchRatio} onChange={setBatchRatio} />
          <RangeField label="高峰时段占比" value={peakShare} onChange={setPeakShare} />
          <div className="border-t border-line pt-3 text-sm">
            <div className="mb-1 flex justify-between">
              <span className="text-muted">权重：成本 vs 能力</span>
              <span className="num">
                {Math.round(wCost)} / {Math.round(100 - wCost)}
              </span>
            </div>
            <input type="range" min={0} max={100} step={5} value={wCost} onChange={(e) => setWCost(Number(e.target.value))} className="w-full" />
            <p className="mt-1 text-xs text-muted">默认 {DEFAULT_W_COST * 100} / {Math.round((1 - DEFAULT_W_COST) * 100)}，拖动即时重算</p>
          </div>
          <div className="border-t border-line pt-3 text-sm">
            <div className="mb-1 text-muted">供应商类型</div>
            <div className="flex flex-wrap gap-1.5">
              {ORG_TYPE_ORDER.map((t) => (
                <button key={t} type="button" onClick={() => toggleType(t)} className={`rounded-full border px-2.5 py-0.5 text-[13px] ${orgTypes.has(t) ? 'border-accent bg-accent text-white' : 'border-line bg-white hover:border-accent'}`}>
                  {ORG_TYPE_LABELS[t]}
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted">不选 = 全部类型</p>
          </div>
        </Card>

        {/* 输出 */}
        <div className="space-y-4">
          <Card>
            <SectionTitle>
              在你的权重下更匹配的报价（{scored.length} 个候选，按性价比分排序）
            </SectionTitle>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-[13px]">
                <thead className="border-b border-line text-left text-xs text-muted">
                  <tr>
                    <th className="px-2 py-1.5 font-medium">#</th>
                    <th className="px-2 py-1.5 font-medium">供应商</th>
                    <th className="num px-2 py-1.5 text-right font-medium">有效输入价</th>
                    <th className="num px-2 py-1.5 text-right font-medium">有效输出价</th>
                    <th className="num px-2 py-1.5 text-right font-medium">月成本</th>
                    <th className="num px-2 py-1.5 text-right font-medium">成本分位</th>
                    <th className="num px-2 py-1.5 text-right font-medium">能力分</th>
                    <th className="num px-2 py-1.5 text-right font-medium">性价比分</th>
                    <th className="px-2 py-1.5" />
                  </tr>
                </thead>
                <tbody>
                  {scored.map((s, i) => {
                    const open = expanded === s.offer.id;
                    return (
                      <tr key={s.offer.id} className={`border-b border-line/60 align-top ${open ? 'bg-blue-50/40' : 'hover:bg-blue-50/30'}`}>
                        <td className="px-2 py-2">{i + 1}</td>
                        <td className="px-2 py-2">
                          <div className="flex items-center gap-1.5">
                            <OfferLink slug={s.offer.slug}>{s.offer.provider.name}</OfferLink>
                            <OrgTypeTag type={s.offer.provider.type} />
                          </div>
                          <div className="text-[11px] text-muted">
                            {s.offer.model.display_name}
                            {s.cost.basis && ` · ${s.cost.rulesUsed.map((r) => r.billing_mode).join(' + ')}`}
                          </div>
                        </td>
                        <td className="num px-2 py-2 text-right">{s.cost.effInputMicro == null ? <NullText /> : `¥${(s.cost.effInputMicro / 1e6).toFixed(3)}`}</td>
                        <td className="num px-2 py-2 text-right">{s.cost.effOutputMicro == null ? <NullText /> : `¥${(s.cost.effOutputMicro / 1e6).toFixed(3)}`}</td>
                        <td className="num px-2 py-2 text-right font-medium">{fmtMoney(s.cost.monthlyCost)}</td>
                        <td className="num px-2 py-2 text-right">{s.costPct == null ? <NullText /> : `${Math.round(s.costPct * 100)}`}</td>
                        <td className="num px-2 py-2 text-right">{s.cap.score == null ? <NullText /> : s.cap.score.toFixed(0)}</td>
                        <td className="num px-2 py-2 text-right font-medium">{s.value == null ? <NullText /> : s.value.toFixed(1)}</td>
                        <td className="px-2 py-2 text-right">
                          <button type="button" className="text-xs text-accent hover:underline" onClick={() => setExpanded(open ? null : s.offer.id)}>
                            {open ? '收起' : '展开分项'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {scored.length === 0 && (
                    <tr>
                      <td colSpan={9} className="px-4 py-6 text-center text-muted">
                        该模型暂无候选报价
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
                return <Breakdown wCost={wCost / 100} s={s} />;
              })()}
          </Card>

          <Card>
            <SectionTitle>公式（全部可见）</SectionTitle>
            <ol className="list-decimal space-y-1 pl-5 text-xs leading-5 text-ink">
              <li>
                有效输入价 = 输入价 × (1 − 缓存命中率 {cacheRatio}%) + 缓存命中价 × {cacheRatio}%；Batch 占比 {batchRatio}% 的部分取 min(有效输入价, Batch 输入价)（二者不可叠加，UI 会提示）；峰谷按高峰占比 {peakShare}% 加权倍率。
              </li>
              <li>
                月成本 = 有效输入价 × 月输入 {inputTokensM}M + 有效输出价 × 月输出 {outputTokensM}M（USD 报价按汇率折算为 CNY）。
              </li>
              <li>
                成本分位 = 候选集合内百分位（越便宜越高）。能力分 = {CAP_COMPONENTS.map((c) => `${c.label} ${(c.weight * 100).toFixed(0)}%`).join('、')} 各分项在候选集合内百分位归一化后加权；未核实字段不参与并重新归一化，不把未知当最差。
              </li>
              <li>
                性价比分 = 成本分位 × {Math.round(wCost)}% + 能力分位 × {Math.round(100 - wCost)}%，× 100。只在当前候选集合内比较，不输出"总冠军"。
              </li>
            </ol>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Breakdown({ s, wCost }: { s: ReturnType<typeof scoreOffers>[number]; wCost: number }) {
  return (
    <div className="mt-3 grid gap-3 rounded-lg border border-line bg-gray-50/60 p-3 text-xs sm:grid-cols-3">
      <div>
        <div className="mb-1 font-medium">成本构成</div>
        <ul className="space-y-0.5">
          {s.cost.notes.length === 0 && <li>无额外折算</li>}
          {s.cost.notes.map((n) => (
            <li key={n}>· {n}</li>
          ))}
          <li>
            · 使用缓存：{s.cost.usedCache ? '是' : '否'}；峰谷：{s.cost.usedPeak ? '是' : '否'}；Batch：{s.cost.usedBatch ? '是' : '否'}
          </li>
          <li>
            · 输入部分 {fmtMoney(s.cost.inputCost)} + 输出部分 {fmtMoney(s.cost.outputCost)}
          </li>
        </ul>
        <div className="mt-2">
          基于 <strong>{s.cost.verifiedCount}</strong> 条已核实报价{ s.cost.lastVerified ? <>，最后核实 {fmtDate(s.cost.lastVerified)}</> : ''}
        </div>
      </div>
      <div>
        <div className="mb-1 font-medium">能力分分项（候选集内分位）</div>
        <ul className="space-y-0.5">
          {s.cap.parts.map((p) => (
            <li key={p.key}>
              {p.label}：{p.raw} → {p.pct == null ? <span className="text-rose-600">未计入</span> : `${(p.pct * 100).toFixed(0)} 分位`}（权重 {(p.weight * 100).toFixed(0)}%）
            </li>
          ))}
        </ul>
        {s.cap.excluded.length > 0 && <div className="mt-1 text-rose-600">因 {s.cap.excluded.join('、')} 字段未核实，该项未计入</div>}
      </div>
      <div>
        <div className="mb-1 font-medium">合成分</div>
        <div>成本分位：{s.costPct == null ? NA : `${(s.costPct * 100).toFixed(0)}`} × {Math.round(wCost * 100)}%</div>
        <div>能力分位：{s.cap.score == null ? NA : `${(s.cap.score).toFixed(0)}`} × {Math.round((1 - wCost) * 100)}%</div>
        <div className="mt-1 font-medium">性价比分：{s.value == null ? NA : s.value.toFixed(1)}</div>
        <div className="mt-2 text-muted">订阅 / 套餐类规则无法按 token 估算，未纳入月成本；详情页有单独说明。</div>
      </div>
    </div>
  );
}

function NumField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <span className="text-xs text-muted">{label}</span>
      <input type="number" min={0} step={10} className="field num mt-1 w-full" value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function RangeField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="block text-sm">
      <span className="flex justify-between">
        <span className="text-muted">{label}</span>
        <span className="num">{value}%</span>
      </span>
      <input type="range" min={0} max={100} step={5} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full" />
    </label>
  );
}
