import { defaultFetcher, isAllowedByRobots, buildGrid, stripTags } from '../src/db/worker';
import { readJson, writeJsonStable } from '../src/db/export';
import type snapshot from '../data/qianfan-token-plans.json';

const path = 'data/qianfan-token-plans.json';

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

export async function collectQianfanTokenPlans() {
  const previous = readJson<typeof snapshot>(path);
  const fetchPage = async (url: string, title: string) => {
    if (!(await isAllowedByRobots(url))) throw new Error('robots.txt 禁止抓取');
    const response = await defaultFetcher(url);
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    const heading = /<h1\b[^>]*class="post__title"[^>]*>([\s\S]*?)<\/h1>/i.exec(response.text);
    if (!heading || stripTags(heading[1]) !== title) throw new Error(`页面标题不符：${title}`);
    return response.text;
  };
  const [personal, enterprise] = await Promise.allSettled([
    fetchPage(previous.personal.source, 'Token Plan 个人版').then((page) => ({ plans: parseQianfanPersonal(page, previous.personal.plans.length) })),
    fetchPage(previous.enterprise.source, 'Token Plan 企业版').then((page) => parseQianfanEnterprise(page, previous.enterprise.seats.length, previous.enterprise.shared_point_packs.length)),
  ]);
  const verified_at = new Date().toISOString();
  const results = [['个人版', personal], ['企业版', enterprise]] as const;
  for (const [label, result] of results) {
    if (result.status === 'fulfilled') console.log(`✓ 千帆 Token Plan ${label}：${Object.values(result.value).map((rows) => rows.length).join(' + ')} 档`);
    else console.warn(`✗ 千帆 Token Plan ${label}：${result.reason instanceof Error ? result.reason.message : result.reason}，保留上次快照`);
  }
  const anyOk = results.some(([, result]) => result.status === 'fulfilled');
  if (anyOk) writeJsonStable(path, {
    ...previous,
    personal: personal.status === 'fulfilled' ? { ...previous.personal, verified_at, ...personal.value } : previous.personal,
    enterprise: enterprise.status === 'fulfilled' ? { ...previous.enterprise, verified_at, ...enterprise.value } : previous.enterprise,
  });
  return anyOk;
}
