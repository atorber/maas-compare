import type { SeedFile, SeedTokenPlan } from '../src/db/seed';

/**
 * 一组要写入 seed.json token_plans 的系列档位（采集器解析结果 → 种子行）。
 * upsert 语义：同一（供应商 · 受众 · 系列）整段替换 —— 名称对得上的复用 _key 与既有字段，
 * 页面上消失的档位移除，新档位按 keyPrefix 生成 _key；只动该系列，其他系列原样保留。
 */
export interface UpsertSeries {
  provider_org: string;
  audience: 'personal' | 'enterprise';
  series: string;
  /** 系列来源 _key（seed.sources），也是采集页 URL 的出处 */
  source: string;
  /** 新增档位的 _key 前缀（如 plan:qianfan-personal-） */
  keyPrefix: string;
  rows: Array<Partial<SeedTokenPlan> & { name: string }>;
}

export interface UpsertStats {
  added: number;
  updated: number;
  removed: number;
}

const ORDER = [
  '_key',
  'provider_org',
  'audience',
  'series',
  'name',
  'currency',
  'fx_rate_micro',
  'offer',
  'series_note',
  'region',
  'monthly_fee_micro',
  'promo_monthly_fee_micro',
  'monthly_tokens',
  'monthly_points',
  'bonus_points',
  'input_price_micro',
  'output_price_micro',
  'cache_hit_input_micro',
  'offpeak_multiplier_micro',
  'offpeak_window',
  'annual_discount_micro',
  'stacked_discount_micro',
  'overage_on_demand',
  'notes',
  'source',
  'verified_at',
  'verified_by',
] as const;

/** 与 export.ts buildSeedFromDb 的键序一致、省略 null 字段，保证回写后 git diff 稳定 */
function canon(row: SeedTokenPlan): SeedTokenPlan {
  const out: Record<string, unknown> = {};
  for (const key of ORDER) {
    const value = (row as unknown as Record<string, unknown>)[key];
    if (value !== undefined && value !== null) out[key] = value;
  }
  return out as unknown as SeedTokenPlan;
}

/** 比较两行是否有实质变化时忽略核实时间与核实方式 */
function stripVerified(row: SeedTokenPlan): SeedTokenPlan {
  const clone = { ...row } as Partial<SeedTokenPlan>;
  delete clone.verified_at;
  delete clone.verified_by;
  return clone as SeedTokenPlan;
}

/** 就地把若干系列的新档位合入 seed.token_plans（原地替换对应系列整段），并返回增删改计数 */
export function upsertTokenPlanSeries(seed: SeedFile, specs: UpsertSeries[], verifiedAt: string): UpsertStats {
  const all = seed.token_plans ?? (seed.token_plans = []);
  const stats: UpsertStats = { added: 0, updated: 0, removed: 0 };
  const usedKeys = new Set(all.map((p) => p._key));

  for (const spec of specs) {
    const matches = (p: SeedTokenPlan) => p.provider_org === spec.provider_org && p.audience === spec.audience && p.series === spec.series;
    const existing = all.filter(matches);
    const byName = new Map(existing.map((p) => [p.name, p]));
    const seriesNote = existing.find((p) => p.series_note != null)?.series_note ?? null;
    const fresh: SeedTokenPlan[] = [];
    let fallback = 0;

    for (const row of spec.rows) {
      const prev = byName.get(row.name);
      let key = prev?._key;
      if (!key) {
        const slug = row.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        const slugBase = `${spec.keyPrefix}${slug || 'tier'}`;
        key = slugBase;
        while (usedKeys.has(key)) key = `${slugBase}-${++fallback}`;
        usedKeys.add(key);
      }
      const merged = {
        ...prev,
        ...row,
        _key: key,
        provider_org: spec.provider_org,
        audience: spec.audience,
        series: spec.series,
        series_note: seriesNote,
        source: spec.source,
        currency: prev?.currency ?? 'CNY',
        fx_rate_micro: prev?.fx_rate_micro ?? 1_000_000,
        verified_at: verifiedAt,
        verified_by: 'auto',
      } as SeedTokenPlan;
      fresh.push(canon(merged));
      if (!prev) {
        stats.added += 1;
      } else {
        const before = stripVerified(canon(prev));
        const after = stripVerified(canon(merged));
        if (JSON.stringify(before) !== JSON.stringify(after)) stats.updated += 1;
      }
    }

    const freshNames = new Set(fresh.map((p) => p.name));
    stats.removed += existing.filter((p) => !freshNames.has(p.name)).length;

    // 用 fresh 整段替换原系列（首次出现位置保持；新系列追加到末尾），行序 = 页面档位序
    const firstIndex = all.findIndex(matches);
    const others = all.filter((p) => !matches(p));
    const insertAt = firstIndex >= 0 ? firstIndex : others.length;
    all.length = 0;
    all.push(...others.slice(0, insertAt), ...fresh, ...others.slice(insertAt));
  }
  return stats;
}

