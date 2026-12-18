'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { ModelIndexItem } from '@/lib/data';
import { fmtContext } from '@/lib/format';
import { CnyPrice } from './Money';
import { IconInfo, IconRows, IconSearch, IconTable } from './icons';

export type CatalogModel = ModelIndexItem & {
  owner: string | null;
  family: string | null;
  providerNames: string[];
  /** 全部报价的数量（含已下线、过期）；为 0 表示本站尚未收录该模型的任何报价 */
  offerTotal: number;
  activeOffers: { providerId: number; direct: boolean; invoice: boolean; inputMicro: number | null; /** 最低价是否来自峰谷报价的标准价（而非按量 / 阶梯价） */ isPeakBase: boolean }[];
};

const TYPE_OPTIONS = [['all', '全部类型'], ['text', '纯文本'], ['vision', '支持图像']] as const;
const CONTEXT_OPTIONS = [[0, '全部规格'], [128_000, '≥ 128K'], [256_000, '≥ 256K'], [1_000_000, '≥ 1M']] as const;
type Sort = 'providers' | 'price' | 'context';

function Facet<T extends string | number>({ title, options, value, onChange }: {
  title: string; options: ReadonlyArray<readonly [T, string]>; value: T; onChange: (value: T) => void;
}) {
  return (
    <fieldset className="min-w-0 border-t border-line pt-gutter-sm">
      <legend className="sr-only">{title}</legend>
      <p aria-hidden="true" className="mb-gutter-xs text-label-md font-medium text-on-surface-variant">{title}</p>
      <div className="flex flex-wrap gap-gutter-xs lg:flex-col">
        {options.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)}
            className={`cursor-pointer rounded px-gutter-sm py-gutter-xs text-left text-label-md ${key === value ? 'bg-surface-high font-semibold text-primary' : 'text-ink hover:bg-surface-low'}`}>
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function ModelCatalog({ models }: { models: CatalogModel[] }) {
  const [query, setQuery] = useState('');
  const [type, setType] = useState<(typeof TYPE_OPTIONS)[number][0]>('all');
  const [family, setFamily] = useState<string>('');
  const [context, setContext] = useState<number>(0);
  const [direct, setDirect] = useState(false);
  const [invoice, setInvoice] = useState(false);
  const [sort, setSort] = useState<Sort>('providers');
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [showInfo, setShowInfo] = useState(false);
  const [showUnlisted, setShowUnlisted] = useState(false);
  // 没有任何报价的模型默认隐藏；它们只挂在模型厂商页和模型详情页上
  const unlistedCount = models.filter((model) => model.offerTotal === 0).length;
  const scoped = showUnlisted ? models : models.filter((model) => model.offerTotal > 0);
  const families = [...new Set(scoped.flatMap((model) => model.family == null ? [] : [model.family]))]
    .sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const visible = scoped.flatMap((model) => {
    const haystack = [model.display_name, model.canonical_id, model.family, model.owner, ...model.aliases, ...model.provider_aliases, ...model.providerNames]
      .join(' ').toLowerCase();
    if (!terms.every((term) => haystack.includes(term))) return [];
    if (type === 'text' && !(model.modalities.length === 1 && model.modalities[0] === 'text')) return [];
    if (type === 'vision' && !model.modalities.includes('image')) return [];
    if (family && model.family !== family) return [];
    if (context > 0 && (model.context_window ?? 0) < context) return [];
    const offers = model.activeOffers.filter((offer) => (!direct || offer.direct) && (!invoice || offer.invoice));
    if ((direct || invoice) && !offers.length) return [];
    const priced = offers.filter((offer) => offer.inputMicro != null).sort((a, b) => a.inputMicro! - b.inputMicro!);
    const best = priced[0];
    return [{ model, providerCount: new Set(offers.map((offer) => offer.providerId)).size, offerCount: offers.length, minInput: best?.inputMicro ?? null, minIsPeakBase: best?.isPeakBase ?? false }];
  }).sort((a, b) => {
    const delta = sort === 'price' ? (a.minInput ?? Infinity) - (b.minInput ?? Infinity)
      : sort === 'context' ? (b.model.context_window ?? -1) - (a.model.context_window ?? -1)
      : b.providerCount - a.providerCount;
    return delta || a.model.display_name.localeCompare(b.model.display_name, 'zh-CN');
  });

  function reset() {
    setQuery(''); setType('all'); setFamily(''); setContext(0); setDirect(false); setInvoice(false); setSort('providers');
  }

  return (
    <div className="flex flex-col gap-gutter-lg">
      <header className="flex flex-wrap items-end justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-ink">模型目录</h1>
          <p className="mt-gutter-xs text-body-sm text-on-surface-variant">按模型浏览通道与报价。每个模型只列一次，进入详情可查看各供应商的计费档位与来源。</p>
        </div>
        <button type="button" className="btn btn-secondary" aria-expanded={showInfo} aria-controls="catalog-data" onClick={() => setShowInfo(!showInfo)}>
          <IconInfo /> 数据说明
        </button>
      </header>
      <p id="catalog-data" hidden={!showInfo} className="rounded border border-line bg-surface-lowest p-gutter-md text-body-sm text-on-surface-variant">
        最低输入价取符合条件的在售报价中，已收录的按量、阶梯输入单价最低档，或峰谷报价的标准输入价（高峰时段价，闲时按供应商倍率另行折扣，未计入）；不含缓存、Batch 或订阅优惠。
        标注「峰谷标准价」的模型，其最低价来自只有峰谷计费的报价，实际闲时成本可能更低，进入详情可查看倍率。
        开启接入与合规筛选后，卡片价格和家数仅统计同时满足所选条件的报价。价格按每百万 tokens 展示，以供应商原文为准。
        本站尚未收录任何报价的模型默认不显示，可勾选「显示无报价模型」查看。
      </p>
      <div className="grid items-start gap-gutter-lg lg:grid-cols-[14rem_minmax(0,1fr)] xl:grid-cols-[16rem_minmax(0,1fr)]">
        <aside aria-label="模型筛选" className="flex flex-col gap-gutter-md rounded border border-line bg-surface-lowest p-gutter-md">
          <div className="flex items-center justify-between gap-gutter-sm">
            <span className="font-headline text-title-md text-ink" role="status">模型 {visible.length} / {scoped.length}</span>
            <button type="button" onClick={reset} className="cursor-pointer text-label-md text-primary hover:underline">重置筛选</button>
          </div>
          <Facet title="模型类型" options={TYPE_OPTIONS} value={type} onChange={setType} />
          <Facet title="模型系列" options={[[ '', '全部系列'], ...families.map((name) => [name, name] as const)]} value={family} onChange={setFamily} />
          <fieldset className="border-t border-line pt-gutter-sm">
            <legend className="sr-only">接入与合规</legend>
            <p aria-hidden="true" className="mb-gutter-xs text-label-md font-medium text-on-surface-variant">接入与合规</p>
            <div className="flex flex-wrap gap-gutter-sm text-body-sm lg:flex-col">
              <label className="flex cursor-pointer items-center gap-gutter-sm"><input type="checkbox" checked={direct} onChange={(e) => setDirect(e.target.checked)} className="accent-primary" /> 国内直连</label>
              <label className="flex cursor-pointer items-center gap-gutter-sm"><input type="checkbox" checked={invoice} onChange={(e) => setInvoice(e.target.checked)} className="accent-primary" /> 支持开票</label>
            </div>
          </fieldset>
          {unlistedCount > 0 && (
            <fieldset className="border-t border-line pt-gutter-sm">
              <legend className="sr-only">收录状态</legend>
              <label className="flex cursor-pointer items-center gap-gutter-sm text-body-sm">
                <input type="checkbox" checked={showUnlisted} onChange={(e) => setShowUnlisted(e.target.checked)} className="accent-primary" />
                显示无报价模型（{unlistedCount}）
              </label>
            </fieldset>
          )}
          <Facet title="上下文长度" options={CONTEXT_OPTIONS} value={context} onChange={setContext} />
        </aside>

        <section aria-label="模型列表" className="flex min-w-0 flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <div className="relative min-w-0 grow basis-full sm:basis-52">
              <IconSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-body-md text-on-surface-variant" />
              <input type="search" aria-label="搜索模型" value={query} onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索模型名称、ID、别名或供应商" className="field w-full pl-9" />
            </div>
            <select className="field" aria-label="排序方式" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="providers">供应商最多</option>
              <option value="price">最低输入价升序</option>
              <option value="context">上下文长度降序</option>
            </select>
            <div role="group" aria-label="展示视图" className="inline-flex rounded border border-line bg-surface-low p-0.5">
              {([['grid', '网格视图', IconTable], ['list', '列表视图', IconRows]] as const).map(([mode, label, Icon]) => (
                <button key={mode} type="button" aria-pressed={layout === mode} aria-label={label} title={label} onClick={() => setLayout(mode)}
                  className={`grid h-8 w-9 cursor-pointer place-items-center rounded text-lg ${layout === mode ? 'bg-surface-lowest text-primary shadow-sm' : 'text-on-surface-variant hover:text-ink'}`}>
                  <Icon />
                </button>
              ))}
            </div>
          </div>
          {visible.length ? (
            <ul className={layout === 'grid' ? 'grid grid-cols-1 gap-gutter-md sm:grid-cols-2 xl:grid-cols-3' : 'grid gap-gutter-sm'}>
              {visible.map(({ model, providerCount, offerCount, minInput, minIsPeakBase }) => (
                <li key={model.canonical_id}>
                  <Link href={`/models/${encodeURIComponent(model.canonical_id)}/`}
                    className={`group flex h-full flex-col gap-gutter-md rounded border border-line bg-surface-lowest p-gutter-md transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-primary ${layout === 'list' ? 'md:grid md:grid-cols-[minmax(0,1fr)_10rem_10rem] md:items-center' : ''}`}>
                    <div className="min-w-0 space-y-gutter-sm">
                      <div className="flex items-start gap-gutter-sm">
                        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded bg-surface-low font-semibold text-primary">{Array.from(model.family ?? model.display_name)[0]}</span>
                        <div className="min-w-0">
                          <h2 className="[overflow-wrap:anywhere] font-headline text-title-md text-ink group-hover:text-primary">{model.display_name}</h2>
                          {model.display_name !== model.canonical_id && <p className="[overflow-wrap:anywhere] font-mono text-mono-sm text-on-surface-variant">{model.canonical_id}</p>}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-gutter-xs">
                        {model.owner && <span className="badge badge-neutral">{model.owner}</span>}
                        {model.modalities.includes('image') ? <span className="badge badge-neutral">支持图像</span> : model.modalities.includes('text') && <span className="badge badge-neutral">文本</span>}
                        <span className="badge badge-neutral">{model.context_window != null ? `${fmtContext(model.context_window)} 上下文` : '上下文未核实'}</span>
                      </div>
                    </div>
                    <div className={layout === 'grid' ? 'mt-auto' : ''}>
                      <p className="text-label-md text-on-surface-variant">最低输入价{minIsPeakBase && <span className="ml-gutter-xs rounded bg-surface-container px-gutter-xs text-primary">峰谷标准价</span>}</p>
                      <p className="font-mono text-title-md text-ink tabular-nums"><CnyPrice micro={minInput} digits={6} />{minInput != null && <span className="font-body text-label-md text-on-surface-variant"> / 百万 tokens</span>}</p>
                    </div>
                    <div className={`flex items-center justify-between gap-gutter-sm text-label-md ${layout === 'grid' ? 'border-t border-line pt-gutter-sm' : 'border-t border-line pt-gutter-sm md:flex-col md:items-end md:border-t-0 md:pt-0'}`}>
                      <span className="text-on-surface-variant">{offerCount ? `${providerCount} 家供应商 · ${offerCount} 条在售报价` : '暂无在售报价'}</span>
                      <span className="shrink-0 text-primary">详情 <span aria-hidden="true">→</span></span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded border border-line bg-surface-lowest p-gutter-lg text-body-sm">
              没有找到匹配的模型。{' '}
              {!showUnlisted && unlistedCount > 0 && `另有 ${unlistedCount} 个没有任何报价的模型未显示，可勾选「显示无报价模型」。`}
              {' '}<button type="button" className="cursor-pointer text-primary hover:underline" onClick={reset}>清除筛选</button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
