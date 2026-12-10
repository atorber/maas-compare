import { readJson, writeJsonStable, SEED_PATH } from '../src/db/export';
import type { SeedFile } from '../src/db/seed';
import { defaultFetcher, isAllowedByRobots, buildGrid, stripTags } from '../src/db/worker';
import { upsertTokenPlanSeries, type UpsertSeries } from './token-plan-seed';

const PROVIDER_ORG = 'org:tencent';
const PERSONAL_SOURCE = 'src:tencent-personal-plans';
const PRO_SOURCE = 'src:tencent-enterprise-pro-plans';
const LITE_SOURCE = 'src:tencent-enterprise-lite-plans';

function assertH1(page: string, title: string) {
  const heading = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(page);
  if (!heading || stripTags(heading[1]) !== title) throw new Error(`页面标题不符：${title}`);
}

function sectionSlice(html: string, level: number, title: string) {
  const headings = [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)];
  const matches = headings.filter((item) => Number(item[1]) === level && stripTags(item[2]) === title);
  if (matches.length !== 1) throw new Error(`章节缺失或重复：H${level} ${title}`);
  const heading = matches[0];
  const start = (heading.index ?? 0) + heading[0].length;
  const next = headings.find((item) => (item.index ?? 0) >= start && Number(item[1]) <= level);
  return html.slice(start, next?.index);
}

function singleTableRows(html: string, label: string, header: string[], minimum: number) {
  const tables = [...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)];
  if (tables.length !== 1) throw new Error(`章节表格数量异常：${label}`);
  const [actual, ...rows] = buildGrid(tables[0][1]).grid;
  if (
    JSON.stringify(actual) !== JSON.stringify(header) ||
    rows.length < minimum ||
    rows.some((row) => row.length !== header.length || header.some((_, column) => row[column] == null))
  ) {
    throw new Error(`表头或档位数量异常：${label}`);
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

function unique<T extends { name: string }>(rows: T[]) {
  const names = new Set(rows.map((row) => row.name));
  if (names.has('') || names.size !== rows.length) throw new Error('套餐名称缺失或重复');
  return rows;
}

function parsePersonalTier([rawName, usage, price]: string[]) {
  const name = rawName.replace(/\s+（/g, '（').trim();
  const pointsMatch = /^每订阅月\s*([\d,]+)\s*积分$/.exec(usage.trim());
  const priceMatch = /^([\d,]+(?:\.\d+)?)\s*元\/月$/.exec(price.trim());
  if (!pointsMatch || !priceMatch) throw new Error(`个人版档位格式异常：${name} | ${usage} | ${price}`);
  return { name, monthly_fee_micro: fee(priceMatch[1]), monthly_points: amount(pointsMatch[1]) };
}

export function parseTencentPersonal(page: string, minimumGeneral = 1, minimumHy = 1) {
  assertH1(page, 'Token Plan 个人版套餐概览');
  const headers = ['套餐', '用量限制', '价格', '适用场景'];
  const generalSlice = sectionSlice(sectionSlice(page, 2, '通用 Token Plan 套餐'), 3, '套餐详情');
  const hySlice = sectionSlice(sectionSlice(page, 2, 'Hy Token Plan 套餐'), 3, '套餐详情');
  return {
    general_plans: unique(singleTableRows(generalSlice, '通用 Token Plan 套餐详情', headers, minimumGeneral).map(parsePersonalTier)),
    hy_plans: unique(singleTableRows(hySlice, 'Hy Token Plan 套餐详情', headers, minimumHy).map(parsePersonalTier)),
  };
}

export function parseTencentEnterprisePro(page: string) {
  assertH1(page, 'Token Plan 企业版专业套餐');
  const details = sectionSlice(sectionSlice(page, 2, '套餐详情'), 3, '套餐规格与定价');
  const rows = singleTableRows(details, '企业版专业套餐规格与定价', ['层级', '说明'], 2);
  const specRow = rows.find(([label]) => label.trim() === '套餐规格');
  const priceRow = rows.find(([label]) => label.trim() === '刊例价');
  if (!priceRow) throw new Error('企业版专业套餐缺少刊例价行');
  const priceMatch = /^([\d,]+(?:\.\d+)?)\s*万积分售价为\s*([\d,]+(?:\.\d+)?)\s*元\/月$/.exec(priceRow[1].trim());
  if (!priceMatch) throw new Error(`企业版专业套餐刊例价格式异常：${priceRow[1]}`);
  const specMatch = specRow && /最低\s*([\d,]+(?:\.\d+)?)\s*万积分/.exec(specRow[1]);
  if (specMatch && amount(specMatch[1], 10_000) !== amount(priceMatch[1], 10_000)) {
    throw new Error(`企业版专业套餐起步规格与刊例价不一致：${specRow[1]} / ${priceRow[1]}`);
  }
  return {
    plans: [{ name: '专业套餐起步规格（广州）', monthly_fee_micro: fee(priceMatch[2]), monthly_points: amount(priceMatch[1], 10_000) }],
  };
}

export function parseTencentEnterpriseLite(page: string) {
  assertH1(page, 'Token Plan 企业版轻享套餐');
  const details = sectionSlice(page, 2, '套餐详情');
  const rows = singleTableRows(details, '企业版轻享套餐详情', ['配置项', '说明'], 2);
  const priceRow = rows.find(([label]) => label.trim() === '刊例价');
  if (!priceRow) throw new Error('企业版轻享套餐缺少刊例价行');
  const matches = [...priceRow[1].matchAll(/(广州|新加坡)[：:]\s*([\d,]+(?:\.\d+)?)\s*万\s*tokens\s*售价\s*([\d,]+(?:\.\d+)?)\s*元\/月/gi)];
  const regions = new Set(matches.map((item) => item[1]));
  if (matches.length !== 2 || !regions.has('广州') || !regions.has('新加坡')) {
    throw new Error(`企业版轻享套餐地域刊例价异常：${priceRow[1]}`);
  }
  return {
    plans: matches.map(([, region, tokensWan, priceYuan]) => ({
      name: `轻享套餐起步规格（${region}）`,
      region,
      monthly_fee_micro: fee(priceYuan),
      monthly_tokens: amount(tokensWan, 10_000),
    })),
  };
}

/**
 * 抓腾讯云个人版 / 企业版专业套餐 / 企业版轻享套餐三个页面，解析出的档位 upsert 进
 * data/seed.json 的 token_plans（REVIEW：Token Plan 不再落独立快照文件），
 * 失败的分节保留 seed.json 里的现有档位。
 */
export async function collectTencentTokenPlans() {
  const seed = readJson<SeedFile>(SEED_PATH);
  const personalUrl = seed.sources.find((s) => s._key === PERSONAL_SOURCE)?.url;
  const proUrl = seed.sources.find((s) => s._key === PRO_SOURCE)?.url;
  const liteUrl = seed.sources.find((s) => s._key === LITE_SOURCE)?.url;
  if (!personalUrl || !proUrl || !liteUrl) throw new Error(`seed.sources 缺少 ${PERSONAL_SOURCE} / ${PRO_SOURCE} / ${LITE_SOURCE}`);

  const plansOf = (audience: 'personal' | 'enterprise', series: string) =>
    (seed.token_plans ?? []).filter((p) => p.provider_org === PROVIDER_ORG && p.audience === audience && p.series === series);

  const fetchPage = async (url: string) => {
    if (!(await isAllowedByRobots(url))) throw new Error('robots.txt 禁止抓取');
    const response = await defaultFetcher(url);
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    return response.text;
  };

  const [personal, enterprisePro, enterpriseLite] = await Promise.allSettled([
    fetchPage(personalUrl).then((page) => parseTencentPersonal(page, Math.max(1, plansOf('personal', '个人版 · 通用 Token Plan').length), Math.max(1, plansOf('personal', '个人版 · Hy Token Plan').length))),
    fetchPage(proUrl).then((page) => parseTencentEnterprisePro(page)),
    fetchPage(liteUrl).then((page) => parseTencentEnterpriseLite(page)),
  ]);

  const specs: UpsertSeries[] = [];
  if (personal.status === 'fulfilled') {
    console.log(`✓ 腾讯 Token Plan 个人版：通用 ${personal.value.general_plans.length} + Hy ${personal.value.hy_plans.length} 档`);
    specs.push(
      { provider_org: PROVIDER_ORG, audience: 'personal', series: '个人版 · 通用 Token Plan', source: PERSONAL_SOURCE, keyPrefix: 'plan:tencent-general-', rows: personal.value.general_plans },
      { provider_org: PROVIDER_ORG, audience: 'personal', series: '个人版 · Hy Token Plan', source: PERSONAL_SOURCE, keyPrefix: 'plan:tencent-hy-', rows: personal.value.hy_plans },
    );
  } else {
    console.warn(`✗ 腾讯 Token Plan 个人版：${personal.reason instanceof Error ? personal.reason.message : personal.reason}，保留 seed.json 现有档位`);
  }
  if (enterprisePro.status === 'fulfilled') {
    console.log(`✓ 腾讯 Token Plan 企业版专业套餐：${enterprisePro.value.plans.length} 档`);
    specs.push({ provider_org: PROVIDER_ORG, audience: 'enterprise', series: '企业版 · 专业套餐（积分池）', source: PRO_SOURCE, keyPrefix: 'plan:tencent-enterprise-pro-', rows: enterprisePro.value.plans });
  } else {
    console.warn(`✗ 腾讯 Token Plan 企业版专业套餐：${enterprisePro.reason instanceof Error ? enterprisePro.reason.message : enterprisePro.reason}，保留 seed.json 现有档位`);
  }
  if (enterpriseLite.status === 'fulfilled') {
    console.log(`✓ 腾讯 Token Plan 企业版轻享套餐：${enterpriseLite.value.plans.length} 档`);
    specs.push({ provider_org: PROVIDER_ORG, audience: 'enterprise', series: '企业版 · 轻享套餐（Token 池 · Auto）', source: LITE_SOURCE, keyPrefix: 'plan:tencent-enterprise-lite-', rows: enterpriseLite.value.plans });
  } else {
    console.warn(`✗ 腾讯 Token Plan 企业版轻享套餐：${enterpriseLite.reason instanceof Error ? enterpriseLite.reason.message : enterpriseLite.reason}，保留 seed.json 现有档位`);
  }

  if (specs.length === 0) return false;
  const verifiedAt = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const stats = upsertTokenPlanSeries(seed, specs, verifiedAt);
  for (const spec of specs) {
    const source = seed.sources.find((s) => s._key === spec.source);
    if (source) source.captured_at = verifiedAt;
  }
  writeJsonStable(SEED_PATH, seed);
  console.log(`↻ seed.json token_plans（腾讯）：新增 ${stats.added}、更新 ${stats.updated}、移除 ${stats.removed}`);
  return true;
}

