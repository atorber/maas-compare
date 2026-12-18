import type { Metadata } from 'next';
import { ModelRanking } from '@/components/ModelRanking';
import { MODELS } from '@/lib/data';
import { RANKING, RANKING_MODEL_IDS } from '@/lib/model-ranking';

export const metadata: Metadata = {
  title: '模型排行 - 词元社',
  description: '查看词元社公开快照中的模型调用次数、Token 用量、榜单样本份额和环比。',
  alternates: { canonical: '/model-ranking/' },
};

export default function ModelRankingPage() {
  // Only link exact canonical IDs. Similar names can denote different versions.
  const catalogIds = new Map(MODELS.map((model) => [model.canonical_id.toLowerCase(), model.canonical_id]));
  const localLinks = Object.fromEntries(RANKING_MODEL_IDS.flatMap((id) => {
    const canonical = catalogIds.get(id.toLowerCase());
    return canonical ? [[id, `/models/${encodeURIComponent(canonical)}/`]] : [];
  }));
  return <ModelRanking snapshot={RANKING} localLinks={localLinks} />;
}
