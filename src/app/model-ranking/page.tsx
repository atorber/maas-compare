import type { Metadata } from 'next';
import { ModelRanking } from '@/components/ModelRanking';
import { MODELS } from '@/lib/data';
import { RANKING, SOURCE_MODELS } from '@/lib/model-ranking';

export const metadata: Metadata = {
  title: '模型排行 - MaaS 比价',
  description: '查看词元所公开快照中的模型调用次数、Token 用量、榜单样本份额和环比。',
};

export default function ModelRankingPage() {
  // Only link exact canonical IDs. Similar names can denote different versions.
  const catalogIds = new Map(MODELS.map((model) => [model.canonical_id.toLowerCase(), model.canonical_id]));
  const localLinks = Object.fromEntries(Object.keys(SOURCE_MODELS).flatMap((id) => {
    const canonical = catalogIds.get(id.toLowerCase());
    return canonical ? [[id, `/models/${encodeURIComponent(canonical)}/`]] : [];
  }));
  return <ModelRanking snapshot={RANKING} localLinks={localLinks} />;
}
