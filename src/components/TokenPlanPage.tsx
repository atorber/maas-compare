'use client';

import Link from 'next/link';
import { META } from '@/lib/data';
import { fmtDate, fmtPrice, MODE_LABELS, NA } from '@/lib/format';
import { listTokenPlans, type TokenPlan } from '@/lib/tokenplan';
import { useCurrency } from './currency';
import { Card, ExternalLink, NullText, OfferLink, OrgTypeTag, ProviderLink, RelayWarning, SectionTitle, SourceLink, VerifiedBadge } from './ui';
import { IconInfo } from './icons';

const DEPLOYMENT_LABEL = { public_api: '公有 API', hybrid: '混合部署', private: '私有化部署' } as const;

/** 单个套餐的信息行：值缺失时显示"未核实" */
function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-gutter-md border-b border-line py-gutter-sm last:border-0">
      <dt className="shrink-0 text-label-md text-on-surface-variant">{label}</dt>
      <dd className="text-right text-body-sm text-ink">{children ?? <NullText />}</dd>
    </div>
  );
}

function PlanCard({ plan }: { plan: TokenPlan }) {
  const { currency, fx } = useCurrency();
  const { offer, rule, info, inputMicro, outputMicro, cacheMicro } = plan;
  const sym = currency === 'CNY' ? '¥' : '$';
  /** 微单位（CNY）→ 当前币种展示 */
  const money = (micro: number | null) => {
    if (micro == null) return <NullText />;
    const v = currency === 'CNY' ? micro : micro / fx;
    return <span className="num font-mono text-mono-md tabular-nums">{sym}{fmtPrice(v)}</span>;
  };
  const fee = info.monthlyFee == null ? <NullText /> : <span className="num font-mono text-headline-md tabular-nums text-secondary">{sym}{currency === 'CNY' ? info.monthlyFee : (info.monthlyFee / fx).toFixed(2)}</span>;

  const offpeakText = info.offpeakMultiplier == null
    ? null
    : <>{info.offpeakMultiplier}×{info.offpeakWindow ? `（${info.offpeakWindow}）` : ''}</>;
  const discountText = [info.annualDiscount != null ? `包年 ${info.annualDiscount} 折` : null, info.stackedDiscount != null ? `叠加最低 ${info.stackedDiscount} 折` : null].filter(Boolean);
  const source = rule.source;

  return (
    <Card className="flex flex-col gap-gutter-md">
      <div className="flex flex-wrap items-start justify-between gap-gutter-md">
        <div className="flex flex-col gap-gutter-xs">
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <h2 className="font-headline text-title-md text-ink">{info.name ?? `${offer.provider.name} Token Plan`}</h2>
            <OrgTypeTag type={offer.provider.type} />
            <span className="badge badge-neutral">{MODE_LABELS.subscription}</span>
          </div>
          <div className="text-body-sm text-on-surface-variant">
            <ProviderLink seedKey={offer.provider.seed_key}>{offer.provider.name}</ProviderLink>
            {' · '}
            <OfferLink slug={offer.slug}>{offer.model.display_name}</OfferLink>
            {offer.provider_model_id && <span className="font-mono text-mono-sm"> · {offer.provider_model_id}</span>}
          </div>
        </div>
        {offer.provider.official_site && (
          <ExternalLink href={offer.provider.official_site} className="btn btn-secondary">
            前往官方
          </ExternalLink>
        )}
      </div>

      {offer.provider.type === 'third_party_relay' && <RelayWarning name={offer.provider.name} />}

      <div className="grid gap-gutter-md md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {/* 套餐价格与折扣 */}
        <div className="rounded border border-line bg-surface-low p-gutter-md">
          <div className="flex items-baseline justify-between gap-gutter-sm">
            <span className="text-label-md text-on-surface-variant">月费</span>
            {fee}
          </div>
          <dl className="mt-gutter-sm divide-y divide-line">
            <InfoRow label="套餐内输入价">{money(inputMicro)}</InfoRow>
            <InfoRow label="套餐内输出价">{money(outputMicro)}</InfoRow>
            <InfoRow label="缓存命中价">{money(cacheMicro)}</InfoRow>
            <InfoRow label="夜间折扣">{offpeakText ?? <NullText />}</InfoRow>
            <InfoRow label="包年 / 叠加折扣">{discountText.length ? discountText.join(' · ') : <NullText />}</InfoRow>
            <InfoRow label="超额计费">{info.overageOnDemand ? '超出套餐部分按量计费' : <NullText />}</InfoRow>
            <InfoRow label="部署方式">{DEPLOYMENT_LABEL[offer.deployment]}</InfoRow>
          </dl>
        </div>

        {/* 核实与来源 */}
        <div className="flex flex-col gap-gutter-sm rounded border border-line bg-surface-low p-gutter-md">
          <SectionTitle>核实与来源</SectionTitle>
          <dl className="divide-y divide-line">
            <InfoRow label="最后核实">{rule.verified_at ? <span className="num">{fmtDate(rule.verified_at)}</span> : <NullText />}</InfoRow>
            <InfoRow label="核实方式"><VerifiedBadge verifiedBy={rule.verified_by} /></InfoRow>
            <InfoRow label="来源链接"><SourceLink url={source.url} publisher={source.publisher} /></InfoRow>
            {source.fetch_status === 'stale' && <InfoRow label="抓取状态"><span className="badge badge-warning">最近一次抓取失败</span></InfoRow>}
          </dl>
          {rule.free_quota_desc && (
            <div className="mt-auto rounded border border-line bg-surface-lowest p-gutter-sm text-body-sm text-on-surface-variant">
              <div className="mb-gutter-xs font-medium text-ink">套餐原文</div>
              {rule.free_quota_desc}
            </div>
          )}
          <Link href={`/offers/${offer.slug}/`} className="text-label-md text-primary hover:underline">
            查看该报价详情 →
          </Link>
        </div>
      </div>
    </Card>
  );
}

export function TokenPlanPage() {
  const plans = listTokenPlans();

  return (
    <div className="flex flex-col gap-gutter-lg">
      <header className="flex flex-wrap items-start justify-between gap-gutter-md rounded border border-line bg-surface-lowest p-gutter-lg">
        <div className="flex flex-col gap-gutter-xs">
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <h1 className="font-headline text-headline-lg text-ink">Token Plan 订阅套餐</h1>
            <span className="badge badge-neutral">{plans.length} 个套餐</span>
          </div>
          <p className="text-body-sm text-on-surface-variant">
            汇总各厂商以「订阅 / 套餐」方式售卖的 Token 额度，展示月费、套餐内单价、夜间与包年折扣、超额计费方式。
          </p>
        </div>
        <Link href="/compare/" className="btn btn-secondary">返回比价总览</Link>
      </header>

      {plans.length === 0 ? (
        <Card>
          <div className="flex flex-col items-center gap-gutter-sm py-gutter-xl text-center">
            <IconInfo className="text-headline-md text-on-surface-variant" />
            <p className="text-body-sm text-on-surface-variant">当前暂无已核实的订阅 / 套餐类报价。</p>
            <p className="text-label-md text-on-surface-variant">套餐售价与折扣以各厂商官方定价页为准，本站仅做信息索引。</p>
          </div>
        </Card>
      ) : (
        <div className="flex flex-col gap-gutter-md">
          {plans.map((plan) => (
            <PlanCard key={`${plan.offer.slug}-${plan.rule.seed_key}`} plan={plan} />
          ))}
        </div>
      )}

      <div className="flex items-start gap-gutter-xs rounded border border-line bg-surface-low p-gutter-md text-body-sm text-on-surface-variant">
        <IconInfo className="mt-0.5 shrink-0" />
        <span>
          套餐名称、月费与折扣信息解析自厂商公开的「套餐说明」文本，未核实项显示「{NA}」。数据快照日期 {fmtDate(META.snapshot_date)}；价格与条款以官方页面为准，本站不构成采购建议。
        </span>
      </div>
    </div>
  );
}
