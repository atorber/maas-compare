'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { ModelIndexItem, Offer, PricingRule } from '@/lib/data';
import { DEPLOYMENT_LABELS, fmtContext, fmtInt, fmtPercent, MODE_LABELS } from '@/lib/format';
import { DEFAULT_SCENARIO, effectivePrices, toCnyMicro } from '@/lib/pricing';
import { CnyPrice, PriceValue } from './Money';
import { IconArrowLeft, IconCompare, IconNorthEast } from './icons';
import { NullText, OfferLink, OrgTypeTag, ProviderLink, SourceLink } from './ui';

const STATUS = { active: '在售', stale: '待核实', deprecated: '已下线' } as const;
const STATUS_ORDER = { active: 0, stale: 1, deprecated: 2 } as const;
const MODALITIES: Record<string, string> = { text: '文本', image: '图像', audio: '音频', video: '视频' };
const MAX_PICK = 4; // 与 ComparePage 的差异对比上限一致。
const UNIT = '百万 tokens';
const hasVerifiedSla = (offer: Offer) => offer.service_attributes?.sla_percent_micro != null
  && Boolean(offer.service_attributes.verified_at && offer.service_attributes.source);
const FILTERS = [
  { key: 'direct', label: '国内直连', matches: (offer: Offer) => offer.direct_connect_cn === 1 },
  { key: 'invoice', label: '可开票', matches: (offer: Offer) => offer.invoice_support === 1 },
  { key: 'sla', label: '已核实 SLA', matches: hasVerifiedSla },
] as const;
type Filter = (typeof FILTERS)[number]['key'];

function isOfficial(rule: PricingRule) {
  return rule.source.source_type === 'official_pricing' || rule.source.source_type === 'official_docs';
}

function getSummary(offers: Offer[]) {
  let lowestEffective: { offer: Offer; micro: number } | null = null;
  let lowestInput: { offer: Offer; rule: PricingRule; cnyMicro: number } | null = null;
  const effective = new Map<number, number>();

  for (const offer of offers) {
    if (offer.status !== 'active') continue;
    const result = effectivePrices(offer, DEFAULT_SCENARIO);
    // 缺少任一边价格时不重新分配权重，以免部分报价被误认为同口径的完整估价。
    if (result.effInputMicro != null && result.effOutputMicro != null) {
      const micro = result.effInputMicro * DEFAULT_SCENARIO.inputWeight + result.effOutputMicro * DEFAULT_SCENARIO.outputWeight;
      effective.set(offer.id, micro);
      if (offer.provider.type !== 'third_party_relay' && result.rulesUsed.every(isOfficial) && (!lowestEffective || micro < lowestEffective.micro)) {
        lowestEffective = { offer, micro };
      }
    }

    for (const rule of offer.pricing_rules) {
      if (rule.billing_mode !== 'on_demand' || rule.output_price_micro == null) continue;
      const cnyMicro = toCnyMicro(rule.input_price_micro, rule);
      if (cnyMicro != null && (!lowestInput || cnyMicro < lowestInput.cnyMicro)) {
        lowestInput = { offer, rule, cnyMicro };
      }
    }
  }
  return { lowestEffective, lowestInput, effective };
}

function Tier({ rule }: { rule: PricingRule }) {
  const { tier_min_tokens: min, tier_max_tokens: max } = rule;
  if (min == null && max == null) return null;
  return (
    <span className="block whitespace-nowrap text-label-md text-muted">
      {min == null ? `≤ ${fmtInt(max)}` : max == null ? `≥ ${fmtInt(min)}` : `${fmtInt(min)}–${fmtInt(max)}`} tokens
    </span>
  );
}

function ServiceSummary({ offer }: { offer: Offer }) {
  const service = offer.service_attributes;
  return (
    <div className="flex flex-col items-start gap-gutter-xs whitespace-nowrap text-label-md text-muted">
      {service?.sla_percent_micro != null && hasVerifiedSla(offer) ? (
        <span className="badge badge-success" title={service.sla_scope_note ?? undefined}>SLA {fmtPercent(service.sla_percent_micro, 2)}</span>
      ) : <span>SLA 未核实</span>}
      <span>{offer.direct_connect_cn == null ? '直连未核实' : offer.direct_connect_cn ? '国内直连' : '不支持直连'}</span>
      <span>{offer.invoice_support == null ? '开票未核实' : offer.invoice_support ? '可开票' : '不可开票'}</span>
      {service?.source && <SourceLink url={service.source.url} publisher="服务来源" />}
    </div>
  );
}

function MetricSource({ offer }: { offer: Offer }) {
  return <OfferLink slug={offer.slug} className="text-label-md">{offer.provider.name} <IconNorthEast className="align-middle" /></OfferLink>;
}

export function ModelDetail({ model, offers }: { model: ModelIndexItem; offers: Offer[] }) {
  const [filters, setFilters] = useState<Set<Filter>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const { lowestEffective, lowestInput, effective } = useMemo(() => getSummary(offers), [offers]);
  const ordered = [...offers].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]
    || (effective.get(a.id) ?? Infinity) - (effective.get(b.id) ?? Infinity)
    || a.provider.name.localeCompare(b.provider.name, 'zh-CN'));
  const providerCount = new Set(offers.map((offer) => offer.provider.id)).size;
  const activeCount = new Set(offers.filter((offer) => offer.status === 'active').map((offer) => offer.provider.id)).size;

  const groups = new Map<number, Offer[]>();
  let visibleCount = 0;
  let hiddenSelections = selected.size;
  for (const offer of ordered) {
    if (!FILTERS.every(({ key, matches }) => !filters.has(key) || matches(offer))) continue;
    visibleCount++;
    if (selected.has(offer.slug)) hiddenSelections--;
    const group = groups.get(offer.provider.id);
    if (group) group.push(offer);
    else groups.set(offer.provider.id, [offer]);
  }

  function toggleFilter(key: Filter) {
    setFilters((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleSelection(slug: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(slug)) next.delete(slug);
      else if (next.size < MAX_PICK) next.add(slug);
      return next;
    });
  }

  const comparisonHref = `/compare/?compare=${[...selected].map((slug) => encodeURIComponent(slug)).join(',')}`;
  const percent = (weight: number) => `${Math.round(weight * 100)}%`;

  return (
    <div className="flex min-w-0 flex-col gap-gutter-md">
      <Link href="/models/" className="inline-flex w-fit items-center gap-gutter-xs text-label-md font-medium text-primary hover:underline">
        <IconArrowLeft /> 返回模型目录
      </Link>

      <header className="card grid gap-gutter-lg p-gutter-md sm:p-gutter-lg lg:grid-cols-[7fr_5fr] lg:items-center">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-gutter-md gap-y-gutter-xs">
            <h1 className="min-w-0 [overflow-wrap:anywhere] font-headline text-headline-lg font-semibold text-ink">{model.display_name}</h1>
            <span className={`badge ${activeCount > 0 ? 'badge-success' : 'badge-neutral'}`}>{activeCount > 0 ? `${activeCount} 家在售供应商` : '暂无在售供应商'}</span>
          </div>
          <p className="mt-gutter-xs [overflow-wrap:anywhere] font-mono text-mono-sm text-muted">{model.canonical_id}</p>
          <div className="mt-gutter-md flex flex-wrap items-center gap-gutter-sm">
            <span className="badge badge-neutral">上下文 {fmtContext(model.context_window)}{model.context_window == null ? '' : ' tokens'}</span>
            <span className="badge badge-neutral">模态 {model.modalities.length ? model.modalities.map((modality) => MODALITIES[modality] ?? modality).join(' / ') : '未核实'}</span>
          </div>
          <div className="mt-gutter-md flex flex-wrap items-center gap-x-gutter-md gap-y-gutter-sm text-label-md text-muted">
            <span>共收录 {providerCount} 家 · {offers.length} 条报价</span>
            {activeCount > 0 && <Link href={`/compare/?model=${encodeURIComponent(model.canonical_id)}`} className="font-medium text-primary hover:underline">进入 Token 市场比价 →</Link>}
          </div>
        </div>

        <div className="min-w-0">
          <dl aria-label="在售报价摘要" className="grid gap-gutter-sm sm:grid-cols-2">
            <div className="min-w-0 rounded border border-primary/20 bg-primary/5 p-gutter-md">
              <dt className="text-label-md font-medium text-primary">官方最低有效单价</dt>
              <dd className="mt-gutter-xs font-mono text-title-md font-semibold text-primary">
                {lowestEffective ? <CnyPrice micro={lowestEffective.micro} digits={6} /> : <NullText>暂无可估算报价</NullText>}
              </dd>
              <dd className="mt-gutter-xs text-label-md text-muted">{lowestEffective ? <><MetricSource offer={lowestEffective.offer} /> · 默认场景</> : '仅比较有官方来源的在售报价'}</dd>
            </div>
            <div className="min-w-0 rounded border border-line bg-surface-low p-gutter-md">
              <dt className="text-label-md font-medium text-muted">最低按量输入 / 同档输出</dt>
              <dd className="mt-gutter-xs font-mono text-title-md font-semibold text-ink">
                {lowestInput ? <><PriceValue micro={lowestInput.rule.input_price_micro} rule={lowestInput.rule} digits={6} /> / <PriceValue micro={lowestInput.rule.output_price_micro} rule={lowestInput.rule} digits={6} /></> : <NullText>暂无完整按量报价</NullText>}
              </dd>
              <dd className="mt-gutter-xs text-label-md text-muted">{lowestInput ? <><MetricSource offer={lowestInput.offer} /> · 按输入价取最低</> : '输入和输出必须来自同一条规则'}</dd>
            </div>
          </dl>
          {(lowestEffective || lowestInput) && <p className="mt-gutter-sm text-label-md text-muted">以上单价按每{UNIT}计，最低价按人民币口径比较。</p>}
        </div>
      </header>

      {offers.length === 0 && (
        <p role="status" className="rounded border border-line bg-surface-lowest p-gutter-md text-body-sm text-muted">
          本站尚未收录该模型的任何报价，因此它默认不出现在模型目录和词元市场中。
        </p>
      )}

      <section aria-labelledby="model-suppliers" className="flex min-w-0 flex-col gap-gutter-md">
        <div>
          <h2 id="model-suppliers" className="font-headline text-title-md font-semibold text-ink">供应商报价</h2>
          <p className="mt-gutter-xs text-body-sm text-muted">
            单价按每{UNIT}展示，币种可在顶部切换。已下线及待核实报价仅供查阅。
          </p>
          <p id="model-price-method" className="text-body-sm text-muted">
            有效单价是「{DEFAULT_SCENARIO.label}」场景的估算：输入 {percent(DEFAULT_SCENARIO.inputWeight)} + 输出 {percent(DEFAULT_SCENARIO.outputWeight)}，缓存命中 {percent(DEFAULT_SCENARIO.cacheRatio)}、高峰用量 {percent(DEFAULT_SCENARIO.peakShare)}、Batch {percent(DEFAULT_SCENARIO.batchRatio)}。仅按量或峰谷规则有完整输入与输出价时估算，未核实的缓存价不计折扣，不折算阶梯或订阅套餐。
          </p>
        </div>

        <div className="card flex flex-wrap items-center justify-between gap-gutter-sm px-gutter-md py-gutter-sm">
          <div role="group" aria-label="筛选供应商报价" className="flex flex-wrap items-center gap-gutter-sm">
            <button type="button" className={`chip min-h-8 ${filters.size === 0 ? 'chip-on hover:bg-primary-container hover:text-on-primary' : ''}`} aria-pressed={filters.size === 0} onClick={() => setFilters(new Set())}>全部</button>
            {FILTERS.map(({ key, label }) => (
              <button key={key} type="button" className={`chip min-h-8 ${filters.has(key) ? 'chip-on hover:bg-primary-container hover:text-on-primary' : ''}`} aria-pressed={filters.has(key)} onClick={() => toggleFilter(key)}>{label}</button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <span aria-live="polite" className="text-label-md text-muted">已选 {selected.size} / {MAX_PICK} 条{hiddenSelections > 0 ? `（${hiddenSelections} 条未在当前筛选显示）` : ''}</span>
            {selected.size > 0 && <button type="button" className="btn btn-ghost min-h-8" onClick={() => setSelected(new Set())}>清空</button>}
            {selected.size >= 2 ? (
              <Link href={comparisonHref} className="btn btn-primary min-h-8"><IconCompare /> 对比所选</Link>
            ) : (
              <button type="button" className="btn btn-primary min-h-8" disabled title="请选择至少两条在售报价"><IconCompare /> 对比所选</button>
            )}
          </div>
        </div>

        {visibleCount > 0 ? (
          <>
            <p aria-live="polite" className="text-label-md text-muted">
              显示 {groups.size} 家供应商 · {visibleCount} 条报价。供应商按其在售报价的最低有效单价排列，可勾选 2–{MAX_PICK} 条在售报价对比。<span className="lg:hidden">表格可横向滑动。</span>
            </p>
            <div className="card overflow-x-auto focus-visible:outline-2 focus-visible:outline-primary" tabIndex={0} role="region" aria-labelledby="model-suppliers">
              <table className="w-full min-w-[970px] border-collapse text-left text-body-sm" aria-describedby="model-price-method">
                <thead className="bg-surface-low text-label-md text-muted">
                  <tr>
                    <th scope="col" className="td text-center">对比</th>
                    <th scope="col" className="td">供应商 / 报价</th>
                    <th scope="col" className="td whitespace-nowrap text-right">有效单价</th>
                    <th scope="col" className="td whitespace-nowrap text-right">输入</th>
                    <th scope="col" className="td whitespace-nowrap text-right">输出</th>
                    <th scope="col" className="td whitespace-nowrap text-right">缓存命中</th>
                    <th scope="col" className="td whitespace-nowrap">计费方式</th>
                    <th scope="col" className="td whitespace-nowrap">SLA · 合规</th>
                    <th scope="col" className="td whitespace-nowrap text-right">核实与来源</th>
                  </tr>
                </thead>
                {[...groups.values()].map((group) => {
                  const { provider } = group[0];
                  return (
                    <tbody key={provider.id} className="border-t border-line">
                      {group.flatMap((offer, offerIndex) => {
                        const rules = offer.pricing_rules.length ? offer.pricing_rules : [null];
                        const picked = selected.has(offer.slug);
                        const price = effective.get(offer.id);
                        return rules.map((rule, ruleIndex) => (
                          <tr key={rule?.seed_key ?? offer.seed_key} className={`${picked ? 'bg-primary/5' : ''} ${offerIndex > 0 && ruleIndex === 0 ? 'border-t border-line' : ruleIndex > 0 ? 'border-t border-line/35' : ''}`}>
                            {ruleIndex === 0 && (
                              <>
                                <td rowSpan={rules.length} className="px-gutter-md py-gutter-sm text-center align-top">
                                  {offer.status === 'active' ? (
                                    <input type="checkbox" aria-label={`比较 ${provider.name} ${offer.provider_model_id ?? offer.slug}`} checked={picked} disabled={!picked && selected.size >= MAX_PICK} onChange={() => toggleSelection(offer.slug)} className="size-4 cursor-pointer disabled:cursor-not-allowed" />
                                  ) : <NullText title="仅在售报价可参与对比">—</NullText>}
                                </td>
                                <th scope="row" rowSpan={rules.length} className="min-w-40 px-gutter-md py-gutter-sm align-top font-medium">
                                  <div className="flex flex-wrap items-center gap-gutter-xs">
                                    <ProviderLink seedKey={provider.seed_key}>{provider.name}</ProviderLink>
                                    <OrgTypeTag type={provider.type} />
                                  </div>
                                  <div className="mt-gutter-xs [overflow-wrap:anywhere] font-mono text-mono-sm">
                                    <OfferLink slug={offer.slug}>{offer.provider_model_id ?? '报价详情'}</OfferLink>
                                  </div>
                                  <div className="mt-gutter-xs flex flex-wrap items-center gap-gutter-xs text-label-md text-muted">
                                    <span className={`badge ${offer.status === 'active' ? 'badge-success' : offer.status === 'stale' ? 'badge-warning' : 'badge-neutral'}`}>{STATUS[offer.status]}</span>
                                    {DEPLOYMENT_LABELS[offer.deployment]}
                                  </div>
                                </th>
                                <td rowSpan={rules.length} className="whitespace-nowrap px-gutter-md py-gutter-sm text-right align-top font-mono text-mono-sm font-semibold tabular-nums text-primary">
                                  {price != null ? <CnyPrice micro={price} digits={6} /> : <NullText title="没有可用于默认场景的在售报价">—</NullText>}
                                </td>
                              </>
                            )}
                            <td className="td whitespace-nowrap text-right font-mono text-mono-sm tabular-nums"><PriceValue micro={rule?.billing_mode === 'batch' ? rule.batch_input_micro ?? rule.input_price_micro : rule?.input_price_micro} rule={rule} digits={6} /></td>
                            <td className="td whitespace-nowrap text-right font-mono text-mono-sm tabular-nums"><PriceValue micro={rule?.billing_mode === 'batch' ? rule.batch_output_micro ?? rule.output_price_micro : rule?.output_price_micro} rule={rule} digits={6} /></td>
                            <td className="td whitespace-nowrap text-right font-mono text-mono-sm tabular-nums"><PriceValue micro={rule?.cache_hit_input_micro} rule={rule} digits={6} /></td>
                            <td className="td whitespace-nowrap">{rule ? <>{MODE_LABELS[rule.billing_mode]}<Tier rule={rule} /></> : <NullText />}</td>
                            {ruleIndex === 0 && <td rowSpan={rules.length} className="px-gutter-md py-gutter-sm align-top"><ServiceSummary offer={offer} /></td>}
                            <td className="td whitespace-nowrap text-right">
                              {rule ? <SourceLink url={rule.source.url} publisher={rule.source.publisher} verifiedAt={rule.verified_at} verifiedBy={rule.verified_by} stacked /> : <NullText />}
                            </td>
                          </tr>
                        ));
                      })}
                    </tbody>
                  );
                })}
              </table>
            </div>
          </>
        ) : (
          <div className="card flex flex-wrap items-center justify-between gap-gutter-sm p-gutter-lg text-body-sm" aria-live="polite">
            <p>{offers.length ? '没有报价符合当前筛选条件。' : '本站暂未收录该模型的供应商报价。'}</p>
            {filters.size > 0 && <button type="button" className="btn btn-secondary" onClick={() => setFilters(new Set())}>清除筛选</button>}
          </div>
        )}
      </section>
    </div>
  );
}
