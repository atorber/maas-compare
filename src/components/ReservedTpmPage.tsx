'use client';

import Link from 'next/link';
import { META } from '@/lib/data';
import { fmtDate, fmtInt, fmtPrice, NA } from '@/lib/format';
import { fmtTokenVolume, listReservedPlans, monthlyTokensFromTpm } from '@/lib/reservedtpm';
import { useCurrency } from './currency';
import { cnyToDisplay, currencySymbol } from '@/lib/money';
import { Card, NullText, OfferLink, OrgTypeTag, ProviderLink, SourceLink } from './ui';
import { IconInfo } from './icons';

const DEPLOYMENT_LABEL = { public_api: '公有 API', hybrid: '混合部署', private: '私有化部署' } as const;

const TH = 'px-gutter-md py-gutter-sm text-left text-label-md font-medium text-on-surface-variant whitespace-nowrap';
const TD = 'px-gutter-md py-gutter-sm align-middle';

export function ReservedTpmPage() {
  const plans = listReservedPlans();
  const { currency, fx } = useCurrency();
  const sym = currencySymbol(currency);
  const verifiedTpmCount = plans.filter((p) => p.reserved_tpm != null).length;
  const verifiedFeeCount = plans.filter((p) => p.monthlyFeeCnyMicro != null).length;

  // 这些数值都已是「人民币微单位」，人民币→美元展示走全局汇率（REVIEW 4.5）
  const money = (micro: number | null) => {
    const v = cnyToDisplay(micro, currency, fx);
    return v == null ? <NullText /> : <span className="num font-mono tabular-nums">{sym}{fmtPrice(v)}</span>;
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      <header className="flex flex-wrap items-start justify-between gap-gutter-md rounded border border-line bg-surface-lowest p-gutter-lg">
        <div className="flex flex-col gap-gutter-xs">
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <h1 className="font-headline text-headline-lg text-ink">TPM 预留套餐</h1>
            <span className="badge badge-neutral">{plans.length} 个套餐</span>
          </div>
          <p className="text-body-sm text-on-surface-variant">
            汇总各供应商以「吞吐预留 / TPM 保障包 / TPM 配额」方式售卖的容量能力：预留 TPM 规格、计费周期、溢出策略、折算成本与官方来源核实，适合对并发与延迟稳定性有确定性要求的生产场景。
          </p>
        </div>
        <Link href="/models/" className="btn btn-secondary">返回模型</Link>
      </header>

      {plans.length === 0 ? (
        <Card>
          <div className="flex flex-col items-center gap-gutter-sm py-gutter-xl text-center">
            <IconInfo className="text-headline-md text-on-surface-variant" />
            <p className="text-body-sm text-on-surface-variant">当前暂无已录入的 TPM 预留套餐。</p>
            <p className="text-label-md text-on-surface-variant">套餐档位与月费以各供应商官方页面 / 商务报价为准，本站仅做信息索引。</p>
          </div>
        </Card>
      ) : (
        <section className="overflow-hidden rounded border border-line bg-surface-lowest">
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[1180px] border-collapse text-left text-body-md">
              <thead className="border-b border-line bg-surface-low">
                <tr>
                  <th scope="col" className={TH}>套餐</th>
                  <th scope="col" className={TH}>供应商</th>
                  <th scope="col" className={TH}>模型</th>
                  <th scope="col" className={`${TH} text-right`}>预留 TPM</th>
                  <th scope="col" className={`${TH} text-right`}>月费</th>
                  <th scope="col" className={`${TH} text-right`}>满负荷月处理量</th>
                  <th scope="col" className={`${TH} text-right`} title="月费 ÷（预留 TPM × 60 × 24 × 30）× 1,000,000，按 30 天满负荷估算">
                    折算每百万 tokens
                  </th>
                  <th scope="col" className={TH}>计费周期</th>
                  <th scope="col" className={TH}>承诺与溢出</th>
                  <th scope="col" className={`${TH} text-right`}>同模型按量参考</th>
                  <th scope="col" className={TH}>核实与来源</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {plans.map((plan) => {
                  const hasOnDemandRef = plan.onDemandInputMicro != null || plan.onDemandOutputMicro != null;
                  return (
                    <tr key={plan.seed_key} className="transition-colors duration-100 hover:bg-surface-low">
                      <td className={TD}>
                        <div className="flex flex-col gap-gutter-xs">
                          <div className="flex flex-wrap items-center gap-gutter-xs">
                            <span className="font-medium text-ink">{plan.plan_name}</span>
                            {plan.offerActive === false && <span className="badge badge-warning">已下架</span>}
                          {plan.offerActive === null && <span className="badge badge-neutral">未绑定报价</span>}
                          </div>
                          {plan.notes && (
                            <span className="line-clamp-2 max-w-[320px] text-label-md text-on-surface-variant" title={plan.notes}>
                              {plan.notes}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className={TD}>
                        <div className="flex flex-col gap-gutter-xs">
                          <div className="flex flex-wrap items-center gap-gutter-xs">
                            <ProviderLink seedKey={plan.provider_seed_key} className="font-medium text-ink hover:text-primary">
                              {plan.provider_name}
                            </ProviderLink>
                            {plan.provider_type === 'third_party_relay' && <span className="badge badge-warning">非官方</span>}
                          </div>
                          <OrgTypeTag type={plan.provider_type} />
                        </div>
                      </td>
                      <td className={TD}>
                        <div className="flex flex-col gap-gutter-xs">
                          {plan.offer_slug ? (
                            <OfferLink slug={plan.offer_slug} className="font-medium">
                              {plan.model_name}
                            </OfferLink>
                          ) : (
                            <NullText>未绑定报价</NullText>
                          )}
                          {plan.offer?.provider_model_id && <span className="font-mono text-mono-sm text-on-surface-variant">{plan.offer.provider_model_id}</span>}
                        </div>
                      </td>
                      <td className={`${TD} text-right whitespace-nowrap`}>
                        {plan.reserved_tpm == null ? (
                          <NullText />
                        ) : (
                          <span className="num font-mono tabular-nums whitespace-nowrap">
                            {fmtInt(plan.reserved_tpm)} <span className="font-sans text-label-md text-on-surface-variant">TPM</span>
                          </span>
                        )}
                      </td>
                      <td className={`${TD} text-right whitespace-nowrap`}>{money(plan.monthlyFeeCnyMicro)}</td>
                      <td className={`${TD} text-right whitespace-nowrap`}>
                        {plan.reserved_tpm == null ? (
                          <NullText />
                        ) : (
                          <span className="num whitespace-nowrap">{fmtTokenVolume(monthlyTokensFromTpm(plan.reserved_tpm))} tokens</span>
                        )}
                      </td>
                      <td className={`${TD} text-right whitespace-nowrap`}>{money(plan.costPerMillionMicro)}</td>
                      <td className={TD}>{plan.billing_cycle ?? <NullText />}</td>
                      <td className={`${TD} max-w-[280px] text-body-sm`}>
                        {plan.commitment_note ? (
                          <span className="line-clamp-3" title={plan.commitment_note}>
                            {plan.commitment_note}
                          </span>
                        ) : (
                          <NullText />
                        )}
                      </td>
                      <td className={`${TD} text-right whitespace-nowrap`}>
                        {hasOnDemandRef ? (
                          <span className="num whitespace-nowrap text-body-sm">
                            输入 {money(plan.onDemandInputMicro)} / 输出 {money(plan.onDemandOutputMicro)}
                          </span>
                        ) : (
                          <NullText />
                        )}
                      </td>
                      <td className={TD}>
                        <SourceLink url={plan.source?.url ?? null} publisher={plan.source?.publisher} verifiedAt={plan.verified_at} verifiedBy={plan.verified_by} stacked />
                        {plan.offer && <span className="mt-gutter-xs block text-label-md text-on-surface-variant">{DEPLOYMENT_LABEL[plan.offer.deployment]}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="flex items-start gap-gutter-xs rounded border border-line bg-surface-low p-gutter-md text-body-sm text-on-surface-variant">
        <IconInfo className="mt-0.5 shrink-0" />
        <span>
          「折算每百万 tokens」= 月费 ÷（预留 TPM × 60 × 24 × 30）× 1,000,000，即把预留 TPM 按 30 天、每天 24 小时、每小时 60 分钟换算成满负荷月处理量，再折成每百万 tokens 的单价；这是满负荷估算，仅用于横向比较，不代表实际单价。「同模型按量参考」为该模型按量计费的输入 / 输出单价（{currency === 'CNY' ? '元' : '美元'} / 百万 tokens）。
          「预留 TPM」为各供应商对外公布的单一吞吐规格：输入与输出 TPM 未分开的，本站合并记为一个 reserved_tpm 口径，不区分输入 / 输出各自的上限。
          当前 {plans.length} 个套餐中 {verifiedTpmCount} 个已标注公开起步 TPM 规格、{verifiedFeeCount} 个已核实月费，需控制台实时查询或商务询价的字段显示「{NA}」。数据快照日期 {fmtDate(META.snapshot_date)}；价格与条款以官方页面为准，本站不构成采购建议。
        </span>
      </div>
    </div>
  );
}
