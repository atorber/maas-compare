'use client';

import Link from 'next/link';
import { META, TOKEN_PLANS, type TokenPlan } from '@/lib/data';
import { PLAN_AUDIENCE_LABELS } from '@/lib/billing';
import { fmtDate, fmtMult, fmtPrice, NA, trimZeros } from '@/lib/format';
import { tokenPlanCount, tokenPlanGroups, type TokenPlanSeriesGroup } from '@/lib/tokenplan';
import { useCurrency } from './currency';
import { convertMicro, currencySymbol } from '@/lib/money';
import { Card, NullText, OfferLink, OrgTypeTag, ProviderLink, SourceLink } from './ui';
import { IconInfo } from './icons';

const TH = 'px-gutter-md py-gutter-sm text-left text-label-md font-medium text-on-surface-variant whitespace-nowrap';
const TD = 'px-gutter-md py-gutter-sm align-middle';
const NUM = 'num font-mono tabular-nums';

/** 已收录系列的表头：与迁移前的页面表格一一对应（REVIEW：保留现有表名与列）。新系列按「有值才显示」动态生成。 */
const SERIES_COLUMNS: Record<string, string[]> = {
  '个人版': ['套餐', '月费', '月度 Token', '月度积分'],
  '企业版席位': ['席位', '原价 / 月', '活动价 / 月', '月度积分', '赠送积分'],
  '企业版共享积分包': ['规格', '月费', '积分'],
  '个人版 · 通用 Token Plan': ['套餐', '月费', '月度积分'],
  '个人版 · Hy Token Plan': ['套餐', '月费', '月度积分'],
  '企业版 · 专业套餐（积分池）': ['规格', '月费', '月度积分'],
  '企业版 · 轻享套餐（Token 池 · Auto）': ['规格', '地域', '月费', '月度 Token'],
};

function columnsFor(series: string, plans: TokenPlan[]): string[] {
  const known = SERIES_COLUMNS[series];
  if (known) return known;
  const cols: string[] = ['套餐'];
  if (plans.some((p) => p.region != null)) cols.push('地域');
  cols.push('月费');
  if (plans.some((p) => p.promo_monthly_fee_micro != null)) cols.push('活动价 / 月');
  if (plans.some((p) => p.monthly_tokens != null)) cols.push('月度 Token');
  if (plans.some((p) => p.monthly_points != null)) cols.push('月度积分');
  if (plans.some((p) => p.bonus_points != null)) cols.push('赠送积分');
  return cols;
}

export function TokenPlanPage() {
  const groups = tokenPlanGroups();
  const boundPlans = TOKEN_PLANS.filter((p) => p.offer != null);
  const { currency, fx } = useCurrency();
  const sym = currencySymbol(currency);

  /** 微单位金额（跟随该行币种）→ 当前展示币种 */
  const money = (v: number | null | undefined, plan: TokenPlan) => {
    const micro = v == null ? null : convertMicro(v, plan, currency, fx);
    return micro == null ? <NullText /> : <span className={NUM}>{sym}{fmtPrice(micro)}</span>;
  };
  const quantity = (value: number | null | undefined) => value == null ? <NullText /> : value.toLocaleString('zh-CN');

  const cellFor = (plan: TokenPlan, header: string) => {
    switch (header) {
      case '套餐':
      case '席位':
      case '规格':
        return plan.name;
      case '月费':
      case '原价 / 月':
        return money(plan.monthly_fee_micro, plan);
      case '活动价 / 月':
        return money(plan.promo_monthly_fee_micro, plan);
      case '月度 Token':
        return quantity(plan.monthly_tokens);
      case '月度积分':
      case '积分':
        return quantity(plan.monthly_points);
      case '赠送积分':
        return quantity(plan.bonus_points);
      case '地域':
        return plan.region ?? <NullText />;
      default:
        return <NullText />;
    }
  };

  const seriesTable = (group: TokenPlanSeriesGroup) => {
    const headers = columnsFor(group.series, group.plans);
    const first = group.plans[0];
    const title = `${group.provider.name} ${group.series}`;
    return (
      <Card key={title}>
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm p-gutter-md">
          <h3 className="font-medium text-ink">{title}</h3>
          <span className="badge badge-neutral">{PLAN_AUDIENCE_LABELS[group.audience]}</span>
        </div>
        {group.seriesNote && <p className="px-gutter-md pb-gutter-sm text-body-sm text-on-surface-variant">{group.seriesNote}</p>}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-body-md" aria-label={title}>
            <thead className="border-y border-line bg-surface-low">
              <tr>{headers.map((label) => <th key={label} scope="col" className={TH}>{label}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {group.plans.map((plan) => (
                <tr key={plan.seed_key}>
                  {headers.map((header, column) => <td key={header} className={`${TD} whitespace-nowrap${column === 0 ? ' font-medium text-ink' : ''}`}>{cellFor(plan, header)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="p-gutter-md">
          <SourceLink url={group.source.url} publisher={group.source.publisher} verifiedAt={first.verified_at} verifiedBy={first.verified_by} />
        </div>
      </Card>
    );
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      <header className="flex flex-wrap items-start justify-between gap-gutter-md rounded border border-line bg-surface-lowest p-gutter-lg">
        <div className="flex flex-col gap-gutter-xs">
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <h1 className="font-headline text-headline-lg text-ink">Token Plan 订阅套餐</h1>
            <span className="badge badge-neutral">{tokenPlanCount()} 个套餐</span>
          </div>
          <p className="text-body-sm text-on-surface-variant">
            汇总各供应商以「订阅 / 套餐」方式售卖的 Token / 积分额度，展示月费、套餐内单价、夜间与包年折扣、超额计费方式。
          </p>
        </div>
        <Link href="/models/" className="btn btn-secondary">返回模型</Link>
      </header>

      {boundPlans.length > 0 && (
        <section className="overflow-hidden rounded border border-line bg-surface-lowest">
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[1240px] border-collapse text-left text-body-md">
              <thead className="border-b border-line bg-surface-low">
                <tr>
                  <th scope="col" className={TH}>套餐</th>
                  <th scope="col" className={TH}>供应商</th>
                  <th scope="col" className={TH}>模型</th>
                  <th scope="col" className={`${TH} text-right`}>月费</th>
                  <th scope="col" className={`${TH} text-right`}>套餐内输入</th>
                  <th scope="col" className={`${TH} text-right`}>套餐内输出</th>
                  <th scope="col" className={`${TH} text-right`}>缓存命中</th>
                  <th scope="col" className={TH}>夜间折扣</th>
                  <th scope="col" className={TH}>包年 / 叠加</th>
                  <th scope="col" className={TH}>超额计费</th>
                  <th scope="col" className={TH}>核实与来源</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {boundPlans.map((plan) => {
                  const offer = plan.offer!;
                  const discount = [
                    plan.annual_discount_micro != null ? `包年 ${trimZeros((plan.annual_discount_micro / 1_000_000).toFixed(2))} 折` : null,
                    plan.stacked_discount_micro != null ? `叠加最低 ${trimZeros((plan.stacked_discount_micro / 1_000_000).toFixed(2))} 折` : null,
                  ].filter(Boolean);
                  return (
                    <tr key={plan.seed_key} className="transition-colors duration-100 hover:bg-surface-low">
                      <td className={TD}>
                        <div className="flex flex-col gap-gutter-xs">
                          <span className="font-medium text-ink">{plan.name}</span>
                          <span className="text-label-md text-on-surface-variant">{PLAN_AUDIENCE_LABELS[plan.audience]} · {plan.series}</span>
                        </div>
                      </td>
                      <td className={TD}>
                        <div className="flex flex-col gap-gutter-xs">
                          <div className="flex flex-wrap items-center gap-gutter-xs">
                            <ProviderLink seedKey={plan.provider.seed_key} className="font-medium text-ink hover:text-primary">{plan.provider.name}</ProviderLink>
                            {plan.provider.type === 'third_party_relay' && <span className="badge badge-warning">非官方</span>}
                          </div>
                          <OrgTypeTag type={plan.provider.type} />
                        </div>
                      </td>
                      <td className={TD}>
                        <div className="flex flex-col gap-gutter-xs">
                          <OfferLink slug={offer.slug} className="font-medium">{offer.model.display_name}</OfferLink>
                          <span className="font-mono text-mono-sm text-on-surface-variant">{offer.provider_model_id}</span>
                        </div>
                      </td>
                      <td className={`${TD} text-right`}>
                        <div className="flex flex-col gap-gutter-xs">
                          {money(plan.monthly_fee_micro, plan)}
                          {plan.promo_monthly_fee_micro != null && <span className="text-label-md text-on-surface-variant">活动价 {money(plan.promo_monthly_fee_micro, plan)}</span>}
                        </div>
                      </td>
                      <td className={`${TD} text-right`}>{money(plan.input_price_micro, plan)}</td>
                      <td className={`${TD} text-right`}>{money(plan.output_price_micro, plan)}</td>
                      <td className={`${TD} text-right`}>{money(plan.cache_hit_input_micro, plan)}</td>
                      <td className={TD}>
                        {plan.offpeak_multiplier_micro == null ? (
                          <NullText />
                        ) : (
                          <span className="num whitespace-nowrap">
                            {fmtMult(plan.offpeak_multiplier_micro)}{plan.offpeak_window && <span className="text-label-md text-on-surface-variant">（{plan.offpeak_window}）</span>}
                          </span>
                        )}
                      </td>
                      <td className={TD}>{discount.length ? <span className="whitespace-nowrap">{discount.join(' · ')}</span> : <NullText />}</td>
                      <td className={TD}>{plan.overage_on_demand ? <span className="whitespace-nowrap">超出按量计费</span> : <NullText />}</td>
                      <td className={TD}>
                        <SourceLink url={plan.source.url} publisher={plan.source.publisher} verifiedAt={plan.verified_at} verifiedBy={plan.verified_by} stacked />
                        {plan.source.fetch_status === 'stale' && <span className="badge badge-warning mt-gutter-xs">抓取失败</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {groups.map((group) => {
        const anchor = `token-plan-${group.provider.seed_key.replace(/[^a-zA-Z0-9]+/g, '-')}`;
        return (
        <section key={group.provider.seed_key} className="flex flex-col gap-gutter-md" aria-labelledby={anchor}>
          <h2 id={anchor} className="font-headline text-headline-md text-ink">{group.provider.name} Token Plan</h2>
          {group.series.map(seriesTable)}
        </section>
        );
      })}

      <div className="flex items-start gap-gutter-xs rounded border border-line bg-surface-low p-gutter-md text-body-sm text-on-surface-variant">
        <IconInfo className="mt-0.5 shrink-0" />
        <span>
          套餐信息来自各供应商公开的 Token Plan / 订阅页面，同一系列的计费口径与限制见各表下方说明；「{NA}」表示该项未核实。数据快照日期 {fmtDate(META.snapshot_date)}；价格与条款以官方页面为准，本站不构成采购建议。
        </span>
      </div>
    </div>
  );
}
