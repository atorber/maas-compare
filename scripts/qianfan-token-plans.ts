import { readJson, writeJsonStable, SEED_PATH } from '../src/db/export';
import type { SeedFile } from '../src/db/seed';
import { defaultFetcher, isAllowedByRobots, buildGrid, stripTags } from '../src/db/worker';
import { upsertTokenPlanSeries, type UpsertSeries } from './token-plan-seed';

const PROVIDER_ORG = 'org:baidu-qianfan';
const PERSONAL_SOURCE = 'src:qianfan-personal-plans';
const ENTERPRISE_SOURCE = 'src:qianfan-enterprise-plans';

function rowsAt(page: string, id: string, header: string[], minimum: number) {
  const headings = [...page.matchAll(/<(h[1-6])\b([^>]*)>[\s\S]*?<\/\1>/gi)];
  const matches = headings.filter((heading) => new RegExp(`\\bid="${id}"`).test(heading[2]));
  if (matches.length !== 1) throw new Error(`章节缺失或重复：${id}`);
  const heading = matches[0];
  const start = heading.index + heading[0].length;
  const next = headings.find((item) => item.index >= start && Number(item[1][1]) <= Number(heading[1][1]));
  const tables = [...page.slice(start, next?.index).matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)];
  if (tables.length !== 1) throw new Error(`章节表格数量异常：${id}`);
  const [actual, ...rows] = buildGrid(tables[0][1]).grid;
  if (JSON.stringify(actual) !== JSON.stringify(header) || rows.length < minimum || rows.some((row) => row.length !== header.length || header.some((_, column) => row[column] == null))) {
    throw new Error(`表头或档位数量异常：${id}`);
  }
  return rows;
}

function amount(text: string, scale = 1) {
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(text)) throw new Error(`无法识别数值：${text}`);
  const [whole, fraction = ''] = text.replaceAll(',', '').split('.');
  const numerator = BigInt(whole + fraction) * BigInt(scale);
  const denominator = 10n ** BigInt(fraction.length);
  const result = Number(numerator / denominator);
  if (numerator % denominator || !Number.isSafeInteger(result)) throw new Error(`数值超出精度：${text}`);
  return result;
}

const fee = (text: string) => amount(text, 1_000_000);
const empty = (text: string) => /^[-—–]+$/.test(text);

function unique<T extends { name: string }>(rows: T[]) {
  const names = new Set(rows.map((row) => row.name));
  if (names.has('') || names.size !== rows.length) throw new Error('套餐名称缺失或重复');
  return rows;
}

export function parseQianfanPersonal(page: string, minimum = 1) {
  return unique(rowsAt(page, '套餐定价', ['套餐类型', '月度Token额度（单位：Tokens）', '月度积分额度（单位：个）', '价格（元/月）'], minimum)
    .map(([name, tokens, points, price]) => {
      const scale = tokens.endsWith('亿') ? 100_000_000 : tokens.endsWith('万') ? 10_000 : 1;
      return { name, monthly_fee_micro: fee(price), monthly_tokens: empty(tokens) ? null : amount(tokens.replace(/[亿万]$/, ''), scale), monthly_points: amount(points) };
    }));
}

export function parseQianfanEnterprise(page: string, minimumSeats = 1, minimumPacks = 1) {
  const seats = unique(rowsAt(page, '席位定价', ['席位类型', '月度额度（单位：积分）', '原价（元/月）', '活动价（元/月）', '适用场景'], minimumSeats)
    .map(([name, points, price, promo]) => {
      const parts = points.split(/\s*\+\s*赠送\s*/);
      if (parts.length > 2) throw new Error(`席位积分格式异常：${points}`);
      const [base, bonus] = parts;
      return { name, monthly_fee_micro: fee(price), advertised_promo_monthly_fee_micro: empty(promo) ? null : fee(promo), monthly_points: amount(base), advertised_bonus_points: bonus == null ? null : amount(bonus) };
    }));
  const shared_point_packs = unique(rowsAt(page, '共享积分包定价', ['类型', '规格', '额度（积分）', '原价（元/月）'], minimumPacks)
    .map(([type, name, points, price]) => {
      if (type !== '共享积分包') throw new Error(`积分包类型异常：${type}`);
      return { name, monthly_fee_micro: fee(price), points: amount(points) };
    }));
  return { seats, shared_point_packs };
}

/**
 * 抓千帆个人版 / 企业版两个页面，解析出的档位 upsert 进 data/seed.json 的 token_plans
 * （REVIEW：Token Plan 不再落独立快照文件），失败的分节保留 seed.json 里的现有档位。
 */
export async function collectQianfanTokenPlans() {
  const seed = readJson<SeedFile>(SEED_PATH);
  const personalUrl = seed.sources.find((s) => s._key === PERSONAL_SOURCE)?.url;
  const enterpriseUrl = seed.sources.find((s) => s._key === ENTERPRISE_SOURCE)?.url;
  if (!personalUrl || !enterpriseUrl) throw new Error(`seed.sources 缺少 ${PERSONAL_SOURCE} / ${ENTERPRISE_SOURCE}`);

  const plansOf = (audience: 'personal' | 'enterprise', series: string) =>
    (seed.token_plans ?? []).filter((p) => p.provider_org === PROVIDER_ORG && p.audience === audience && p.series === series);

  const fetchPage = async (url: string, title: string) => {
    if (!(await isAllowedByRobots(url))) throw new Error('robots.txt 禁止抓取');
    const response = await defaultFetcher(url);
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    const heading = /<h1\b[^>]*class="post__title"[^>]*>([\s\S]*?)<\/h1>/i.exec(response.text);
    if (!heading || stripTags(heading[1]) !== title) throw new Error(`页面标题不符：${title}`);
    return response.text;
  };

  const [personal, enterprise] = await Promise.allSettled([
    fetchPage(personalUrl, 'Token Plan 个人版').then((page) => parseQianfanPersonal(page, Math.max(1, plansOf('personal', '个人版').length))),
    fetchPage(enterpriseUrl, 'Token Plan 企业版').then((page) =>
      parseQianfanEnterprise(page, Math.max(1, plansOf('enterprise', '企业版席位').length), Math.max(1, plansOf('enterprise', '企业版共享积分包').length)),
    ),
  ]);

  const specs: UpsertSeries[] = [];
  if (personal.status === 'fulfilled') {
    console.log(`✓ 千帆 Token Plan 个人版：${personal.value.length} 档`);
    specs.push({ provider_org: PROVIDER_ORG, audience: 'personal', series: '个人版', source: PERSONAL_SOURCE, keyPrefix: 'plan:qianfan-personal-', rows: personal.value });
  } else {
    console.warn(`✗ 千帆 Token Plan 个人版：${personal.reason instanceof Error ? personal.reason.message : personal.reason}，保留 seed.json 现有档位`);
  }
  if (enterprise.status === 'fulfilled') {
    console.log(`✓ 千帆 Token Plan 企业版：席位 ${enterprise.value.seats.length} + 共享积分包 ${enterprise.value.shared_point_packs.length} 档`);
    specs.push(
      {
        provider_org: PROVIDER_ORG,
        audience: 'enterprise',
        series: '企业版席位',
        source: ENTERPRISE_SOURCE,
        keyPrefix: 'plan:qianfan-seat-',
        rows: enterprise.value.seats.map((row) => ({
          name: row.name,
          monthly_fee_micro: row.monthly_fee_micro,
          promo_monthly_fee_micro: row.advertised_promo_monthly_fee_micro,
          monthly_points: row.monthly_points,
          bonus_points: row.advertised_bonus_points,
        })),
      },
      {
        provider_org: PROVIDER_ORG,
        audience: 'enterprise',
        series: '企业版共享积分包',
        source: ENTERPRISE_SOURCE,
        keyPrefix: 'plan:qianfan-pack-',
        rows: enterprise.value.shared_point_packs.map((row) => ({ name: row.name, monthly_fee_micro: row.monthly_fee_micro, monthly_points: row.points })),
      },
    );
  } else {
    console.warn(`✗ 千帆 Token Plan 企业版：${enterprise.reason instanceof Error ? enterprise.reason.message : enterprise.reason}，保留 seed.json 现有档位`);
  }

  if (specs.length === 0) return false;
  const verifiedAt = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const stats = upsertTokenPlanSeries(seed, specs, verifiedAt);
  for (const spec of specs) {
    const source = seed.sources.find((s) => s._key === spec.source);
    if (source) source.captured_at = verifiedAt;
  }
  writeJsonStable(SEED_PATH, seed);
  console.log(`↻ seed.json token_plans（千帆）：新增 ${stats.added}、更新 ${stats.updated}、移除 ${stats.removed}`);
  return true;
}

