'use client';

import { useEffect, useMemo, useState } from 'react';
import { CHANGES, LISTED_MODELS, META, OFFERS, ORGANIZATIONS, REPO, SOURCES } from '@/lib/data';
import { FIELD_LABELS, fmtDateTime, fmtFieldValue, fieldLabel, MODE_LABELS, NA, ORG_TYPE_LABELS } from '@/lib/format';
import { Card, NullText, OfferLink, OrgTypeTag, SourceLink } from './ui';
import { IconInfo, IconNorthEast, IconVerified, IconWarning } from './icons';

type FieldKey = 'input_price_micro' | 'output_price_micro' | 'cache_hit_input_micro' | 'cache_write_micro' | 'batch_input_micro' | 'batch_output_micro' | 'peak_multiplier_micro' | 'offpeak_multiplier_micro' | 'free_quota_desc' | 'sla_percent_micro' | 'rate_limit_tpm' | 'direct_connect_cn' | 'invoice_support' | 'data_retention';
type ReviewStatus = '' | 'auto_detected' | 'manually_confirmed' | 'rejected';

const CORRECTION_FIELDS: FieldKey[] = ['input_price_micro', 'output_price_micro', 'cache_hit_input_micro', 'batch_input_micro', 'batch_output_micro', 'peak_multiplier_micro', 'offpeak_multiplier_micro', 'free_quota_desc', 'sla_percent_micro', 'rate_limit_tpm', 'direct_connect_cn', 'invoice_support', 'data_retention'];

const STATUS_LABEL: Record<Exclude<ReviewStatus, ''>, string> = { auto_detected: '自动检测', manually_confirmed: '人工确认', rejected: '已否决' };

export function ChangesPage() {
  const [providerId, setProviderId] = useState(0);
  const [modelId, setModelId] = useState(0);
  const [status, setStatus] = useState<ReviewStatus>('');
  // 纠错表单
  const [offerSlug, setOfferSlug] = useState('');
  const [field, setField] = useState<FieldKey>('input_price_micro');
  const [suggested, setSuggested] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [note, setNote] = useState('');
  const [email, setEmail] = useState('');
  const [copied, setCopied] = useState(false);

  // 从详情页带入 ?offer=&field=
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const o = q.get('offer');
    if (o && OFFERS.some((x) => x.slug === o)) setOfferSlug(o);
    const f = q.get('field');
    if (f && (CORRECTION_FIELDS as string[]).includes(f)) setField(f as FieldKey);
  }, []);

  const list = useMemo(() => {
    return [...CHANGES]
      .filter((c) => {
        // 供应商筛选：报价级事件按报价的供应商匹配；供应商级套餐事件按事件自带的供应商名匹配
        const org = c.offer_id != null ? OFFERS.find((o) => o.id === c.offer_id)?.provider : ORGANIZATIONS.find((o) => o.name === c.provider_name);
        const providerOk = !providerId || org?.id === providerId;
        const modelOk = !modelId || (c.offer_id != null && OFFERS.find((o) => o.id === c.offer_id)?.model.id === modelId);
        return providerOk && modelOk && (!status || c.review_status === status);
      })
      .sort((a, b) => b.detected_at.localeCompare(a.detected_at));
  }, [providerId, modelId, status]);

  const offer = OFFERS.find((o) => o.slug === offerSlug);
  const currentValue = useMemo(() => {
    if (!offer) return null;
    if (field.startsWith('direct') || field.startsWith('invoice')) return (offer as unknown as Record<string, unknown>)[field] ? '1' : '0';
    if (field === 'data_retention') return offer.data_retention;
    if (field === 'sla_percent_micro' || field === 'rate_limit_tpm') return offer.service_attributes?.[field] ?? null;
    const r = offer.pricing_rules.find((x) => x.billing_mode === 'on_demand') ?? offer.pricing_rules[0];
    return r ? r[field as keyof (typeof r)] : null;
  }, [offer, field]);

  // 纠错记录由表单当前值直接推导（而不是点击时快照存入 state）：
    // 任何输入改动后，旧的生成结果立即失效，不会残留一份与表单不一致的 JSON / Issue 链接。
  const result = useMemo(() => {
    if (!offer) return null;
    const isMicro = field.endsWith('_micro');
    const v = suggested.trim();
    // 金额 / 倍率类字段填了非数字时不生成，避免把 NaN 写进纠错记录
    if (isMicro && v && !Number.isFinite(Number(v))) return null;
    let suggestedValue: string | number | null = v || null;
    if (isMicro && v) {
      suggestedValue = Math.round(Number(v) * 1e6); // 元 → 微单位；倍率 / SLA 同样 ×1e6
    }
    // 公开载荷只包含核对所需的事实，不含联系邮箱：Issue 正文与 URL 任何人可见，
    // 邮箱一旦写入就会随链接公开（审查 F06）。需要私下联系的维护者可在合入时另行获取。
    const obj = { offer: offer.seed_key, field_name: field, suggested_value: suggestedValue, source_url: sourceUrl.trim() || null, note: note.trim() || null, status: 'pending' };
    const json = JSON.stringify(obj, null, 2);
    const title = encodeURIComponent(`[纠错] ${offer.provider.name} ${offer.model.display_name} · ${fieldLabel(field)}`);
    const body = encodeURIComponent(`请将以下内容加入 data/corrections.json 并运行 \`npm run pipeline\` 核对：\n\n\`\`\`json\n${json}\n\`\`\``);
    return { json, issueUrl: REPO ? `https://github.com/${REPO}/issues/new?title=${title}&body=${body}` : '' };
  }, [offer, field, suggested, sourceUrl, note]);

  // 邮箱只在本地保留给维护者核对用，绝不进入 JSON / Issue 链接；提示文案也改为说明这一点
  const emailValid = !email.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const copy = async () => {
    if (!result) return;
    await navigator.clipboard.writeText(result.json);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const stale = SOURCES.filter((s) => s.fetch_status === 'stale');

  return (
    <div className="flex flex-col gap-gutter-lg">
      <section className="flex flex-wrap items-end justify-between gap-gutter-md">
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-headline text-headline-lg">价格变更日志与纠错</h1>
          <p className="text-body-sm text-on-surface-variant">追踪各供应商官方定价页的采集状态与历史调价事件，或提交结构化纠错记录。</p>
        </div>
        <span className="num font-mono text-mono-sm text-on-surface-variant">共 {list.length} 条变更 · 按检测时间倒序</span>
      </section>

      <div className="flex flex-wrap items-center gap-gutter-sm rounded border border-line bg-surface-lowest px-gutter-md py-gutter-md">
        <select className="field" value={providerId} onChange={(e) => setProviderId(Number(e.target.value))} aria-label="按供应商筛选">
          <option value={0}>全部供应商</option>
          {ORGANIZATIONS.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
        <select className="field" value={modelId} onChange={(e) => setModelId(Number(e.target.value))} aria-label="按模型筛选">
          <option value={0}>全部模型</option>
          {LISTED_MODELS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.display_name}
            </option>
          ))}
        </select>
        <select className="field" value={status} onChange={(e) => setStatus(e.target.value as ReviewStatus)} aria-label="按审核状态筛选">
          <option value="">全部状态</option>
          <option value="auto_detected">自动检测</option>
          <option value="manually_confirmed">人工确认</option>
          <option value="rejected">已否决</option>
        </select>
        {stale.length > 0 && (
          <span className="flex items-center gap-gutter-xs text-label-md text-warn-ink">
            <IconWarning className="text-body-md" />
            {stale.length} 个来源抓取异常（已标记 stale，未写入任何数据，对应报价仍显示上次核实值）
          </span>
        )}
      </div>

      {list.length === 0 ? (
        <div className="flex items-start gap-gutter-sm rounded border border-line bg-surface-lowest px-gutter-md py-gutter-md text-body-sm text-on-surface-variant">
          <IconInfo className="mt-0.5 shrink-0 text-body-md text-primary" />
          <span>
            暂无变更记录。首次观测的价格作为基线入库，不生成事件；之后每次修改 data/seed.json 并推送，改动会被自动对比并记录在这里（人工改价、新增供应商、调整 SLA 或计费方式都会出现），自动采集抓到的数值变化同样在此记录并等待人工确认。
          </span>
        </div>
      ) : (
        <div className="overflow-x-auto rounded border border-line bg-surface-lowest">
          <table className="w-full border-collapse text-left text-body-sm">
            <thead className="border-b border-line bg-surface-low text-label-md text-on-surface-variant">
              <tr>
                <th scope="col" className="px-gutter-md py-gutter-sm font-medium">检测时间</th>
                <th scope="col" className="px-gutter-md py-gutter-sm font-medium">供应商 / 模型</th>
                <th scope="col" className="px-gutter-md py-gutter-sm font-medium">计费模式</th>
                <th scope="col" className="px-gutter-md py-gutter-sm font-medium">变更字段</th>
                <th scope="col" className="px-gutter-md py-gutter-sm font-medium">变化</th>
                <th scope="col" className="px-gutter-md py-gutter-sm font-medium">来源</th>
                <th scope="col" className="px-gutter-md py-gutter-sm font-medium">状态</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.map((c) => {
                const o = c.offer_id != null ? OFFERS.find((x) => x.id === c.offer_id) : undefined;
                // 供应商级套餐事件（Token Plan / TPM 预留）没有报价，用供应商名 + 套餐名展示
                const planLabel = c.token_plan_name ?? c.reserved_plan_name;
                return (
                  <tr key={c.id} className="align-top">
                    <td className="num px-gutter-md py-gutter-sm font-mono text-mono-sm tabular-nums">{fmtDateTime(c.detected_at)}</td>
                    <td className="px-gutter-md py-gutter-sm">
                      <div className="flex items-center gap-gutter-xs">
                        {o ? (
                          <OfferLink slug={o.slug} className="font-medium text-ink hover:text-primary">{c.provider_name}</OfferLink>
                        ) : (
                          <span className="font-medium text-ink">{c.provider_name ?? NA}</span>
                        )}
                        {c.provider_type && <OrgTypeTag type={c.provider_type} />}
                      </div>
                      <span className="block text-label-md text-on-surface-variant">{c.model_name ?? planLabel ?? '供应商级套餐'}</span>
                    </td>
                    <td className="px-gutter-md py-gutter-sm">{c.billing_mode ? MODE_LABELS[c.billing_mode] : '—'}</td>
                    <td className="px-gutter-md py-gutter-sm">{fieldLabel(c.field_changed)}</td>
                    <td className="num px-gutter-md py-gutter-sm font-mono text-mono-sm tabular-nums">
                      {fmtFieldValue(c.field_changed, c.old_value)} → <span className="text-primary">{fmtFieldValue(c.field_changed, c.new_value)}</span>
                    </td>
                    <td className="px-gutter-md py-gutter-sm">
                      <SourceLink url={c.source_url} publisher={c.source_publisher} />
                    </td>
                    <td className="px-gutter-md py-gutter-sm">
                      <span className={`badge ${c.review_status === 'auto_detected' ? 'badge-warning' : c.review_status === 'manually_confirmed' ? 'badge-success' : 'badge-neutral'}`}>{STATUS_LABEL[c.review_status]}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="grid grid-cols-12 items-start gap-gutter-lg">
        {/* 来源抓取状态 */}
        <Card className="col-span-12 overflow-hidden lg:col-span-7" id="sources">
          <div className="mb-gutter-md flex flex-wrap items-center justify-between gap-gutter-sm">
            <h2 className="font-headline text-title-md">来源抓取状态</h2>
            <span className="text-label-md text-on-surface-variant">{SOURCES.length} 个源</span>
            <span className="ml-auto font-mono text-mono-sm text-on-surface-variant">{META.snapshot_date} 基线快照</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-body-sm">
              <thead className="border-b border-line bg-surface-low text-label-md text-on-surface-variant">
                <tr>
                  <th scope="col" className="px-gutter-sm py-gutter-xs font-medium">来源 / 供应商</th>
                  <th scope="col" className="px-gutter-sm py-gutter-xs font-medium">抓取状态</th>
                  <th scope="col" className="px-gutter-sm py-gutter-xs font-medium">上次抓取</th>
                  <th scope="col" className="px-gutter-sm py-gutter-xs text-right font-medium">事实数</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {SOURCES.map((s) => (
                  <tr key={s.id} className="align-top">
                    <td className="px-gutter-sm py-gutter-sm">
                      <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-gutter-xs text-primary hover:underline" title={s.url}>
                        {s.publisher ?? s.seed_key}
                        <IconNorthEast className="text-label-md" />
                      </a>
                      <span className="block text-label-md text-on-surface-variant">
                        {s.source_type === 'official_pricing' ? '官方定价页' : s.source_type === 'official_docs' ? '官方文档' : s.source_type === 'manual_review' ? '人工核实' : s.source_type}
                        {s.last_error && (
                          <span className="mt-gutter-xs block max-w-[280px] truncate text-error" title={s.last_error}>
                            {s.last_error}
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-gutter-sm py-gutter-sm">
                      {s.fetch_status === 'ok' ? (
                        <span className="badge badge-success">
                          <IconVerified className="mr-gutter-xs text-label-md" />
                          正常
                        </span>
                      ) : s.fetch_status === 'stale' ? (
                        <span className="badge badge-warning">
                          <IconWarning className="mr-gutter-xs text-label-md" />
                          stale
                        </span>
                      ) : (
                        <span className="badge badge-neutral">未启用</span>
                      )}
                    </td>
                    <td className="num px-gutter-sm py-gutter-sm font-mono text-mono-sm tabular-nums">{s.last_fetched_at ? fmtDateTime(s.last_fetched_at) : '—'}</td>
                    <td className="num px-gutter-sm py-gutter-sm text-right font-mono text-mono-sm tabular-nums">{s.last_fact_count ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {/* 提交纠错 */}
        <Card className="col-span-12 lg:col-span-5" id="correction">
          <h2 className="font-headline text-title-md">提交价格纠错</h2>
          <p className="mb-gutter-md text-body-sm text-on-surface-variant">纠错不会直接修改线上数据。提交后生成一条纠错记录，由维护者核对后合入数据集并重新构建；也可直接发起 GitHub Issue。</p>
          <div className="grid gap-gutter-sm text-body-sm">
            <label className="flex flex-col gap-gutter-xs">
              <span className="text-label-md">报价</span>
              <select className="field w-full" value={offerSlug} onChange={(e) => setOfferSlug(e.target.value)}>
                <option value="">选择供应商 / 模型</option>
                {OFFERS.map((o) => (
                  <option key={o.id} value={o.slug}>
                    {o.provider.name} · {o.model.display_name}
                    {o.provider.type === 'third_party_relay' ? '（非官方渠道）' : ''}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-gutter-sm">
              <label className="flex flex-col gap-gutter-xs">
                <span className="text-label-md">字段</span>
                <select className="field w-full" value={field} onChange={(e) => setField(e.target.value as FieldKey)}>
                  {CORRECTION_FIELDS.map((f) => (
                    <option key={f} value={f}>
                      {fieldLabel(f)}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex flex-col gap-gutter-xs">
                <span className="text-label-md">当前值</span>
                <div className="num min-h-[34px] rounded border border-line bg-surface-low px-gutter-sm py-gutter-xs font-mono text-mono-sm text-on-surface-variant">{currentValue == null ? <NullText /> : field.endsWith('_micro') ? fmtFieldValue(field, Number(currentValue)) : String(currentValue)}</div>
              </div>
            </div>
            <label className="flex flex-col gap-gutter-xs">
              <span className="text-label-md">建议值{field.endsWith('_micro') ? '（元 / 百万 tokens 或倍率，自动换算微单位）' : ''}</span>
              <input className="field num w-full font-mono" value={suggested} onChange={(e) => setSuggested(e.target.value)} placeholder={field.endsWith('_micro') ? '如 8 或 0.3' : '文本'} aria-invalid={field.endsWith('_micro') && !!suggested.trim() && !Number.isFinite(Number(suggested.trim()))} aria-describedby="correction-value-hint" />
              {field.endsWith('_micro') && (
                <span id="correction-value-hint" className="text-label-md text-on-surface-variant">
                  {suggested.trim() && !Number.isFinite(Number(suggested.trim())) ? <span className="text-error">请填写数字（元 / 百万 tokens 或倍率）</span> : '填入后下方实时生成纠错记录'}
                </span>
              )}
            </label>
            <label className="flex flex-col gap-gutter-xs">
              <span className="text-label-md">依据链接</span>
              <input className="field w-full font-mono" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="https:// 官方定价页地址" />
            </label>
            <label className="flex flex-col gap-gutter-xs">
              <span className="text-label-md">补充说明</span>
              <textarea className="field w-full" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            <label className="flex flex-col gap-gutter-xs">
              <span className="text-label-md">联系邮箱</span>
              <input className="field w-full font-mono" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="选填，不会提交" aria-describedby="correction-email-hint" />
              <span id="correction-email-hint" className="text-label-md text-on-surface-variant">
                {email.trim() && !emailValid ? <span className="text-error">邮箱格式不正确</span> : '仅在本机填写，不会写入纠错记录或 GitHub Issue'}
              </span>
            </label>
            <div className="flex flex-wrap items-center gap-gutter-sm pt-gutter-xs">
              {result?.issueUrl && (
                <a href={result.issueUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary w-full lg:w-auto">
                  提交 GitHub Issue
                  <IconNorthEast className="text-body-md" />
                </a>
              )}
              {!offer && <span className="text-label-md text-on-surface-variant">选择报价后生成纠错记录</span>}
            </div>
            {result && (
              <div className="relative rounded border border-line bg-surface-low p-gutter-md font-mono text-mono-sm">
                <button type="button" className="absolute right-gutter-sm top-gutter-xs text-label-md text-primary hover:underline" onClick={copy} aria-label="复制纠错记录 JSON">
                  {copied ? '已复制' : '复制'}
                </button>
                <pre className="overflow-auto whitespace-pre">{result.json}</pre>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
