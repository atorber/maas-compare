import Link from 'next/link';
import type { Offer, PricingRule } from '@/lib/data';
import { FIELD_LABELS, fmtDate, fmtDateTime, fmtFieldValue, fmtMult, fmtPercent, fmtInt, MODE_LABELS, OFFPEAK_PRICE_FIELDS, PRICE_FIELDS, MICRO, NA } from '@/lib/format';
import { effectivePrices, DEFAULT_SCENARIO } from '@/lib/pricing';
import { Card, NullText, OfferLink, OrgTypeTag, ProviderLink, RelayWarning, SectionTitle, SourceLink, VerifiedBadge } from './ui';
import { CnyPrice, PriceValue } from './Money';
import { CHANGES, OFFERS } from '@/lib/data';
import { IconNorthEast, IconVerified, IconWarning } from './icons';

const DEPLOYMENT_LABEL = { public_api: '公有 API', hybrid: '混合部署', private: '私有化部署' } as const;
const STATUS_LABEL = { active: '在售', deprecated: '已下线', stale: '待核实' } as const;

export function OfferDetail({ offer }: { offer: Offer }) {
  const sa = offer.service_attributes;
  const changes = CHANGES.filter((c) => c.offer_id === offer.id).sort((a, b) => b.detected_at.localeCompare(a.detected_at));
  const eff = effectivePrices(offer, DEFAULT_SCENARIO);
  const sources = [...new Map(offer.pricing_rules.map((r) => [r.source.id, r.source])).values()];
  const others = OFFERS.filter((o) => o.model.id === offer.model.id && o.id !== offer.id);
  return (
    <div className="flex flex-col gap-gutter-lg">
      <header className="flex flex-wrap items-start justify-between gap-gutter-md rounded border border-line bg-surface-lowest p-gutter-lg">
        <div className="flex flex-col gap-gutter-xs">
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <h1 className="font-headline text-headline-lg text-ink">{offer.provider.name}</h1>
            <OrgTypeTag type={offer.provider.type} />
            <span className={`badge ${offer.status === 'active' ? 'badge-success' : 'badge-neutral'}`}>{STATUS_LABEL[offer.status]}</span>
          </div>
          <p className="text-body-sm text-on-surface-variant">
            模型{' '}
            <Link href={`/models/${encodeURIComponent(offer.model.canonical_id)}/`} className="font-medium text-primary hover:underline">
              {offer.model.display_name}
            </Link>
            <span className="mx-gutter-xs">·</span>
            供应商模型 ID <code className="rounded bg-surface-container px-gutter-xs py-px font-mono text-mono-sm text-ink">{offer.provider_model_id ?? NA}</code>
            {offer.model.context_window && (
              <>
                <span className="mx-gutter-xs">·</span>
                上下文 <span className="num font-mono text-mono-sm">{fmtInt(offer.model.context_window)}</span>
              </>
            )}
          </p>
          <p className="text-label-md text-on-surface-variant">
            {DEPLOYMENT_LABEL[offer.deployment]} · 国内直连 {offer.direct_connect_cn == null ? NA : offer.direct_connect_cn ? '是' : '否'} · 可开票 {offer.invoice_support == null ? NA : offer.invoice_support ? '是' : '否'}
            {offer.data_retention ? ` · 数据留存：${offer.data_retention}` : ''}
          </p>
          {offer.provider.notes && <p className="max-w-2xl text-label-md text-on-surface-variant">{offer.provider.notes}</p>}
        </div>
        <div className="flex flex-col items-end gap-gutter-xs text-body-sm">
          {offer.provider.official_site && (
            <a href={offer.provider.official_site} target="_blank" rel="noopener noreferrer nofollow" className="btn btn-primary">
              前往官方：{offer.provider.name}
              <IconNorthEast className="text-body-md" />
            </a>
          )}
          <span className="text-label-md text-on-surface-variant">
            供应商主页 <ProviderLink seedKey={offer.provider.seed_key}>{offer.provider.name} 的模型与计费方式</ProviderLink>
          </span>
        </div>
      </header>

      {offer.provider.type === 'third_party_relay' && <RelayWarning name={offer.provider.name} />}

      {/* 有效价格摘要 */}
      <Card>
        <SectionTitle right={<span className="text-label-md text-muted">场景：{DEFAULT_SCENARIO.label}（缓存命中率 {DEFAULT_SCENARIO.cacheRatio * 100}%）</span>}>有效价格估算</SectionTitle>
        <div className="grid grid-cols-2 gap-gutter-md text-body-sm md:grid-cols-4">
          <div>
            <div className="text-label-md text-muted">有效输入价</div>
            <div className="num font-mono text-mono-md">
              <CnyPrice micro={eff.effInputMicro} digits={3} /> <span className="font-sans text-label-md text-muted">/ 百万 tokens</span>
            </div>
          </div>
          <div>
            <div className="text-label-md text-muted">有效输出价</div>
            <div className="num font-mono text-mono-md">
              <CnyPrice micro={eff.effOutputMicro} digits={3} /> <span className="font-sans text-label-md text-muted">/ 百万 tokens</span>
            </div>
          </div>
          <div>
            <div className="text-label-md text-muted">已用规则</div>
            <div>{eff.rulesUsed.map((r) => MODE_LABELS[r.billing_mode]).join(' + ') || '—'}</div>
          </div>
          <div>
            <div className="text-label-md text-muted">说明</div>
            <ul className="list-disc pl-4 text-label-md">
              {eff.notes.length === 0 && <li>无额外折算</li>}
              {eff.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </div>
        </div>
        <p className="mt-gutter-sm text-label-md text-muted">
          公式：有效输入价 = 输入价 × (1 − 缓存命中率) + 缓存命中价 × 缓存命中率；峰谷按时段占比加权倍率；Batch 与缓存互斥时取较低者。到{' '}
          <Link href="/calculator/" className="text-primary hover:underline">
            计算器
          </Link>{' '}
          调整场景。
        </p>
      </Card>

      <div className="grid gap-gutter-lg lg:grid-cols-3">
        <div className="flex flex-col gap-gutter-lg lg:col-span-2">
          {/* 价格卡：按计费模式分组 */}
          <Card>
            <div className="flex items-baseline justify-between gap-gutter-md">
              <SectionTitle>价格</SectionTitle>
              <span className="text-label-md text-on-surface-variant">{offer.pricing_rules.length} 条计价规则</span>
            </div>
            {offer.pricing_rules.length === 0 && <p className="text-body-sm text-muted">暂无已核实报价</p>}
            <div className="grid gap-gutter-md md:grid-cols-2">
              {offer.pricing_rules.map((rule) => (
                <RuleCard key={rule.id} rule={rule} />
              ))}
            </div>
          </Card>

          <Card>
            <SectionTitle>变更记录</SectionTitle>
            {changes.length === 0 && <p className="text-body-sm text-muted">暂无价格变更记录。首次观测作为基线，不生成变更事件。</p>}
            <ol className="relative ml-1 flex flex-col gap-gutter-md border-l border-line pl-gutter-md">
              {changes.map((c) => (
                <li key={c.id} className="text-body-sm">
                  <div className="num font-mono text-mono-sm text-muted">{fmtDateTime(c.detected_at)}</div>
                  <div>
                    <span className="font-medium text-ink">{FIELD_LABELS[c.field_changed] ?? c.field_changed}</span>：{fmtVal(c.field_changed, c.old_value)} → <span className="text-primary">{fmtVal(c.field_changed, c.new_value)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-gutter-sm text-label-md text-muted">
                    <span className={`badge ${c.review_status === 'auto_detected' ? 'badge-warning' : c.review_status === 'manually_confirmed' ? 'badge-success' : 'badge-neutral'}`}>
                      {c.review_status === 'auto_detected' ? '自动检测' : c.review_status === 'manually_confirmed' ? '人工确认' : '已否决'}
                    </span>
                    <SourceLink url={c.source_url} publisher={c.source_publisher} />
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="flex flex-col gap-gutter-lg">
          {/* 服务属性 */}
          <Card>
            <SectionTitle>服务属性</SectionTitle>
            {!sa ? (
              <p className="text-body-sm text-muted">服务属性未核实</p>
            ) : (
              <dl className="flex flex-col gap-gutter-sm text-body-sm">
                <Row k="SLA" v={sa.sla_percent_micro == null ? null : <span className="text-secondary">{fmtPercent(sa.sla_percent_micro, 2)}</span>} />
                {sa.sla_scope_note && <Row k="SLA 口径" v={<span className="text-label-md">{sa.sla_scope_note}</span>} />}
                <Row k="限流" v={sa.rate_limit_tpm == null && sa.rate_limit_rpm == null ? null : `${sa.rate_limit_tpm == null ? NA : fmtInt(sa.rate_limit_tpm) + ' TPM'} / ${sa.rate_limit_rpm == null ? NA : fmtInt(sa.rate_limit_rpm) + ' RPM'}`} />
                <Row k="P95 延迟" v={sa.p95_latency_ms == null ? null : `${sa.p95_latency_ms} ms`} />
                <Row k="私有化部署" v={sa.private_deployment == null ? NA : sa.private_deployment ? '支持' : '不支持'} />
                <Row k="审计日志" v={sa.audit_log == null ? NA : sa.audit_log ? '提供' : '不提供'} />
                <Row k="数据留存" v={offer.data_retention} />
                {sa.compliance_notes && <Row k="合规说明" v={<span className="text-label-md">{sa.compliance_notes}</span>} />}
                <div className="flex items-center gap-gutter-xs border-t border-line pt-gutter-sm text-label-md text-muted">
                  <IconVerified className="text-primary" />
                  核实于 {fmtDate(sa.verified_at)} <VerifiedBadge verifiedBy={sa.verified_by} /> <SourceLink url={sa.source?.url ?? null} publisher={sa.source?.publisher} />
                </div>
              </dl>
            )}
          </Card>

          <Card>
            <SectionTitle>来源与核实</SectionTitle>
            <ul className="flex flex-col gap-gutter-sm text-label-md">
              {sources.map((s) => (
                <li key={s.id} className="flex flex-col gap-gutter-xs">
                  <div className="flex flex-wrap items-center gap-gutter-xs">
                    <span className="badge badge-neutral">{s.source_type === 'official_pricing' ? '官方定价页' : s.source_type === 'official_docs' ? '官方文档' : s.source_type === 'vendor_submitted' ? '供应商提交' : '人工复核'}</span>
                    {s.fetch_status === 'ok' ? (
                      <span className="badge badge-success">
                        <IconVerified className="mr-gutter-xs text-label-md" />
                        抓取正常
                      </span>
                    ) : s.fetch_status === 'stale' ? (
                      <span className="badge badge-warning">
                        <IconWarning className="mr-gutter-xs text-label-md" />
                        抓取异常
                      </span>
                    ) : (
                      <span className="badge badge-neutral">未自动抓取</span>
                    )}
                  </div>
                  <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="block truncate font-mono text-mono-sm text-primary hover:underline" title={s.url}>
                    {s.url}
                  </a>
                </li>
              ))}
            </ul>
            <div className="mt-gutter-md flex items-center justify-between gap-gutter-sm border-t border-line pt-gutter-sm">
              <span className="text-label-md text-muted">发现价格有误？</span>
              <Link href={`/changes/?offer=${encodeURIComponent(offer.slug)}#correction`} className="btn btn-secondary">
                提交纠错
              </Link>
            </div>
          </Card>

          <Card>
            <SectionTitle>同模型其他报价</SectionTitle>
            {others.length === 0 && <p className="text-body-sm text-muted">该模型暂无其他供应商报价</p>}
            <ul className="flex flex-col gap-gutter-sm text-body-sm">
              {others.map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-gutter-sm">
                  <OfferLink slug={o.slug} className="font-medium">
                    {o.provider.name}
                  </OfferLink>
                  <span className="num font-mono text-mono-sm text-on-surface-variant">
                    输入 <PriceValue micro={onDemandInput(o)} rule={o.pricing_rules.find((x) => x.billing_mode === 'on_demand')} digits={2} />
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

function onDemandInput(o: Offer): number | null {
  return o.pricing_rules.find((x) => x.billing_mode === 'on_demand')?.input_price_micro ?? null;
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-gutter-md">
      <dt className="shrink-0 text-muted">{k}</dt>
      <dd className="text-right text-ink">{v == null ? <NullText /> : v}</dd>
    </div>
  );
}

function fmtVal(field: string, v: string | number | null) {
  return fmtFieldValue(field, v);
}

function RuleCard({ rule }: { rule: PricingRule }) {
  const hasTier = rule.billing_mode === 'tiered' && (rule.tier_min_tokens != null || rule.tier_max_tokens != null);
  return (
    <div className="rounded border border-line bg-surface-lowest p-gutter-md">
      <div className="mb-gutter-sm flex items-center justify-between gap-gutter-sm">
        <span className="font-medium text-ink">{MODE_LABELS[rule.billing_mode]}</span>
        <span className="badge badge-neutral">{rule.currency === 'USD' ? `USD（1 USD = ${(rule.fx_rate_micro / MICRO).toString()} CNY）` : 'CNY'}</span>
      </div>
      {hasTier && (
        <div className="mb-gutter-xs text-label-md text-muted">
          适用区间：{rule.tier_min_tokens == null ? '0' : fmtInt(rule.tier_min_tokens)} ~ {rule.tier_max_tokens == null ? '∞' : fmtInt(rule.tier_max_tokens)} tokens
        </div>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-gutter-md gap-y-gutter-xs text-body-sm">
        {PRICE_FIELDS.map((f) => (
          <div key={f} className="contents">
            <dt className="text-muted">{FIELD_LABELS[f]}</dt>
            <dd className="num text-right font-mono text-mono-sm">
              {rule[f] == null ? <NullText /> : <PriceValue micro={rule[f]} rule={rule} digits={4} />} <span className="font-sans text-label-md text-muted">/ 百万</span>
            </dd>
          </div>
        ))}
        {rule.billing_mode === 'peak_offpeak' && (
          <>
            {(rule.peak_multiplier_micro != null || rule.offpeak_multiplier_micro != null) && (
              <>
                <dt className="text-muted">高峰倍率</dt>
                <dd className="num text-right font-mono text-mono-sm">{fmtMult(rule.peak_multiplier_micro)}</dd>
                <dt className="text-muted">闲时倍率</dt>
                <dd className="num text-right font-mono text-mono-sm">{fmtMult(rule.offpeak_multiplier_micro)}</dd>
              </>
            )}
            {OFFPEAK_PRICE_FIELDS.map((f) => (
              <div key={f} className="contents">
                <dt className="text-muted">{FIELD_LABELS[f]}</dt>
                <dd className="num text-right font-mono text-mono-sm">
                  {rule[f] == null ? <NullText /> : <PriceValue micro={rule[f]} rule={rule} digits={4} />} <span className="font-sans text-label-md text-muted">/ 百万</span>
                </dd>
              </div>
            ))}
          </>
        )}
      </dl>
      {rule.free_quota_desc && <p className="mt-gutter-sm text-label-md text-muted">免费额度 / 说明：{rule.free_quota_desc}</p>}
      <div className="mt-gutter-sm flex items-center justify-between gap-gutter-sm text-label-md text-muted">
        <span className="flex items-center gap-gutter-xs">
          核实 {fmtDate(rule.verified_at)} <VerifiedBadge verifiedBy={rule.verified_by} />
          {rule.locked && (
            <span className="badge badge-neutral" title="人工锁定：自动采集不会覆盖这条价格">
              已锁定
            </span>
          )}
        </span>
        <SourceLink url={rule.source.url} publisher={rule.source.publisher} />
      </div>
    </div>
  );
}
