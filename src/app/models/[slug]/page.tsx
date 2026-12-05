import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PriceValue } from '@/components/Money';
import { NullText, OfferLink, OrgTypeTag, ProviderLink, SourceLink } from '@/components/ui';
import { MODELS, offersByModel, type Offer, type PricingRule } from '@/lib/data';
import { DEPLOYMENT_LABELS, fmtContext, fmtInt, MODE_LABELS } from '@/lib/format';

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return MODELS.map((model) => ({ slug: model.canonical_id }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const model = MODELS.find((item) => item.canonical_id === slug);
  return model ? { title: `${model.display_name} 供应商报价 - MaaS 比价` } : {};
}

const STATUS = { active: '在售', stale: '待核实', deprecated: '已下线' } as const;
const STATUS_ORDER = { active: 0, stale: 1, deprecated: 2 } as const;

function Tier({ rule }: { rule: PricingRule }) {
  const { tier_min_tokens: min, tier_max_tokens: max } = rule;
  if (min == null && max == null) return null;
  return (
    <span className="block whitespace-nowrap text-label-md text-on-surface-variant">
      {min == null ? `≤ ${fmtInt(max)}` : max == null ? `≥ ${fmtInt(min)}` : `${fmtInt(min)}–${fmtInt(max)}`} tokens
    </span>
  );
}

export default async function ModelPage({ params }: Props) {
  const { slug } = await params;
  const model = MODELS.find((item) => item.canonical_id === slug);
  if (!model) notFound();

  const offers = offersByModel(model.id).sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.provider.name.localeCompare(b.provider.name, 'zh-CN'));
  const groups = new Map<number, Offer[]>();
  for (const offer of offers) {
    const group = groups.get(offer.provider.id);
    if (group) group.push(offer);
    else groups.set(offer.provider.id, [offer]);
  }
  const activeCount = new Set(offers.filter((offer) => offer.status === 'active').map((offer) => offer.provider.id)).size;

  return (
    <div className="flex flex-col gap-gutter-lg">
      <header className="rounded border border-line bg-surface-lowest p-gutter-lg">
        <Link href="/models/" className="text-label-md text-primary hover:underline">← 返回模型目录</Link>
        <div className="mt-gutter-sm flex flex-wrap items-end justify-between gap-gutter-md">
          <div>
            <h1 className="font-headline text-headline-lg text-ink">{model.display_name}</h1>
            <p className="break-words font-mono text-mono-sm text-on-surface-variant">{model.canonical_id}</p>
            <p className="mt-gutter-sm text-body-sm text-on-surface-variant">
              上下文 {fmtContext(model.context_window)}{model.modalities.includes('image') ? ' · 支持图像' : ''} · {activeCount} 家在售 / {groups.size} 家收录供应商
            </p>
          </div>
          {activeCount > 0 && <Link href={`/compare/?model=${encodeURIComponent(model.canonical_id)}`} className="btn btn-secondary">进入Token市场比价</Link>}
        </div>
      </header>

      <section aria-labelledby="model-suppliers" className="flex flex-col gap-gutter-md">
        <div>
          <h2 id="model-suppliers" className="font-headline text-title-md text-ink">供应商报价</h2>
          <p className="text-body-sm text-on-surface-variant">单价按每百万 tokens 展示，币种可在顶部切换。已下线及待核实报价仅供查阅。</p>
        </div>
        {groups.size ? (
          <div className="overflow-x-auto rounded border border-line bg-surface-lowest" tabIndex={0} role="region" aria-labelledby="model-suppliers">
            <table className="w-full min-w-[780px] border-collapse text-left text-body-sm">
              <thead className="bg-surface-low text-label-md text-on-surface-variant">
                <tr>
                  <th scope="col" className="td">供应商</th>
                  <th scope="col" className="td">报价 / 状态</th>
                  <th scope="col" className="td">计费方式</th>
                  <th scope="col" className="td text-right">输入</th>
                  <th scope="col" className="td text-right">输出</th>
                  <th scope="col" className="td text-right">缓存命中</th>
                  <th scope="col" className="td text-right">核实与来源</th>
                </tr>
              </thead>
              {[...groups.values()].map((group) => {
                const { provider } = group[0];
                const rowCount = group.reduce((sum, offer) => sum + Math.max(1, offer.pricing_rules.length), 0);
                return (
                  <tbody key={provider.id} className="border-t border-line">
                    {group.flatMap((offer, offerIndex) => {
                      const rules = offer.pricing_rules.length ? offer.pricing_rules : [null];
                      return rules.map((rule, ruleIndex) => (
                        <tr key={rule?.seed_key ?? offer.seed_key} className={offerIndex > 0 && ruleIndex === 0 ? 'border-t border-line' : undefined}>
                          {offerIndex === 0 && ruleIndex === 0 && (
                            <th scope="rowgroup" rowSpan={rowCount} className="px-gutter-md py-gutter-sm align-top font-medium">
                              <div><ProviderLink seedKey={provider.seed_key}>{provider.name}</ProviderLink></div>
                              <OrgTypeTag type={provider.type} />
                            </th>
                          )}
                          {ruleIndex === 0 && (
                            <td rowSpan={rules.length} className="px-gutter-md py-gutter-sm align-top">
                              <OfferLink slug={offer.slug}>{offer.provider_model_id ?? '报价详情'}</OfferLink>
                              <div className="mt-gutter-xs flex flex-wrap items-center gap-gutter-xs">
                                <span className={`badge ${offer.status === 'active' ? 'badge-success' : 'badge-neutral'}`}>{STATUS[offer.status]}</span>
                                <span className="text-label-md text-on-surface-variant">{DEPLOYMENT_LABELS[offer.deployment]}</span>
                              </div>
                            </td>
                          )}
                          <td className="td whitespace-nowrap">{rule ? <>{MODE_LABELS[rule.billing_mode]}<Tier rule={rule} /></> : <NullText />}</td>
                          <td className="td whitespace-nowrap text-right tabular-nums"><PriceValue micro={rule?.billing_mode === 'batch' ? rule.batch_input_micro ?? rule.input_price_micro : rule?.input_price_micro} rule={rule} digits={6} /></td>
                          <td className="td whitespace-nowrap text-right tabular-nums"><PriceValue micro={rule?.billing_mode === 'batch' ? rule.batch_output_micro ?? rule.output_price_micro : rule?.output_price_micro} rule={rule} digits={6} /></td>
                          <td className="td whitespace-nowrap text-right tabular-nums"><PriceValue micro={rule?.cache_hit_input_micro} rule={rule} digits={6} /></td>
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
        ) : <p className="rounded border border-line bg-surface-lowest p-gutter-lg text-body-sm">本站暂未收录该模型的供应商报价。</p>}
      </section>
    </div>
  );
}
