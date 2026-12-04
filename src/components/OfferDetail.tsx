import Link from 'next/link';
import type { Offer, PricingRule } from '@/lib/data';
import { FIELD_LABELS, fmtDate, fmtDateTime, fmtMult, fmtPercent, fmtInt, MODE_LABELS, PRICE_FIELDS, MICRO, NA } from '@/lib/format';
import { effectivePrices, DEFAULT_SCENARIO } from '@/lib/pricing';
import { Card, ExternalLink, NullText, OfferLink, OrgTypeTag, ProviderLink, RelayWarning, SectionTitle, SourceLink } from './ui';
import { CHANGES, OFFERS } from '@/lib/data';

const DEPLOYMENT_LABEL = { public_api: '公有 API', hybrid: '混合部署', private: '私有化部署' } as const;

export function OfferDetail({ offer }: { offer: Offer }) {
  const sa = offer.service_attributes;
  const changes = CHANGES.filter((c) => c.offer_id === offer.id).sort((a, b) => b.detected_at.localeCompare(a.detected_at));
  const eff = effectivePrices(offer, DEFAULT_SCENARIO);
  const sameModel = offer.model.display_name;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold">{offer.provider.name}</h1>
            <OrgTypeTag type={offer.provider.type} />
            <span className={`rounded px-1.5 py-px text-[11px] ${offer.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-muted'}`}>{offer.status === 'active' ? '在售' : offer.status === 'deprecated' ? '已下线' : '待核实'}</span>
          </div>
          <div className="mt-1 text-sm text-muted">
            模型 <Link href={`/compare/?model=${encodeURIComponent(sameModel)}#top`} className="text-accent hover:underline">{offer.model.display_name}</Link>
            <span className="mx-1">·</span>
            供应商模型 ID <code className="rounded bg-gray-100 px-1">{offer.provider_model_id ?? NA}</code>
            {offer.model.context_window && (
              <>
                <span className="mx-1">·</span>
                上下文 {fmtInt(offer.model.context_window)}
              </>
            )}
          </div>
        </div>
        <div className="text-right text-sm">
          <ExternalLink href={offer.provider.official_site}>前往官方：{offer.provider.name}</ExternalLink>
          <div className="mt-1 text-sm text-muted">
            供应商主页 <ProviderLink seedKey={offer.provider.seed_key}>{offer.provider.name} 的模型与计费方式</ProviderLink>
          </div>
          <div className="mt-1 text-xs text-muted">{DEPLOYMENT_LABEL[offer.deployment]} · 国内直连 {offer.direct_connect_cn ? '是' : '否'} · 可开票 {offer.invoice_support ? '是' : '否'}</div>
        </div>
      </div>

      {offer.provider.type === 'third_party_relay' && <RelayWarning name={offer.provider.name} />}
      {offer.provider.notes && <p className="text-xs text-muted">{offer.provider.notes}</p>}

      {/* 有效价格摘要 */}
      <Card>
        <SectionTitle right={<span className="text-xs text-muted">场景：{DEFAULT_SCENARIO.label}（缓存命中率 {DEFAULT_SCENARIO.cacheRatio * 100}%）</span>}>有效价格估算</SectionTitle>
        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div>
            <div className="text-xs text-muted">有效输入价</div>
            <div className="num">{eff.effInputMicro == null ? <NullText /> : `¥${(eff.effInputMicro / MICRO).toFixed(3)}`} <span className="text-xs text-muted">/ 百万 tokens</span></div>
          </div>
          <div>
            <div className="text-xs text-muted">有效输出价</div>
            <div className="num">{eff.effOutputMicro == null ? <NullText /> : `¥${(eff.effOutputMicro / MICRO).toFixed(3)}`} <span className="text-xs text-muted">/ 百万 tokens</span></div>
          </div>
          <div>
            <div className="text-xs text-muted">已用规则</div>
            <div>{eff.rulesUsed.map((r) => MODE_LABELS[r.billing_mode]).join(' + ') || '—'}</div>
          </div>
          <div>
            <div className="text-xs text-muted">说明</div>
            <ul className="list-disc pl-4 text-xs">
              {eff.notes.length === 0 && <li>无额外折算</li>}
              {eff.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </div>
        </div>
        <p className="mt-2 text-xs text-muted">
          公式：有效输入价 = 输入价 × (1 − 缓存命中率) + 缓存命中价 × 缓存命中率；峰谷按时段占比加权倍率；Batch 与缓存互斥时取较低者。到 <Link href="/calculator/" className="text-accent hover:underline">计算器</Link> 调整场景。
        </p>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {/* 价格卡：按计费模式分组 */}
          <Card>
            <SectionTitle>价格（{offer.pricing_rules.length} 条计价规则）</SectionTitle>
            {offer.pricing_rules.length === 0 && <p className="text-sm text-muted">暂无已核实报价</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              {offer.pricing_rules.map((rule) => (
                <RuleCard key={rule.id} rule={rule} />
              ))}
            </div>
          </Card>

          <Card>
            <SectionTitle>变更记录</SectionTitle>
            {changes.length === 0 && <p className="text-sm text-muted">暂无价格变更记录（首次观测作为基线，不生成事件）</p>}
            <ol className="relative ml-2 space-y-3 border-l border-line pl-4">
              {changes.map((c) => (
                <li key={c.id} className="text-sm">
                  <div className="text-xs text-muted">{fmtDateTime(c.detected_at)}</div>
                  <div>
                    <span className="font-medium">{FIELD_LABELS[c.field_changed] ?? c.field_changed}</span>：{fmtVal(c.field_changed, c.old_value)} → <span className="text-accent">{fmtVal(c.field_changed, c.new_value)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span className={`rounded px-1.5 ${c.review_status === 'auto_detected' ? 'bg-amber-50 text-amber-700' : c.review_status === 'manually_confirmed' ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100'}`}>
                      {c.review_status === 'auto_detected' ? '自动检测' : c.review_status === 'manually_confirmed' ? '人工确认' : '已否决'}
                    </span>
                    <SourceLink url={c.source_url} publisher={c.source_publisher} />
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="space-y-4">
          {/* 服务属性 */}
          <Card>
            <SectionTitle>服务属性</SectionTitle>
            {!sa ? (
              <p className="text-sm text-muted">服务属性未核实</p>
            ) : (
              <dl className="space-y-2 text-sm">
                <Row k="SLA" v={sa.sla_percent_micro == null ? null : fmtPercent(sa.sla_percent_micro, 2)} />
                {sa.sla_scope_note && <Row k="SLA 口径" v={<span className="text-xs">{sa.sla_scope_note}</span>} />}
                <Row k="限流" v={sa.rate_limit_tpm == null && sa.rate_limit_rpm == null ? null : `${sa.rate_limit_tpm == null ? NA : fmtInt(sa.rate_limit_tpm) + ' TPM'} / ${sa.rate_limit_rpm == null ? NA : fmtInt(sa.rate_limit_rpm) + ' RPM'}`} />
                <Row k="P95 延迟" v={sa.p95_latency_ms == null ? null : `${sa.p95_latency_ms} ms`} />
                <Row k="私有化部署" v={sa.private_deployment ? '支持' : '不支持'} />
                <Row k="审计日志" v={sa.audit_log ? '提供' : '不提供'} />
                <Row k="数据留存" v={offer.data_retention} />
                {sa.compliance_notes && <Row k="合规说明" v={<span className="text-xs">{sa.compliance_notes}</span>} />}
                <div className="border-t border-line pt-2 text-xs text-muted">
                  核实于 {fmtDate(sa.verified_at)} <SourceLink url={sa.source?.url ?? null} publisher={sa.source?.publisher} />
                </div>
              </dl>
            )}
          </Card>

          <Card>
            <SectionTitle>来源与核实</SectionTitle>
            <ul className="space-y-2 text-xs">
              {[...new Map(offer.pricing_rules.map((r) => [r.source.id, r.source])).values()].map((s) => (
                <li key={s.id}>
                  <div className="flex items-center gap-1">
                    <span className="rounded bg-gray-100 px-1">{s.source_type === 'official_pricing' ? '官方定价页' : s.source_type === 'official_docs' ? '官方文档' : s.source_type === 'vendor_submitted' ? '厂商提交' : '人工复核'}</span>
                    <span className={`rounded px-1 ${s.fetch_status === 'ok' ? 'bg-emerald-50 text-emerald-700' : s.fetch_status === 'stale' ? 'bg-rose-50 text-rose-700' : 'bg-gray-100 text-muted'}`}>
                      {s.fetch_status === 'ok' ? '抓取正常' : s.fetch_status === 'stale' ? '抓取异常' : '未自动抓取'}
                    </span>
                  </div>
                  <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="block truncate text-accent hover:underline" title={s.url}>
                    {s.url}
                  </a>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted">发现价格有误？</p>
            <Link href={`/changes/?offer=${encodeURIComponent(offer.slug)}#correction`} className="text-sm text-accent hover:underline">
              提交纠错 →
            </Link>
          </Card>

          <Card>
            <SectionTitle>同模型其他报价</SectionTitle>
            <ul className="space-y-1 text-sm">
              {OFFERS.filter((o) => o.model.id === offer.model.id && o.id !== offer.id).map((o) => (
                <li key={o.id}>
                  <OfferLink slug={o.slug}>{o.provider.name}</OfferLink>
                  <span className="text-xs text-muted"> · 输入 ¥{fmtY(o)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

function fmtY(o: Offer) {
  const r = o.pricing_rules.find((x) => x.billing_mode === 'on_demand');
  return r?.input_price_micro == null ? NA : (r.input_price_micro / MICRO).toString();
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="shrink-0 text-muted">{k}</dt>
      <dd className="text-right">{v == null ? <NullText /> : v}</dd>
    </div>
  );
}

function fmtVal(field: string, v: number | null) {
  if (v == null) return NA;
  if (field === 'peak_multiplier_micro' || field === 'offpeak_multiplier_micro') return fmtMult(v);
  if (field === 'sla_percent_micro') return fmtPercent(v);
  return `¥${(v / MICRO).toString()}`;
}

function RuleCard({ rule }: { rule: PricingRule }) {
  const hasTier = rule.billing_mode === 'tiered' && (rule.tier_min_tokens != null || rule.tier_max_tokens != null);
  return (
    <div className="rounded-lg border border-line p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-medium">{MODE_LABELS[rule.billing_mode]}</span>
        <span className="text-xs text-muted">{rule.currency === 'USD' ? `USD（1 USD = ${(rule.fx_rate_micro / MICRO).toString()} CNY）` : 'CNY'}</span>
      </div>
      {hasTier && <div className="mb-1 text-xs text-muted">适用区间：{rule.tier_min_tokens == null ? '0' : fmtInt(rule.tier_min_tokens)} ~ {rule.tier_max_tokens == null ? '∞' : fmtInt(rule.tier_max_tokens)} tokens</div>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {PRICE_FIELDS.map((f) => (
          <div key={f} className="contents">
            <dt className="text-muted">{FIELD_LABELS[f]}</dt>
            <dd className="num">{rule[f] == null ? <NullText /> : `¥${(rule[f]! / MICRO).toString()}`} / 百万</dd>
          </div>
        ))}
        {rule.billing_mode === 'peak_offpeak' && (
          <>
            <dt className="text-muted">高峰倍率</dt>
            <dd className="num">{fmtMult(rule.peak_multiplier_micro)}</dd>
            <dt className="text-muted">闲时倍率</dt>
            <dd className="num">{fmtMult(rule.offpeak_multiplier_micro)}</dd>
          </>
        )}
      </dl>
      {rule.free_quota_desc && <p className="mt-2 text-xs text-muted">免费额度 / 说明：{rule.free_quota_desc}</p>}
      <div className="mt-2 flex items-center justify-between text-xs text-muted">
        <span>
          核实 {fmtDate(rule.verified_at)} {rule.verified_by === 'auto' ? '（自动）' : '（人工）'}
        </span>
        <SourceLink url={rule.source.url} publisher={rule.source.publisher} />
      </div>
    </div>
  );
}
