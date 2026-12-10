import snapshot from '../../data/model-ranking.json';

// 快照数据在 data/model-ranking.json（从词元所 model-ranking 页面源码转录）。
// 这里只保留类型与派生逻辑：名次按数组顺序，供应商名称 / 地域 / 模态来自数据文件中的查找表。

export type Metric = 'calls' | 'tokens';

interface RawRow {
  model: string;
  provider_id: string;
  value: number;
  previous: number;
  points: number[];
  previous_points: number[];
}

interface RawSnapshot {
  source_url: string;
  bucket_range: string;
  overview: { calls: string; tokens: string; resources: string; ttft: string };
  providers: Record<string, string>;
  models: Record<string, string>;
  region_by_provider: Record<string, string>;
  default_region: string;
  calls: RawRow[];
  tokens: RawRow[];
}

const raw = snapshot as RawSnapshot;

export interface RankingRow {
  rank: number;
  modelId: string;
  provider: string;
  value: number;
  previous: number;
  points: number[];
  previousPoints: number[];
  region: string;
  modality: string;
}

export interface RankingSnapshot {
  sourceUrl: string;
  bucketRange: string;
  overview: { calls: string; tokens: string; resources: string; ttft: string };
  calls: RankingRow[];
  tokens: RankingRow[];
}

function rows(metric: Metric): RankingRow[] {
  return raw[metric].map((row, index) => ({
    rank: index + 1,
    modelId: row.model,
    provider: raw.providers[row.provider_id] ?? row.provider_id,
    value: row.value,
    previous: row.previous,
    points: row.points,
    previousPoints: row.previous_points,
    region: raw.region_by_provider[row.provider_id] ?? raw.default_region,
    modality: raw.models[row.model] ?? '—',
  }));
}

export const RANKING: RankingSnapshot = {
  sourceUrl: raw.source_url,
  bucketRange: raw.bucket_range,
  overview: raw.overview,
  calls: rows('calls'),
  tokens: rows('tokens'),
};

/** 快照中出现过的模型 ID，用于生成站内详情页链接。 */
export const RANKING_MODEL_IDS: string[] = Object.keys(raw.models);
