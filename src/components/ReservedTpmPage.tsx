'use client';

import Link from 'next/link';
import { META } from '@/lib/data';
import { fmtDate, fmtInt, fmtPrice, NA } from '@/lib/format';
import { fmtTokenVolume, listReservedPlans, monthlyTokensFromTpm, type ReservedPlanRow } from '@/lib/reservedtpm';
import { useCurrency } from './currency';
import { Card, ExternalLink, NullText, OfferLink, OrgTypeTag, ProviderLink, RelayWarning, SectionTitle, SourceLink, VerifiedBadge } from './ui';
import { IconInfo } from './icons';

const DEPLOYMENT_LABEL = { public_api: '公有 API', hybrid: '混合部署', private: '私有化部署' } as const;

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-gutter-md border-b border-line py-gutter-sm last:border-0">
      <dt className="shrink-0 text-label-md text-on-surface-variant">{label}</dt>
      <dd className="text-right text-body-sm text-ink">{children ?? <NullText />}</dd>
    </div>
  );
}

function PlanCard({ plan }: { plan: ReservedPlanRow }) {
  const { currency, fx } = useCurrency();
  const sym = currency === 'CNY' ? '¥' : '$';
  const conv = (micro: number | null) => (micro == null ? null : currency === 'CNY' ? micro : micro / fx);
  const fmtMoney = (micro: number | null) => {
    const v = conv(micro);
    return v == null ? NA : `${sym}${fmtPrice(v)}`;
  };
  const feeVal = conv(plan.monthlyFeeCnyMicro);
  const cpmVal = conv(plan.costPerMillionMicro);
  const hasOnDemandRef = plan.onDemandInputMicro != null || plan.onDemandOutputMicro != null;

  return (
    <Card className="flex flex-col gap-gutter-md">
      <div className="flex flex-wrap items-start justify-between gap-gutter-md">
        <div className="flex flex-col gap-gutter-xs">
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <h2 className="font-headline text-title-md text-ink">{plan.plan_name}</h2>
            <OrgTypeTag type={plan.provider_type} />
            {!plan.offerActive && <span className="badge badge-warning">已下架</span>}
          </div>
          <div className="text-body-sm text-on-surface-variant">
            <ProviderLink seedKey={plan.provider_seed_key}>{plan.provider_name}</ProviderLink>
            {' · '}
            <OfferLink slug={plan.offer_slug}>{plan.model_name}</OfferLink>
            {plan.offer?.provider_model_id && <span className="font-mono text-mono-sm"> · {plan.offer.provider_model_id}</span>}
            {plan.billing_cycle && <span> · {plan.billing_cycle}</span>}
          </div>
        </div>
        {plan.offer?.provider.official_site && (
          <ExternalLink href={plan.offer.provider.official_site} className="btn btn-secondary">
            前往官方
          </ExternalLink>
        )}
      </div>

      {plan.provider_type === 'third_party_relay' && <RelayWarning name={plan.provider_name} />}

      <div className="grid gap-gutter-md md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="rounded border border-line bg-surface-low p-gutter-md">
          <div className="flex items-baseline justify-between gap-gutter-sm">
            <span className="text-label-md text-on-surface-variant">预留吞吐</span>
            <span className="num font-mono text-headline-md tabular-nums text-ink">
              {plan.reserved_tpm == null ? <NullText /> : <>{fmtInt(plan.reserved_tpm)} <span className="text-label-md text-on-surface-variant">TPM</span></>}
            </span>
          </div>
          <dl className="mt-gutter-sm divide-y divide-line">
            <InfoRow label="月费">
              {feeVal == null ? <NullText /> : <span className="num font-mono text-mono-md tabular-nums text-secondary">{sym}{fmtPrice(feeVal)}</span>}
            </InfoRow>
            <InfoRow label="满负荷月处理量">
              {plan.reserved_tpm == null ? <NullText /> : <>{fmtTokenVolume(monthlyTokensFromTpm(plan.reserved_tpm))} tokens（30 天折算）</>}
            </InfoRow>
            <InfoRow label="折算每百万 tokens">
              {cpmVal == null ? <NullText /> : <span className="num font-mono text-mono-md tabular-nums">{sym}{fmtPrice(cpmVal)}</span>}
            </InfoRow>
            <InfoRow label="计费周期">{plan.billing_cycle ?? <NullText />}</InfoRow>
            <InfoRow label="承诺与溢出规则">{plan.commitment_note ?? <NullText />}</InfoRow>
            <InfoRow label="同模型按量参考价">
              {hasOnDemandRef ? (
                <span className="num font-mono text-mono-sm tabular-nums">
                  输入 {fmtMoney(plan.onDemandInputMicro)} / 输出 {fmtMoney(plan.onDemandOutputMicro)} / 百万
                </span>
              ) : (
                <NullText />
              )}
            </InfoRow>
            <InfoRow label="部署方式">{plan.offer ? DEPLOYMENT_LABEL[plan.offer.deployment] : <NullText />}</InfoRow>
          </dl>
        </div>

        <div className="flex flex-col gap-gutter-sm rounded border border-line bg-surface-low p-gutter-md">
          <SectionTitle>核实与来源</SectionTitle>
          <dl className="divide-y divide-line">
            <InfoRow label="最后核实"><span className="num">{fmtDate(plan.verified_at)}</span></InfoRow>
            <InfoRow label="核实方式"><VerifiedBadge verifiedBy={plan.verified_by} /></InfoRow>
            <InfoRow label="来源链接">
              {plan.source ? <SourceLink url={plan.source.url} publisher={plan.source.publisher} /> : <NullText />}
            </InfoRow>
          </dl>
          {plan.notes && (
            <div className="mt-auto rounded border border-line bg-surface-lowest p-gutter-sm text-body-sm text-on-surface-variant">
              <div className="mb-gutter-xs font-medium text-ink">说明</div>
              {plan.notes}
            </div>
          )}
          <Link href={`/offers/${plan.offer_slug}/`} className="text-label-md text-primary hover:underline">
            查看该报价详情 →
          </Link>
        </div>
      </div>
    </Card>
  );
}

export function ReservedTpmPage() {
  const plans = listReservedPlans();
  const verifiedTpmCount = plans.filter((p) => p.reserved_tpm != null).length;
  const verifiedFeeCount = plans.filter((p) => p.monthlyFeeCnyMicro != null).length;

  return (
    <div className="flex flex-col gap-gutter-lg">
      <header className="flex flex-wrap items-start justify-between gap-gutter-md rounded border border-line bg-surface-lowest p-gutter-lg">
        <div className="flex flex-col gap-gutter-xs">
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <h1 className="font-headline text-headline-lg text-ink">TPM 预留套餐</h1>
            <span className="badge badge-neutral">{plans.length} 个套餐</span>
          </div>
          <p className="text-body-sm text-on-surface-variant">
            汇总各厂商以「吞吐预留 / TPM 保障包 / TPM 配额」方式售卖的容量能力：预留 TPM 规格、计费周期、溢出策略、折算成本与官方来源核实，适合对并发与延迟稳定性有确定性要求的生产场景。
          </p>
        </div>
        <Link href="/compare/" className="btn btn-secondary">返回比价总览</Link>
      </header>

      {plans.length === 0 ? (
        <Card>
          <div className="flex flex-col items-center gap-gutter-sm py-gutter-xl text-center">
            <IconInfo className="text-headline-md text-on-surface-variant" />
            <p className="text-body-sm text-on-surface-variant">当前暂无已录入的 TPM 预留套餐。</p>
            <p className="text-label-md text-on-surface-variant">套餐档位与月费以各厂商官方页面 / 商务报价为准，本站仅做信息索引。</p>
          </div>
        </Card>
      ) : (
        <div className="flex flex-col gap-gutter-md">
          {plans.map((plan) => <PlanCard key={plan.seed_key} plan={plan} />)}
        </div>
      )}

      <div className="flex items-start gap-gutter-xs rounded border border-line bg-surface-low p-gutter-md text-body-sm text-on-surface-variant">
        <IconInfo className="mt-0.5 shrink-0" />
        <span>
          「折算每百万 tokens」= 月费 ÷（预留 TPM × 60 × 24 × 30），按 30 天满负荷估算，仅用于横向比较，不代表实际单价。
          当前 {plans.length} 个套餐中 {verifiedTpmCount} 个已标注公开起步 TPM 规格、{verifiedFeeCount} 个已核实月费，需控制台实时查询或商务询价的字段显示「{NA}」。数据快照日期 {fmtDate(META.snapshot_date)}；价格与条款以官方页面为准，本站不构成采购建议。
        </span>
      </div>
    </div>
  );
}
