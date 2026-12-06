import { defaultFetcher, isAllowedByRobots, buildGrid, stripTags } from '../src/db/worker';
import { readJson, writeJsonStable } from '../src/db/export';
import type snapshot from '../data/tencent-token-plans.json';

const path = 'data/tencent-token-plans.json';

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

export async function collectTencentTokenPlans() {
  const previous = readJson<typeof snapshot>(path);
  const fetchPage = async (url: string) => {
    if (!(await isAllowedByRobots(url))) throw new Error('robots.txt 禁止抓取');
    const response = await defaultFetcher(url);
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    return response.text;
  };
  const [personal, enterprisePro, enterpriseLite] = await Promise.allSettled([
    fetchPage(previous.personal.source).then((page) => parseTencentPersonal(page, previous.personal.general_plans.length, previous.personal.hy_plans.length)),
    fetchPage(previous.enterprise.pro.source).then((page) => parseTencentEnterprisePro(page)),
    fetchPage(previous.enterprise.lite.source).then((page) => parseTencentEnterpriseLite(page)),
  ]);
  const verified_at = new Date().toISOString();
  const logs = [
    ['个人版', personal, (value: ReturnType<typeof parseTencentPersonal>) => `${value.general_plans.length} + ${value.hy_plans.length}`],
    ['企业版专业套餐', enterprisePro, (value: ReturnType<typeof parseTencentEnterprisePro>) => `${value.plans.length}`],
    ['企业版轻享套餐', enterpriseLite, (value: ReturnType<typeof parseTencentEnterpriseLite>) => `${value.plans.length}`],
  ] as const;
  for (const [label, result, format] of logs) {
    if (result.status === 'fulfilled') console.log(`✓ 腾讯 Token Plan ${label}：${format(result.value as never)} 档`);
    else console.warn(`✗ 腾讯 Token Plan ${label}：${result.reason instanceof Error ? result.reason.message : result.reason}，保留上次快照`);
  }
  const anyOk = [personal, enterprisePro, enterpriseLite].some((item) => item.status === 'fulfilled');
  if (anyOk) {
    writeJsonStable(path, {
      ...previous,
      personal: personal.status === 'fulfilled' ? { ...previous.personal, verified_at, ...personal.value } : previous.personal,
      enterprise: {
        pro: enterprisePro.status === 'fulfilled' ? { ...previous.enterprise.pro, verified_at, ...enterprisePro.value } : previous.enterprise.pro,
        lite: enterpriseLite.status === 'fulfilled' ? { ...previous.enterprise.lite, verified_at, ...enterpriseLite.value } : previous.enterprise.lite,
      },
    });
  }
  return anyOk;
}
