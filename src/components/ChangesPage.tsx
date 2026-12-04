'use client';

import { useEffect, useMemo, useState } from 'react';
import { CHANGES, MODELS, OFFERS, ORGANIZATIONS, REPO, SOURCES } from '@/lib/data';
import { FIELD_LABELS, fmtDateTime, fmtDate, fmtFieldValue, fieldLabel, MODE_LABELS, NA } from '@/lib/format';
import { Card, NullText, OfferLink, SourceLink } from './ui';

type FieldKey = 'input_price_micro' | 'output_price_micro' | 'cache_hit_input_micro' | 'cache_write_micro' | 'batch_input_micro' | 'batch_output_micro' | 'peak_multiplier_micro' | 'offpeak_multiplier_micro' | 'free_quota_desc' | 'sla_percent_micro' | 'rate_limit_tpm' | 'direct_connect_cn' | 'invoice_support' | 'data_retention';

const CORRECTION_FIELDS: FieldKey[] = ['input_price_micro', 'output_price_micro', 'cache_hit_input_micro', 'batch_input_micro', 'batch_output_micro', 'peak_multiplier_micro', 'offpeak_multiplier_micro', 'free_quota_desc', 'sla_percent_micro', 'rate_limit_tpm', 'direct_connect_cn', 'invoice_support', 'data_retention'];

export function ChangesPage() {
  const [providerId, setProviderId] = useState(0);
  const [modelId, setModelId] = useState(0);
  const [status, setStatus] = useState<'' | 'auto_detected' | 'manually_confirmed' | 'rejected'>('');
  // 纠错表单
  const [offerSlug, setOfferSlug] = useState('');
  const [field, setField] = useState<FieldKey>('input_price_micro');
  const [suggested, setSuggested] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [note, setNote] = useState('');
  const [email, setEmail] = useState('');
  const [result, setResult] = useState<{ json: string; issueUrl: string } | null>(null);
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
      .filter((c) => (!providerId || OFFERS.find((o) => o.id === c.offer_id)?.provider.id === providerId) && (!modelId || OFFERS.find((o) => o.id === c.offer_id)?.model.id === modelId) && (!status || c.review_status === status))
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

  const buildResult = () => {
    if (!offer) return;
    const isMicro = field.endsWith('_micro');
    const v = suggested.trim();
    let suggestedValue: string | number | null = v || null;
    if (isMicro && v) {
      const yuan = Number(v);
      if (!Number.isFinite(yuan)) {
        alert('请填写数字（元 / 百万 tokens 或倍率）');
        return;
      }
      suggestedValue = Math.round(yuan * 1e6); // 元 → 微单位；倍率 / SLA 同样 ×1e6
    }
    const obj = { offer: offer.seed_key, field_name: field, suggested_value: suggestedValue, source_url: sourceUrl.trim() || null, note: note.trim() || null, contact_email: email.trim() || null, status: 'pending' };
    const json = JSON.stringify(obj, null, 2);
    const title = encodeURIComponent(`[纠错] ${offer.provider.name} ${offer.model.display_name} · ${fieldLabel(field)}`);
    const body = encodeURIComponent(`请将以下内容加入 data/corrections.json 并运行 \`npm run pipeline\` 核对：\n\n\`\`\`json\n${json}\n\`\`\``);
    setResult({ json, issueUrl: REPO ? `https://github.com/${REPO}/issues/new?title=${title}&body=${body}` : '' });
  };

  const copy = async () => {
    if (!result) return;
    await navigator.clipboard.writeText(result.json);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const stale = SOURCES.filter((s) => s.fetch_status === 'stale');

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">变更日志</h1>

      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <select className="field" value={providerId} onChange={(e) => setProviderId(Number(e.target.value))}>
            <option value={0}>全部供应商</option>
            {ORGANIZATIONS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <select className="field" value={modelId} onChange={(e) => setModelId(Number(e.target.value))}>
            <option value={0}>全部模型</option>
            {MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.display_name}
              </option>
            ))}
          </select>
          <select className="field" value={status} onChange={(e) => setStatus(e.target.value as '' | 'auto_detected' | 'manually_confirmed' | 'rejected')}>
            <option value="">全部状态</option>
            <option value="auto_detected">自动检测</option>
            <option value="manually_confirmed">人工确认</option>
            <option value="rejected">已否决</option>
          </select>
          <span className="text-xs text-muted">共 {list.length} 条 · 按检测时间倒序</span>
        </div>
        {list.length === 0 ? (
          <p className="text-sm text-muted">暂无变更记录。首次观测的价格作为基线，不生成事件；之后每次采集若数值变化会在此记录（自动检测，待人工确认）。</p>
        ) : (
          <table className="w-full text-[13px]">
            <thead className="border-b border-line text-left text-xs text-muted">
              <tr>
                <th className="px-2 py-1.5 font-medium">检测时间</th>
                <th className="px-2 py-1.5 font-medium">供应商 / 模型</th>
                <th className="px-2 py-1.5 font-medium">计费模式</th>
                <th className="px-2 py-1.5 font-medium">变更字段</th>
                <th className="px-2 py-1.5 font-medium">变化</th>
                <th className="px-2 py-1.5 font-medium">来源</th>
                <th className="px-2 py-1.5 font-medium">状态</th>
              </tr>
            </thead>
            <tbody>
              {list.map((c) => {
                const o = OFFERS.find((x) => x.id === c.offer_id);
                return (
                  <tr key={c.id} className="border-b border-line/60 align-top">
                    <td className="num px-2 py-2">{fmtDateTime(c.detected_at)}</td>
                    <td className="px-2 py-2">
                      {o ? <OfferLink slug={o.slug}>{c.provider_name}</OfferLink> : c.provider_name}
                      <span className="block text-xs text-muted">{c.model_name}</span>
                    </td>
                    <td className="px-2 py-2 text-xs">{c.billing_mode ? MODE_LABELS[c.billing_mode] : '—'}</td>
                    <td className="px-2 py-2">{fieldLabel(c.field_changed)}</td>
                    <td className="num px-2 py-2">
                      {fmtFieldValue(c.field_changed, c.old_value)} → <span className="text-accent">{fmtFieldValue(c.field_changed, c.new_value)}</span>
                    </td>
                    <td className="px-2 py-2">
                      <SourceLink url={c.source_url} publisher={c.source_publisher} />
                    </td>
                    <td className="px-2 py-2">
                      <span className={`rounded px-1.5 text-xs ${c.review_status === 'auto_detected' ? 'bg-amber-50 text-amber-700' : c.review_status === 'manually_confirmed' ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-muted'}`}>
                        {c.review_status === 'auto_detected' ? '自动检测' : c.review_status === 'manually_confirmed' ? '人工确认' : '已否决'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-2 text-sm font-semibold">来源抓取状态</h2>
          {stale.length > 0 && (
            <p className="mb-2 rounded bg-rose-50 px-2 py-1 text-xs text-rose-700">
              {stale.length} 个来源抓取异常，已标记 stale，未写入任何数据；对应报价仍显示上次核实值。
            </p>
          )}
          <table className="w-full text-xs">
            <thead className="border-b border-line text-left text-muted">
              <tr>
                <th className="px-1 py-1 font-medium">来源</th>
                <th className="px-1 py-1 font-medium">状态</th>
                <th className="px-1 py-1 font-medium">上次抓取</th>
                <th className="px-1 py-1 font-medium">事实数</th>
              </tr>
            </thead>
            <tbody>
              {SOURCES.map((s) => (
                <tr key={s.id} className="border-b border-line/60">
                  <td className="px-1 py-1">
                    <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="text-accent hover:underline" title={s.url}>
                      {s.publisher ?? s.seed_key}
                    </a>
                    {s.last_error && <span className="block max-w-[260px] truncate text-rose-600" title={s.last_error}>{s.last_error}</span>}
                  </td>
                  <td className="px-1 py-1">
                    <span className={`rounded px-1 ${s.fetch_status === 'ok' ? 'bg-emerald-50 text-emerald-700' : s.fetch_status === 'stale' ? 'bg-rose-50 text-rose-700' : 'bg-gray-100 text-muted'}`}>
                      {s.fetch_status === 'ok' ? '正常' : s.fetch_status === 'stale' ? 'stale' : '未启用'}
                    </span>
                  </td>
                  <td className="num px-1 py-1">{s.last_fetched_at ? fmtDateTime(s.last_fetched_at) : '—'}</td>
                  <td className="num px-1 py-1">{s.last_fact_count ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card id="correction">
          <h2 className="text-sm font-semibold">提交纠错</h2>
          <p className="mb-3 text-xs text-muted">纠错不会直接修改线上数据：生成一条 correction 记录，由维护者核对后合入 data/corrections.json 并重新构建。</p>
          <div className="grid gap-2 text-sm">
            <label className="block">
              <span className="text-xs text-muted">报价</span>
              <select className="field mt-1 w-full" value={offerSlug} onChange={(e) => setOfferSlug(e.target.value)}>
                <option value="">选择供应商 / 模型</option>
                {OFFERS.map((o) => (
                  <option key={o.id} value={o.slug}>
                    {o.provider.name} · {o.model.display_name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs text-muted">字段</span>
              <select className="field mt-1 w-full" value={field} onChange={(e) => setField(e.target.value as FieldKey)}>
                {CORRECTION_FIELDS.map((f) => (
                  <option key={f} value={f}>
                    {fieldLabel(f)}
                    {f.endsWith('_micro') ? '（填写元 / 百万 tokens 或倍率，自动换算微单位）' : ''}
                  </option>
                ))}
              </select>
            </label>
            <div className="text-xs text-muted">
              当前值：{currentValue == null ? NA : field.endsWith('_micro') ? fmtFieldValue(field, Number(currentValue)) : String(currentValue)}
            </div>
            <label className="block">
              <span className="text-xs text-muted">建议值</span>
              <input className="field mt-1 w-full" value={suggested} onChange={(e) => setSuggested(e.target.value)} placeholder={field.endsWith('_micro') ? '如 8 或 0.3' : '文本'} />
            </label>
            <label className="block">
              <span className="text-xs text-muted">依据链接（官方页面）</span>
              <input className="field mt-1 w-full" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="https://" />
            </label>
            <label className="block">
              <span className="text-xs text-muted">说明</span>
              <textarea className="field mt-1 w-full" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            <label className="block">
              <span className="text-xs text-muted">联系邮箱（可选，仅用于核对）</span>
              <input className="field mt-1 w-full" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="rounded-md bg-accent px-3 py-1.5 text-sm text-white hover:opacity-90 disabled:opacity-40" onClick={buildResult} disabled={!offer}>
                生成纠错记录
              </button>
              {result?.issueUrl && (
                <a href={result.issueUrl} target="_blank" rel="noopener noreferrer" className="rounded-md border border-accent px-3 py-1.5 text-sm text-accent hover:bg-accent/5">
                  提交 GitHub Issue ↗
                </a>
              )}
            </div>
            {result && (
              <div className="relative rounded-md bg-gray-50 p-3 font-mono text-xs">
                <button type="button" className="absolute right-2 top-1 text-accent hover:underline" onClick={copy}>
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
