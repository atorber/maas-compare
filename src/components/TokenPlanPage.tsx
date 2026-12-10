'use client';

import Link from 'next/link';
import { META } from '@/lib/data';
import { fmtDate, fmtPrice, NA } from '@/lib/format';
import { listTokenPlans } from '@/lib/tokenplan';
import { useCurrency } from './currency';
import { cnyToDisplay, convertMicro, currencySymbol } from '@/lib/money';
import { Card, NullText, OfferLink, OrgTypeTag, ProviderLink, SourceLink } from './ui';
import { IconInfo } from './icons';
import qianfan from '../../data/qianfan-token-plans.json';
import tencent from '../../data/tencent-token-plans.json';

const DEPLOYMENT_LABEL = { public_api: '公有 API', hybrid: '混合部署', private: '私有化部署' } as const;

const TH = 'px-gutter-md py-gutter-sm text-left text-label-md font-medium text-on-surface-variant whitespace-nowrap';
const TD = 'px-gutter-md py-gutter-sm align-middle';

export function TokenPlanPage() {
  const plans = listTokenPlans();
  const { currency, fx } = useCurrency();
  const sym = currencySymbol(currency);

  /** 规则价格（可能是 USD 规则）→ 当前币种的展示字符串（REVIEW 4.5） */
  const money = (v: number | null, rule: (typeof plans)[number]['rule']) => {
    const micro = convertMicro(v, rule, currency, fx);
    return micro == null ? <NullText /> : <span className="num font-mono tabular-nums">{sym}{fmtPrice(micro)}</span>;
  };
  /** info.monthlyFee 是元 / 美元金额，按全局汇率折算展示 */
  const fee = (v: number | null) => {
    const shown = cnyToDisplay(v, currency, fx);
    return shown == null ? <NullText /> : <span className="num font-mono tabular-nums font-semibold text-secondary">{sym}{shown.toFixed(2)}</span>;
  };
  const quantity = (value: number | null) => value == null ? <NullText /> : value.toLocaleString('zh-CN');
  const qianfanTables = [
    {
      title: '个人版', source: qianfan.personal,
      headers: ['套餐', '月费', '月度 Token', '月度积分'],
      rows: qianfan.personal.plans.map((plan) => [plan.name, fee(plan.monthly_fee_micro / 1_000_000), quantity(plan.monthly_tokens), quantity(plan.monthly_points)]),
    },
    {
      title: '企业版席位', source: qianfan.enterprise,
      headers: ['席位', '原价 / 月', '活动价 / 月', '月度积分', '赠送积分'],
      rows: qianfan.enterprise.seats.map((seat) => [seat.name, fee(seat.monthly_fee_micro / 1_000_000), fee(seat.advertised_promo_monthly_fee_micro == null ? null : seat.advertised_promo_monthly_fee_micro / 1_000_000), quantity(seat.monthly_points), quantity(seat.advertised_bonus_points)]),
    },
    {
      title: '企业版共享积分包', source: qianfan.enterprise,
      headers: ['规格', '月费', '积分'],
      rows: qianfan.enterprise.shared_point_packs.map((pack) => [pack.name, fee(pack.monthly_fee_micro / 1_000_000), quantity(pack.points)]),
    },
  ];
  const qianfanCount = qianfanTables.reduce((total, table) => total + table.rows.length, 0);
  const tencentTables = [
    {
      title: '个人版 · 通用 Token Plan',
      source: tencent.personal,
      headers: ['套餐', '月费', '月度积分'],
      rows: tencent.personal.general_plans.map((plan) => [plan.name, fee(plan.monthly_fee_micro / 1_000_000), quantity(plan.monthly_points)]),
    },
    {
      title: '个人版 · Hy Token Plan',
      source: tencent.personal,
      headers: ['套餐', '月费', '月度积分'],
      rows: tencent.personal.hy_plans.map((plan) => [plan.name, fee(plan.monthly_fee_micro / 1_000_000), quantity(plan.monthly_points)]),
    },
    {
      title: '企业版 · 专业套餐（积分池）',
      source: tencent.enterprise.pro,
      headers: ['规格', '月费', '月度积分'],
      rows: tencent.enterprise.pro.plans.map((plan) => [plan.name, fee(plan.monthly_fee_micro / 1_000_000), quantity(plan.monthly_points)]),
    },
    {
      title: '企业版 · 轻享套餐（Token 池 · Auto）',
      source: tencent.enterprise.lite,
      headers: ['规格', '地域', '月费', '月度 Token'],
      rows: tencent.enterprise.lite.plans.map((plan) => [plan.name, plan.region, fee(plan.monthly_fee_micro / 1_000_000), quantity(plan.monthly_tokens)]),
    },
  ];
  const tencentCount = tencentTables.reduce((total, table) => total + table.rows.length, 0);

  return (
    <div className="flex flex-col gap-gutter-lg">
      <header className="flex flex-wrap items-start justify-between gap-gutter-md rounded border border-line bg-surface-lowest p-gutter-lg">
        <div className="flex flex-col gap-gutter-xs">
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <h1 className="font-headline text-headline-lg text-ink">Token Plan 订阅套餐</h1>
            <span className="badge badge-neutral">{plans.length + qianfanCount + tencentCount} 个套餐</span>
          </div>
          <p className="text-body-sm text-on-surface-variant">
            汇总各供应商以「订阅 / 套餐」方式售卖的 Token 额度，展示月费、套餐内单价、夜间与包年折扣、超额计费方式。
          </p>
        </div>
        <Link href="/models/" className="btn btn-secondary">返回模型</Link>
      </header>

      {plans.length > 0 && (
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
                  <th scope="col" className={TH}>部署</th>
                  <th scope="col" className={TH}>核实与来源</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {plans.map(({ offer, rule, info, inputMicro, outputMicro, cacheMicro }) => {
                  const discount = [info.annualDiscount != null ? `包年 ${info.annualDiscount} 折` : null, info.stackedDiscount != null ? `叠加最低 ${info.stackedDiscount} 折` : null].filter(Boolean);
                  return (
                    <tr key={`${offer.slug}-${rule.seed_key}`} className="transition-colors duration-100 hover:bg-surface-low">
                      <td className={TD}>
                        <div className="flex flex-col gap-gutter-xs">
                          <span className="font-medium text-ink" title={rule.free_quota_desc ?? undefined}>
                            {info.name ?? `${offer.provider.name} Token Plan`}
                          </span>
                          <span className="text-label-md text-on-surface-variant">
                            {info.parsedFromText ? (
                              <span title="套餐信息由「套餐说明」文本解析得出，措辞变化会失效">文本解析</span>
                            ) : (
                              <span title="套餐信息来自结构化字段">结构化</span>
                            )}
                          </span>
                        </div>
                      </td>
                      <td className={TD}>
                        <div className="flex flex-col gap-gutter-xs">
                          <div className="flex flex-wrap items-center gap-gutter-xs">
                            <ProviderLink seedKey={offer.provider.seed_key} className="font-medium text-ink hover:text-primary">
                              {offer.provider.name}
                            </ProviderLink>
                            {offer.provider.type === 'third_party_relay' && <span className="badge badge-warning">非官方</span>}
                          </div>
                          <OrgTypeTag type={offer.provider.type} />
                        </div>
                      </td>
                      <td className={TD}>
                        <div className="flex flex-col gap-gutter-xs">
                          <OfferLink slug={offer.slug} className="font-medium">
                            {offer.model.display_name}
                          </OfferLink>
                          {offer.provider_model_id && <span className="font-mono text-mono-sm text-on-surface-variant">{offer.provider_model_id}</span>}
                        </div>
                      </td>
                      <td className={`${TD} text-right`}>{fee(info.monthlyFee)}</td>
                      <td className={`${TD} text-right`}>{money(inputMicro, rule)}</td>
                      <td className={`${TD} text-right`}>{money(outputMicro, rule)}</td>
                      <td className={`${TD} text-right`}>{money(cacheMicro, rule)}</td>
                      <td className={TD}>
                        {info.offpeakMultiplier == null ? (
                          <NullText />
                        ) : (
                          <span className="num whitespace-nowrap">
                            {info.offpeakMultiplier}×{info.offpeakWindow && <span className="text-label-md text-on-surface-variant">（{info.offpeakWindow}）</span>}
                          </span>
                        )}
                      </td>
                      <td className={TD}>{discount.length ? <span className="whitespace-nowrap">{discount.join(' · ')}</span> : <NullText />}</td>
                      <td className={TD}>{info.overageOnDemand ? <span className="whitespace-nowrap">超出按量计费</span> : <NullText />}</td>
                      <td className={TD}>{DEPLOYMENT_LABEL[offer.deployment]}</td>
                      <td className={TD}>
                        <SourceLink url={rule.source.url} publisher={rule.source.publisher} verifiedAt={rule.verified_at} verifiedBy={rule.verified_by} stacked />
                        {rule.source.fetch_status === 'stale' && <span className="badge badge-warning mt-gutter-xs">抓取失败</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="flex flex-col gap-gutter-md" aria-labelledby="qianfan-token-plan">
        <h2 id="qianfan-token-plan" className="font-headline text-headline-md text-ink">百度千帆 Token Plan</h2>
        {qianfanTables.map((table) => (
          <Card key={table.title}>
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm p-gutter-md">
              <h3 className="font-medium text-ink">{table.title}</h3>
              <SourceLink url={table.source.source} publisher="百度千帆" verifiedAt={table.source.verified_at} />
            </div>
            <p className="px-gutter-md pb-gutter-sm text-body-sm text-on-surface-variant">{table.source.note}</p>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-body-md" aria-label={table.title}>
                <thead className="border-y border-line bg-surface-low">
                  <tr>{table.headers.map((label) => <th key={label} scope="col" className={TH}>{label}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {table.rows.map(([name, ...values]) => (
                    <tr key={String(name)}>
                      <th scope="row" className={`${TD} text-left font-medium whitespace-nowrap`}>{name}</th>
                      {values.map((value, column) => <td key={table.headers[column + 1]} className={`${TD} whitespace-nowrap`}>{value}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ))}
      </section>

      <section className="flex flex-col gap-gutter-md" aria-labelledby="tencent-token-plan">
        <h2 id="tencent-token-plan" className="font-headline text-headline-md text-ink">腾讯云 TokenHub Token Plan</h2>
        {tencentTables.map((table) => (
          <Card key={table.title}>
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm p-gutter-md">
              <h3 className="font-medium text-ink">{table.title}</h3>
              <SourceLink url={table.source.source} publisher="腾讯云 TokenHub" verifiedAt={table.source.verified_at} />
            </div>
            <p className="px-gutter-md pb-gutter-sm text-body-sm text-on-surface-variant">{table.source.note}</p>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-body-md" aria-label={table.title}>
                <thead className="border-y border-line bg-surface-low">
                  <tr>{table.headers.map((label) => <th key={label} scope="col" className={TH}>{label}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {table.rows.map(([name, ...values]) => (
                    <tr key={String(name)}>
                      <th scope="row" className={`${TD} text-left font-medium whitespace-nowrap`}>{name}</th>
                      {values.map((value, column) => <td key={table.headers[column + 1]} className={`${TD} whitespace-nowrap`}>{value}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ))}
      </section>

      <div className="flex items-start gap-gutter-xs rounded border border-line bg-surface-low p-gutter-md text-body-sm text-on-surface-variant">
        <IconInfo className="mt-0.5 shrink-0" />
        <span>
          「结构化」表示套餐信息来自录入的结构化字段，「文本解析」表示由供应商公开的「套餐说明」文本解析得出，措辞变化可能失效。未核实项显示「{NA}」。数据快照日期 {fmtDate(META.snapshot_date)}；价格与条款以官方页面为准，本站不构成采购建议。
        </span>
      </div>
    </div>
  );
}
