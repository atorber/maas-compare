'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { ModelIndexItem } from '@/lib/data';
import { fmtContext } from '@/lib/format';

export function ModelCatalog({ models }: { models: (ModelIndexItem & { providerCount: number })[] }) {
  const [query, setQuery] = useState('');
  const keyword = query.trim().toLowerCase();
  const visible = models.filter((model) =>
    !keyword || [model.display_name, model.canonical_id, ...model.aliases, ...model.provider_aliases]
      .some((value) => value.toLowerCase().includes(keyword)),
  );

  return (
    <div className="flex flex-col gap-gutter-lg">
      <header className="flex flex-wrap items-end justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-ink">模型目录</h1>
          <p className="text-body-sm text-on-surface-variant">每个模型只列一次，进入详情查看本站收录的全部供应商。</p>
        </div>
        <Link href="/" className="btn btn-secondary">前往Token市场</Link>
      </header>
      <div className="flex flex-wrap items-center gap-gutter-md">
        <input type="search" aria-label="搜索模型" value={query} onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索模型名称、别名或供应商模型 ID" className="field min-w-0 w-full sm:max-w-md" />
        <span aria-live="polite" className="text-label-md text-on-surface-variant">{visible.length} 个模型</span>
      </div>
      {visible.length ? (
        <ul className="grid grid-cols-1 gap-gutter-md sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visible.map((model) => (
            <li key={model.canonical_id}>
              <Link href={`/models/${encodeURIComponent(model.canonical_id)}/`} className="flex h-full flex-col gap-gutter-md rounded border border-line bg-surface-lowest p-gutter-md hover:border-primary focus-visible:outline-2 focus-visible:outline-primary">
                <div>
                  <h2 className="break-words font-headline text-title-md text-ink">{model.display_name}</h2>
                  <p className="break-words font-mono text-mono-sm text-on-surface-variant">{model.canonical_id}</p>
                </div>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-gutter-xs text-label-md text-on-surface-variant">
                  <span>{model.context_window != null ? `${fmtContext(model.context_window)} 上下文` : '上下文未核实'}{model.modalities.includes('image') ? ' · 支持图像' : ''}</span>
                  <span className="text-primary">{model.providerCount ? `${model.providerCount} 家在售供应商` : '暂无在售报价'} →</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="rounded border border-line bg-surface-lowest p-gutter-lg text-body-sm">没有找到匹配的模型。</p>}
    </div>
  );
}
