'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { Metric, RankingRow, RankingSnapshot } from '@/lib/model-ranking';

const METRICS = { calls: '调用次数', tokens: 'Token 用量' } as const;
const TABS = { leaderboards: '调用量排行', share: '模型份额', performance: '速度与成功率' } as const;
const METRIC_KEYS = ['calls', 'tokens'] as const;
const numeric = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 2 });
const panel = 'min-w-0 rounded-2xl border border-line bg-surface-lowest p-4 sm:p-5';
const th = 'px-2 py-2 text-left font-medium';
const td = 'px-2 py-2.5';
type LocalLinks = Record<string, string>;

function amount(value: number, metric: Metric) {
  const [divisor, suffix] = value >= 1e12 ? [1e12, '万亿'] : value >= 1e8 ? [1e8, '亿'] : value >= 1e4 ? [1e4, '万'] : [1, ''];
  return `${numeric.format(value / divisor)} ${suffix}${metric === 'calls' ? '次' : 'Token'}`;
}

function ModelName({ id, links }: { id: string; links: LocalLinks }) {
  return links[id] ? <Link className="font-semibold text-primary hover:underline" href={links[id]}>{id}</Link> : <span className="font-semibold">{id}</span>;
}

function Change({ value, previous }: { value: number; previous: number }) {
  if (!previous) return <span title="上期为零，无法计算环比">—</span>;
  const rate = (value - previous) / previous;
  return <span className={rate > 0 ? 'text-emerald-700' : rate < 0 ? 'text-rose-700' : ''}>{rate > 0 ? '+' : ''}{percent.format(rate)}</span>;
}

function Sparkline({ row }: { row: RankingRow }) {
  const max = Math.max(1, ...row.points, ...row.previousPoints);
  const points = (values: number[]) => values.map((value, i) => `${3 + 82 * i / Math.max(1, values.length - 1)},${27 - 22 * value / max}`).join(' ');
  const hasPrevious = row.previousPoints.length > 1;
  return <svg viewBox="0 0 88 32" className="mx-auto h-8 w-[88px] text-primary" role="img" aria-label={`${row.modelId} 日分桶趋势：本期实线，${hasPrevious ? '上期虚线' : '未展示上期曲线'}`}>
    {hasPrevious && <polyline points={points(row.previousPoints)} fill="none" stroke="#8d97aa" strokeWidth="1.2" strokeDasharray="3 3" />}
    <polyline points={points(row.points)} fill="none" stroke="currentColor" strokeWidth="1.6" />
  </svg>;
}

function Leaderboard({ metric, rows, links }: { metric: Metric; rows: RankingRow[]; links: LocalLinks }) {
  const [expanded, setExpanded] = useState(false);
  const label = `${METRICS[metric]}排行`;
  const tableId = `ranking-${metric}`;
  return <section className={panel} aria-labelledby={`${tableId}-title`}>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold" id={`${tableId}-title`}>{label}</h2>
      <button type="button" className="btn btn-secondary" aria-expanded={expanded} aria-controls={tableId} onClick={() => setExpanded(!expanded)}>{expanded ? '收起至 Top 10' : '查看 Top 20'}</button>
    </div>
    <ol className="mb-4 grid grid-cols-3 items-start gap-2">
      {rows.slice(0, 3).map((row, i) => <li key={row.rank} className={`min-w-0 rounded-xl px-2 py-3 text-center [overflow-wrap:anywhere] ${i === 0 ? 'border border-primary/20 bg-primary/10 sm:order-2' : i === 1 ? 'bg-surface-container sm:order-1 sm:mt-4' : 'bg-surface-container sm:order-3 sm:mt-4'}`}>
        <div className="mb-2 text-xs font-bold tracking-wider text-primary">NO. {row.rank}</div>
        <div className="text-sm"><ModelName id={row.modelId} links={links} /></div>
        <p className="mt-1 text-xs text-on-surface-variant">{row.provider}</p>
        <p className="mt-2 text-sm font-bold tabular-nums" title={row.value.toLocaleString('zh-CN')}>{amount(row.value, metric)}</p>
        <p className="mt-1 text-xs tabular-nums"><Change value={row.value} previous={row.previous} /></p>
      </li>)}
    </ol>
    <div id={tableId} className="overflow-x-auto" tabIndex={0} role="region" aria-label={`${label}表格`}>
      <table className="w-full min-w-[470px] border-collapse text-sm">
        <thead className="bg-surface-container text-xs text-on-surface-variant"><tr>
          <th scope="col" className={th}>名次</th><th scope="col" className={th}>模型 / 供应商</th>
          <th scope="col" className={`${th} text-right`}>{METRICS[metric]}</th><th scope="col" className={`${th} text-center`}>趋势</th><th scope="col" className={`${th} text-right`}>环比</th>
        </tr></thead>
        <tbody className="divide-y divide-line">
          {rows.slice(3, expanded ? 20 : 10).map((row) => <tr key={row.rank} className="hover:bg-surface-low">
            <td className={`${td} tabular-nums`}>{row.rank}</td>
            <td className={td}><ModelName id={row.modelId} links={links} /><div className="text-xs text-on-surface-variant">{row.provider} · {row.modality} · {row.region}</div></td>
            <td className={`${td} text-right font-semibold whitespace-nowrap tabular-nums`} title={row.value.toLocaleString('zh-CN')}>{amount(row.value, metric)}</td>
            <td className={td}><Sparkline row={row} /></td>
            <td className={`${td} text-right whitespace-nowrap tabular-nums`}><Change value={row.value} previous={row.previous} /></td>
          </tr>)}
        </tbody>
      </table>
    </div>
  </section>;
}

function Share({ snapshot, links }: { snapshot: RankingSnapshot; links: LocalLinks }) {
  const [metric, setMetric] = useState<Metric>('calls');
  const grouped = new Map<string, number>();
  let total = 0;
  for (const { modelId, value } of snapshot[metric]) {
    grouped.set(modelId, (grouped.get(modelId) ?? 0) + value);
    total += value;
  }
  const models = [...grouped].sort((a, b) => b[1] - a[1]);
  return <section className={panel} aria-labelledby="ranking-share-title">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="ranking-share-title" className="text-lg font-semibold">Top 20 样本份额</h2>
      <label className="flex items-center gap-2 text-sm">统计指标 <select className="field" value={metric} onChange={(e) => setMetric(e.target.value === 'tokens' ? 'tokens' : 'calls')}>
        {METRIC_KEYS.map((key) => <option key={key} value={key}>{METRICS[key]}</option>)}
      </select></label>
    </div>
    <p className="mt-2 text-sm text-on-surface-variant">同一模型跨供应商相加，不合并不同版本。分母仅为当前指标 Top 20 行的用量之和，不代表词元所全站或全市场份额。</p>
    <ol className="mt-4 space-y-3">
      {models.map(([id, value]) => {
        const ratio = value / total;
        return <li key={id}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm"><ModelName id={id} links={links} /><span className="tabular-nums">{amount(value, metric)} · {percent.format(ratio)}</span></div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-container" aria-hidden="true"><div className="h-full rounded-full bg-primary" style={{ width: `${ratio * 100}%` }} /></div>
        </li>;
      })}
    </ol>
  </section>;
}

export function ModelRanking({ snapshot, localLinks }: { snapshot: RankingSnapshot; localLinks: LocalLinks }) {
  const [tab, setTab] = useState<keyof typeof TABS>('leaderboards');
  const cards = [
    ['总调用次数', snapshot.overview.calls], ['Token 总量', `${snapshot.overview.tokens} Token`],
    ['参与排名的模型资源', snapshot.overview.resources], ['平均首 Token 延迟', snapshot.overview.ttft],
  ];
  return <div className="space-y-5">
    <header className="rounded-2xl border border-line bg-gradient-to-br from-primary/10 to-surface-lowest px-5 py-6 sm:px-7">
      <span className="badge badge-neutral">第三方数据 · 7 天静态快照</span>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">模型排行</h1>
      <p className="mt-2 text-sm text-on-surface-variant">查看词元所的模型调用次数、Token 用量和环比。数据不代表本站或全市场，不自动刷新。</p>
      <p className="mt-3 text-xs text-on-surface-variant">日分桶日期：{snapshot.bucketRange}（北京时间，首尾可能为不完整日） · <a href={snapshot.sourceUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">词元所原榜 ↗</a></p>
    </header>
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="词元所平台概览">
      {cards.map(([label, value]) => <div key={label} className={panel}><dt className="text-sm text-on-surface-variant">{label}</dt><dd className="mt-2 text-xl font-bold tabular-nums sm:text-2xl">{value}</dd></div>)}
    </dl>
    <div className="flex flex-wrap gap-2" role="group" aria-label="排行视图">
      {(Object.keys(TABS) as (keyof typeof TABS)[]).map((key) => <button key={key} type="button" className={`btn ${tab === key ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={tab === key} onClick={() => setTab(key)}>{TABS[key]}</button>)}
    </div>
    {tab === 'leaderboards' && <>
      <p className="text-xs text-on-surface-variant">名次按「模型 × 供应商」保留原榜顺序。趋势：实线为本期、虚线为上期；环比与上一等长周期比较。</p>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        {METRIC_KEYS.map((metric) => <Leaderboard key={metric} metric={metric} rows={snapshot[metric]} links={localLinks} />)}
      </div>
    </>}
    {tab === 'share' && <Share snapshot={snapshot} links={localLinks} />}
    {tab === 'performance' && <section className={panel}>
      <h2 className="text-lg font-semibold">暂无分模型性能数据</h2>
      <p className="mt-2 text-sm text-on-surface-variant">这份快照只提供平台平均首 Token 延迟（{snapshot.overview.ttft}），没有各模型的延迟或成功率，无法据此排行。</p>
    </section>}
    <p className="text-xs text-on-surface-variant">概览卡照录词元所平台统计，统计范围与公开榜单不同，不等于下方榜单的求和。目前只有这份 7 天快照，不提供 24 小时或 30 天切换。</p>
  </div>;
}
