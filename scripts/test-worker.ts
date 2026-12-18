import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, type DB } from '../src/db/index';
import { runMigrations } from '../src/db/migrate';
import { importSeed, type SeedFile } from '../src/db/seed';
import { extractFacts, isAllowedByRobots, isExplicitEmpty, parseCellMicro, parsePlainNumber, parseTierRange, processSource, runWorker, type Fetcher, type WorkerSourceConfig } from '../src/db/worker';
import { parseTencentEnterpriseLite, parseTencentEnterprisePro, parseTencentPersonal } from './tencent-token-plans';

/**
 * Worker 行为验证（全部使用注入的 mock fetcher，不访问网络）：
 *   单源 HTTP 失败 → stale 且不写任何数据；事实数不足 / 骤降 → 熔断；正常更新 → 写事件 + 更新报价；
 *   重复抓取幂等；新值为 NULL → 写 NULL 并记事件；多源互不影响；json 适配器 unit_scale；
 *   人工锁定的规则不被覆盖；有内容但解析不了的单元格 → 熔断不写 NULL；缺省 enabled 视为关闭。
 */
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'maas-worker-')), 'db.sqlite');
const db: DB = openDb(file);
runMigrations(db, { backupDir: path.join(path.dirname(file), 'backups') });

const seed: SeedFile = {
  snapshot_date: '2026-12-04',
  sources: [{ _key: 'src:test', url: 'https://example.test/pricing', publisher: 'Test', source_type: 'official_pricing', min_facts: 1, shrink_tolerance: 0.7 }],
  organizations: [
    { _key: 'org:test', name: '测试云', type: 'cloud', official_site: 'https://example.test' },
    { _key: 'org:test-maker', name: '测试模型厂', type: 'model_vendor' },
  ],
  models: [{ _key: 'model:glm-5.4', canonical_id: 'glm-5.4', display_name: 'GLM-5.4', owner_org: 'org:test-maker', aliases: ['GLM 5.4'] }],
  offers: [
    { _key: 'offer:test-glm54', provider_org: 'org:test', model: 'model:glm-5.4', provider_model_id: 'glm-5.4', deployment: 'public_api', direct_connect_cn: 1, invoice_support: 1, status: 'active' },
  ],
  pricing_rules: [
    {
      _key: 'rule:test-glm54-ondemand',
      offer: 'offer:test-glm54',
      billing_mode: 'on_demand',
      input_price_micro: 8000000,
      output_price_micro: 28000000,
      cache_hit_input_micro: 2000000,
      currency: 'CNY',
      fx_rate_micro: 1000000,
      source: 'src:test',
      verified_at: '2026-12-03T08:00:00Z',
      verified_by: 'manual',
    },
  ],
  service_attributes: [],
};
importSeed(db, seed);

const cfg: WorkerSourceConfig = {
  source: 'src:test',
  provider_org: 'org:test',
  adapter: 'html_table',
  enabled: true,
  columns: {
    model: ['模型'],
    input_price_micro: ['输入'],
    output_price_micro: ['输出'],
    cache_hit_input_micro: ['缓存命中'],
  },
};
const table = (input: string, cache: string) => `<html><body><table>
<tr><th>模型</th><th>输入（元/百万 tokens）</th><th>输出</th><th>缓存命中</th></tr>
<tr><td>glm-5.4</td><td>${input}</td><td>28</td><td>${cache}</td></tr>
</table></body></html>`;
const fetcherFor = (body: string, status = 200): Fetcher => async () => ({ status, text: body });
const deps = (body: string, status?: number) => ({ fetcher: fetcherFor(body, status), robots: async () => true, now: () => '2026-12-04T01:00:00Z' });
const rule = () => db.prepare(`SELECT input_price_micro, output_price_micro, cache_hit_input_micro, verified_by FROM pricing_rules WHERE seed_key = 'rule:test-glm54-ondemand'`).get() as Record<string, unknown>;
const events = () => (db.prepare(`SELECT field_changed, old_value, new_value, review_status FROM price_change_events ORDER BY id`).all() as Array<Record<string, unknown>>).map((e) => `${e.field_changed}:${e.old_value}->${e.new_value}:${e.review_status}`);
const src = () => db.prepare(`SELECT fetch_status, last_error, last_fact_count FROM source_references WHERE seed_key = 'src:test'`).get() as Record<string, unknown>;
const snapshotCount = () => (db.prepare(`SELECT COUNT(*) c FROM source_facts`).get() as { c: number }).c;

// 1. HTTP 失败 → stale，不写任何数据
let r = await processSource(db, cfg, deps('oops', 500));
assert.equal(r.status, 'stale');
assert.match(r.error!, /HTTP 500/);
assert.deepEqual(rule(), { input_price_micro: 8000000, output_price_micro: 28000000, cache_hit_input_micro: 2000000, verified_by: 'manual' });
assert.deepEqual(events(), []);
assert.equal(snapshotCount(), 0);
assert.equal((src() as { fetch_status: string }).fetch_status, 'stale');
console.log('✓ HTTP 500 → stale 且不写任何数据');

// 2. robots 禁止 → stale
r = await processSource(db, cfg, { ...deps(table('8', '2')), robots: async () => false });
assert.equal(r.status, 'stale');
assert.match(r.error!, /robots/);
console.log('✓ robots 禁止 → stale');

// 3. 事实数不足（表里没有可解析的数据行 → 0 条 < minFacts 1）→ stale
r = await processSource(db, cfg, deps('<table><tr><th>模型</th></tr></table>'));
assert.equal(r.status, 'stale');
assert.match(r.error!, /minFacts/);
assert.equal(snapshotCount(), 0);
console.log('✓ 事实数不足 → 熔断，不写数据');

// 4. 正常更新：输入 8→9，缓存命中变 "--"（NULL）
r = await processSource(db, cfg, deps(table('¥9.00 /百万 tokens', '--')));
assert.equal(r.status, 'ok');
assert.equal(r.factCount, 3);
assert.deepEqual(rule(), { input_price_micro: 9000000, output_price_micro: 28000000, cache_hit_input_micro: null, verified_by: 'auto' });
assert.deepEqual(events(), ['input_price_micro:8000000->9000000:auto_detected', 'cache_hit_input_micro:2000000->null:auto_detected']);
assert.equal(snapshotCount(), 3);
assert.deepEqual(src(), { fetch_status: 'ok', last_error: null, last_fact_count: 3 });
console.log('✓ 正常更新 → 报价更新、NULL 不沿用旧值、变更事件 auto_detected');

// 5. 重复抓取 → 幂等，无新事件
r = await processSource(db, cfg, deps(table('¥9.00 /百万 tokens', '--')));
assert.equal(r.status, 'ok');
assert.deepEqual(r.changes, []);
assert.equal(events().length, 2);
console.log('✓ 重复抓取幂等');

// 6. 从 NULL 恢复为数值 → 记录事件（old=NULL 不记，按规格 old 为 NULL 不写事件）→ 这里 old 为 NULL，所以不写事件，但报价要更新
r = await processSource(db, cfg, deps(table('¥9.00 /百万 tokens', '2')));
assert.equal(r.status, 'ok');
assert.equal((rule() as { cache_hit_input_micro: number }).cache_hit_input_micro, 2000000);
assert.equal(events().length, 2);
console.log('✓ NULL→数值：报价恢复，old 为 NULL 不写事件');

// 7. 事实数骤降 → 熔断（上次 3 条，阈值 0.7 → 低于 2 条触发）
r = await processSource(db, cfg, deps(`<table><tr><th>模型</th><th>输入</th></tr><tr><td>glm-5.4</td><td>1</td></tr></table>`));
assert.equal(r.status, 'stale');
assert.match(r.error!, /骤降/);
assert.equal((rule() as { input_price_micro: number }).input_price_micro, 9000000);
console.log('✓ 事实数骤降 → 熔断');

// 7b. 模型名大小写不敏感：官方文档页写 "GLM-5.4"，目录 provider_model_id 为 "glm-5.4"，仍应匹配
r = await processSource(db, cfg, deps(table('8', '2').replace('<td>glm-5.4</td>', '<td>GLM-5.4</td>')));
assert.equal(r.status, 'ok');
assert.equal((rule() as { input_price_micro: number }).input_price_micro, 8000000);
console.log('✓ 模型名大小写不敏感匹配（GLM-5.4 → glm-5.4）');

// 7c. 零匹配熔断：页面能提取出事实，但没有任何一条匹配本站报价（模型改名/报价下线）→ stale，不刷新报价核实时间与快照
const verifiedAt = () => (db.prepare(`SELECT verified_at FROM pricing_rules WHERE seed_key = 'rule:test-glm54-ondemand'`).get() as { verified_at: string }).verified_at;
const snapshotsBefore = db.prepare(`SELECT pricing_rule_id, field_name, value, observed_at FROM source_facts ORDER BY pricing_rule_id, field_name`).all();
const verifiedBefore = verifiedAt();
r = await processSource(db, cfg, deps(table('8', '2').replace('<td>glm-5.4</td>', '<td>unknown-model-x</td>')));
assert.equal(r.status, 'stale');
assert.equal(r.factCount, 3);
assert.match(r.error!, /没有一条匹配本站报价/);
assert.equal(verifiedAt(), verifiedBefore, '零匹配不应刷新报价的核实时间');
assert.deepEqual(db.prepare(`SELECT pricing_rule_id, field_name, value, observed_at FROM source_facts ORDER BY pricing_rule_id, field_name`).all(), snapshotsBefore, '零匹配不应写快照');
assert.equal((src() as { fetch_status: string }).fetch_status, 'stale');
// 恢复：下一轮正常抓取后来源回到 ok
r = await processSource(db, cfg, deps(table('8', '2')));
assert.equal(r.status, 'ok');
assert.equal((src() as { fetch_status: string }).fetch_status, 'ok');
console.log('✓ 零匹配 → 熔断，不刷新报价核实时间与快照');

// 7d. robots.txt 规则按路径求值：同一 origin 下 /private 被禁止、/pricing 允许（之前按域名缓存单一布尔值）
{
  const realFetch = globalThis.fetch;
  const fetched: string[] = [];
  globalThis.fetch = (async (input: string | URL) => {
    fetched.push(String(input));
    return new Response('User-agent: *\nDisallow: /private/\n\nUser-agent: bot\nDisallow: /\n', { status: 200 });
  }) as typeof fetch;
  try {
    assert.equal(await isAllowedByRobots('https://robots.test/private/page'), false);
    assert.equal(await isAllowedByRobots('https://robots.test/pricing/page'), true);
    assert.equal(await isAllowedByRobots('https://robots.test/private/deep/page'), false);
    assert.equal(await isAllowedByRobots('https://robots.test/public'), true, '不受 Disallow 前缀约束的路径应放行');
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(fetched.filter((u) => u.endsWith('/robots.txt')).length, 1, '同一 origin 的 robots.txt 只应拉取一次');
}

// 8. 多源独立：一个失败一个成功
const cfgOk: WorkerSourceConfig = { ...cfg, source: 'src:test', adapter: 'json', list_path: 'data', fields: { model: 'id', input_price_micro: 'input', output_price_micro: 'output' }, unit_scale: 1, enabled: true };
delete (cfgOk as { columns?: unknown }).columns;
const results = await runWorker(
  db,
  [
    { ...cfg, url: 'https://example.test/fail' },
    { ...cfgOk, url: 'https://example.test/json' },
  ],
  {
    robots: async () => true,
    now: () => '2026-12-04T02:00:00Z',
    fetcher: async (url) => (url.endsWith('/json') ? { status: 200, text: JSON.stringify({ data: [{ id: 'glm-5.4', input: 8.5, output: 30 }] }) } : { status: 503, text: '' }),
  },
);
assert.deepEqual(results.map((x) => x.status).sort(), ['ok', 'stale']);
assert.equal((rule() as { input_price_micro: number }).input_price_micro, 8500000);
assert.equal((rule() as { output_price_micro: number }).output_price_micro, 30000000);
assert.equal(events().length, 5); // 之前的 2 条 + 7b 的 input 9→8 + 本次 input 8→8.5、output 28→30
console.log('✓ 多源独立失败 + json 适配器 unit_scale=1');

// 9. 数值解析
assert.equal(parseCellMicro('¥8.00 /百万 tokens'), 8000000);
assert.equal(parseCellMicro('1,234.5'), 1234500000);
assert.equal(parseCellMicro('3 折', 'multiplier'), 300000);
assert.equal(parseCellMicro('1.5x', 'multiplier'), 1500000);
assert.equal(parseCellMicro('99.9%', 'percent'), 99900000);
assert.equal(parseCellMicro('--'), null);
assert.equal(parseCellMicro('暂不支持'), null);
assert.equal(parseCellMicro('不支持'), null);
assert.equal(isExplicitEmpty('不支持'), true);
assert.equal(parseCellMicro('免费'), 0);
// 元/千 tokens → 元/百万 tokens 需 ×1000（之前误按 ×1/1000 换算，价格被压低一百万倍）
assert.equal(parseCellMicro('8 元/千 tokens'), 8_000_000_000);
assert.equal(parseCellMicro('¥2 / 1K tokens'), 2_000_000_000);
assert.equal(parsePlainNumber('8元/千tokens'), 8_000);
assert.equal(parsePlainNumber('0.004元/千tokens'), 4);
assert.equal(parseCellMicro('价格面议'), null);
assert.equal(isExplicitEmpty('--'), true);
assert.equal(isExplicitEmpty('价格面议'), false);
assert.equal(extractFacts(cfg, table('8', '2')).length, 3);
console.log('✓ 数值解析');

// 10. 人工锁定：locked = 1 的规则不被采集覆盖（不更新、不记事件）
db.prepare(`UPDATE pricing_rules SET locked = 1 WHERE seed_key = 'rule:test-glm54-ondemand'`).run();
const beforeLock = rule();
const eventsBeforeLock = events().length;
r = await processSource(db, cfg, deps(table('12', '2')));
assert.equal(r.status, 'ok');
assert.equal(r.locked, 3);
assert.deepEqual(r.changes, []);
assert.deepEqual(rule(), beforeLock);
assert.equal(events().length, eventsBeforeLock);
console.log('✓ 人工锁定的规则不被覆盖');
// 解除锁定后恢复更新：input 8.5→12、output 30→28（缓存 2 不变），以锁定前的快照为基准
db.prepare(`UPDATE pricing_rules SET locked = 0 WHERE seed_key = 'rule:test-glm54-ondemand'`).run();
r = await processSource(db, cfg, deps(table('12', '2')));
assert.equal(r.locked, 0);
assert.equal((rule() as { input_price_micro: number }).input_price_micro, 12000000);
assert.equal((rule() as { output_price_micro: number }).output_price_micro, 28000000);
assert.equal(events().length, eventsBeforeLock + 2);
console.log('✓ 解除锁定后恢复更新');

// 11. 有内容但解析不了的单元格（"价格面议"）→ 整源 stale，不把价格写成 NULL；行比表头短 → 不产生事实
r = await processSource(db, cfg, deps(table('价格面议', '2')));
assert.equal(r.status, 'stale');
assert.match(r.error!, /无法解析为价格（如"价格面议"）/);
assert.equal((rule() as { input_price_micro: number }).input_price_micro, 12000000);
assert.equal(
  extractFacts(cfg, `<table><tr><th>模型</th><th>输入</th><th>输出</th><th>缓存命中</th></tr><tr><td>glm-5.4</td><td>8</td></tr></table>`).length,
  1,
);
console.log('✓ 无法解析的单元格 → 熔断不写 NULL；行缺列不产生事实');

// 12. json 字符串数值按裸数值换算（之前会被再放大 1e6）；缺省 enabled 视为关闭
const jsonFacts = extractFacts(cfgOk, JSON.stringify({ data: [{ id: 'glm-5.4', input: '8.5', output: '30' }] }));
assert.deepEqual(jsonFacts.map((f) => [f.field, f.valueMicro, f.unparsed ?? false]), [
  ['input_price_micro', 8500000, false],
  ['output_price_micro', 30000000, false],
]);
const cfgOff: WorkerSourceConfig = { ...cfg };
delete (cfgOff as { enabled?: unknown }).enabled;
assert.deepEqual(await runWorker(db, [cfgOff]), []);
console.log('✓ json 字符串数值按裸数值换算；缺省 enabled 视为关闭');

// 13. 「限时免费」也归 0（页面常见写法），不会被当成无法解析
assert.equal(parseCellMicro('限时免费'), 0);
assert.equal(parsePlainNumber('限时免费'), 0);
console.log('✓ 限时免费 → 0');

// 14. 转置表 layout=columns：模型在表头列、指标在行首；row_filter 只保留匹配的行
const transposed = `<table>
<tr><th>项目</th><th>glm-5.4</th><th>glm-5.3</th></tr>
<tr><td>输入单价</td><td>8</td><td>6</td></tr>
<tr><td>输出单价</td><td>28</td><td>22</td></tr>
<tr><td>并发限制</td><td>10</td><td>10</td></tr>
</table>`;
const cfgCols: WorkerSourceConfig = { ...cfg, layout: 'columns', row_fields: { input_price_micro: ['输入单价'], output_price_micro: ['输出单价'] } };
assert.deepEqual(
  extractFacts(cfgCols, transposed).map((f) => [f.modelText, f.field, f.valueMicro]),
  [
    ['glm-5.4', 'input_price_micro', 8000000],
    ['glm-5.3', 'input_price_micro', 6000000],
    ['glm-5.4', 'output_price_micro', 28000000],
    ['glm-5.3', 'output_price_micro', 22000000],
  ],
);
assert.equal(extractFacts({ ...cfgCols, row_filter: '输入单价' }, transposed).length, 2);
console.log('✓ 转置表 layout=columns + row_fields / row_filter');

// 15. header_rows：<td> 首行也能当表头；两行表头按列合并；默认只认 <th> 行
const tdHeader = `<table><tr><td>模型</td><td>输入</td><td>输出</td><td>缓存命中</td></tr>
<tr><td>glm-5.4</td><td>8</td><td>28</td><td>2</td></tr></table>`;
assert.equal(extractFacts({ ...cfg, header_rows: 1 }, tdHeader).length, 3);
assert.equal(extractFacts(cfg, tdHeader).length, 0);
const twoRows = `<table><tr><th>模型</th><th colspan="2">价格</th></tr>
<tr><th></th><th>输入</th><th>输出</th></tr>
<tr><td>glm-5.4</td><td>8</td><td>28</td></tr></table>`;
assert.equal(extractFacts({ ...cfg, header_rows: 2 }, twoRows).length, 2);
console.log('✓ header_rows 显式表头行 + 两行表头合并');

// 16. model_strip：去掉模型名里的脚注再匹配
const footnote = table('8', '2').replace('<td>glm-5.4</td>', '<td>glm-5.4(1)</td>');
assert.deepEqual(
  extractFacts({ ...cfg, model_strip: '\\(\\d+\\)$' }, footnote).map((f) => f.modelText),
  ['glm-5.4', 'glm-5.4', 'glm-5.4'],
);
console.log('✓ model_strip 去脚注');

// 17. markdown_table 适配器 + section 过滤
const md = `## 文本模型

| 模型 | 输入 | 输出 |
| --- | --- | --- |
| glm-5.4 | 8 | 28 |

## 视觉模型

| 模型 | 输入 |
| --- | --- |
| glm-5.3 | 6 |`;
const mdCfg: WorkerSourceConfig = { ...cfg, adapter: 'markdown_table' };
assert.equal(extractFacts({ ...mdCfg, section: '文本模型' }, md).length, 2);
assert.equal(extractFacts(mdCfg, md).length, 3);
console.log('✓ markdown_table 适配器 + section 过滤');

// 18. parseTierRange：阶梯文本 → [min, max)
assert.deepEqual(parseTierRange('0<Token≤256K'), { min: 0, max: 256_000 });
assert.deepEqual(parseTierRange('256K<Token≤1M'), { min: 256_000, max: 1_000_000 });
assert.deepEqual(parseTierRange('输入长度 (0, 512k]'), { min: 0, max: 512_000 });
assert.deepEqual(parseTierRange('输入长度 512k+'), { min: 512_000, max: null });
assert.deepEqual(parseTierRange('0-32K'), { min: 0, max: 32_000 });
assert.deepEqual(parseTierRange('>1M'), { min: 1_000_000, max: null });
assert.equal(parseTierRange('原价 6 元'), null);
console.log('✓ parseTierRange');

// 19. tier_column：阶梯列单独解析，且不污染普通事实
const tieredTable = `<table>
<tr><th>模型</th><th>单次请求的输入 Token</th><th>输入单价</th><th>输出单价</th></tr>
<tr><td>glm-tiered</td><td>0&lt;Token≤256K</td><td>2</td><td>8</td></tr>
<tr><td>glm-tiered</td><td>256K&lt;Token≤1M</td><td>6</td><td>24</td></tr>
</table>`;
const tierFacts = extractFacts(
  { ...cfg, tier_column: ['单次请求的输入 Token'] },
  tieredTable,
);
assert.deepEqual(
  tierFacts.map((f) => [f.field, f.valueMicro, f.tierMin, f.tierMax]),
  [
    ['input_price_micro', 2000000, 0, 256000],
    ['output_price_micro', 8000000, 0, 256000],
    ['input_price_micro', 6000000, 256000, 1000000],
    ['output_price_micro', 24000000, 256000, 1000000],
  ],
);
console.log('✓ tier_column 阶梯提取');

// 20. 阶梯规则按 tier_min 分别匹配，互不覆盖（同一 offer 多条 tiered 规则）
const tierDbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'maas-worker-tier-')), 'db.sqlite');
const tierDb: DB = openDb(tierDbFile);
runMigrations(tierDb, { backupDir: path.join(path.dirname(tierDbFile), 'backups') });
importSeed(tierDb, {
  ...seed,
  models: [...seed.models, { _key: 'model:glm-tiered', canonical_id: 'glm-tiered', display_name: 'GLM Tiered', owner_org: 'org:test-maker', aliases: [] }],
  offers: [...seed.offers, { _key: 'offer:test-tiered', provider_org: 'org:test', model: 'model:glm-tiered', provider_model_id: 'glm-tiered', deployment: 'public_api', direct_connect_cn: 1, invoice_support: 1, status: 'active' }],
  pricing_rules: [
    ...seed.pricing_rules,
    { _key: 'rule:test-tiered-0-256k', offer: 'offer:test-tiered', billing_mode: 'tiered', tier_min_tokens: 0, tier_max_tokens: 256000, input_price_micro: 9999999, output_price_micro: 9999999, currency: 'CNY', fx_rate_micro: 1000000, source: 'src:test', verified_at: '2026-12-03T08:00:00Z', verified_by: 'manual' },
    { _key: 'rule:test-tiered-256k-1m', offer: 'offer:test-tiered', billing_mode: 'tiered', tier_min_tokens: 256000, tier_max_tokens: 1000000, input_price_micro: 9999999, output_price_micro: 9999999, currency: 'CNY', fx_rate_micro: 1000000, source: 'src:test', verified_at: '2026-12-03T08:00:00Z', verified_by: 'manual' },
  ],
});
const tierCfg: WorkerSourceConfig = { ...cfg, tier_column: ['单次请求的输入 Token'] };
const tierResult = await processSource(tierDb, tierCfg, deps(tieredTable));
assert.equal(tierResult.status, 'ok');
const tierRule = (k: string) => tierDb.prepare(`SELECT input_price_micro, output_price_micro FROM pricing_rules WHERE seed_key = ?`).get(k);
assert.deepEqual(tierRule('rule:test-tiered-0-256k'), { input_price_micro: 2000000, output_price_micro: 8000000 });
assert.deepEqual(tierRule('rule:test-tiered-256k-1m'), { input_price_micro: 6000000, output_price_micro: 24000000 });
assert.equal(tierResult.factCount, 4);
tierDb.close();
for (const f of [tierDbFile, `${tierDbFile}-wal`, `${tierDbFile}-shm`]) if (fs.existsSync(f)) fs.unlinkSync(f);
console.log('✓ 阶梯规则按 tier_min 分别匹配，不互相覆盖');

const qianfanCfg: WorkerSourceConfig = { ...cfg, adapter: 'qianfan_pricing' };
const qianfanTable = (id: string, rows: string) => `<h4 id="${id}">按量后付费</h4><table>
<tr><td>模型名称</td><td>版本名称</td><td>服务内容</td><td>子项</td><td>在线推理</td><td>单位</td></tr>${rows}</table>`;
const qianfanRows = `<tr><td rowspan="3">Flash</td><td rowspan="3">Flash-1017</td><td rowspan="3">推理服务</td><td>输入（高峰时段：8:00-22:00）</td><td>活动价：0.001 原价：0.002</td><td>元/千tokens</td></tr>
<tr><td>输出（空闲时段：22:00-次日8:00）</td><td>0.004</td><td>元/千tokens</td></tr>
<tr><td>ERNIE</td><td>ERNIE-5.1</td><td>推理服务</td><td>输入（32k&lt;输入&lt;=128k）</td><td>0.006</td><td>元/千tokens</td></tr>`;
const qianfanPage = (rows = qianfanRows) => qianfanTable('按量后付费', qianfanRows) + qianfanTable('按量后付费-1', '') + qianfanTable('按量后付费-2', rows);
assert.deepEqual(extractFacts(qianfanCfg, qianfanPage()).map((f) => [f.modelText, f.billingMode, f.valueMicro, f.tierMin, f.tierMax]), [
  ['flash-1017', 'peak_offpeak', 2000000, undefined, undefined],
  ['ernie-5.1', 'tiered', 6000000, 32000, 128000],
]);
assert.throws(() => extractFacts(qianfanCfg, qianfanPage(qianfanRows.replace('原价：0.002', '原价：0.003'))), /同版本报价不一致/);
assert.throws(() => extractFacts(qianfanCfg, qianfanTable('按量后付费', qianfanRows)), /缺少章节/);
// 残缺行（单元格少于表头、含空单元格）应被跳过，完整行照常采集，不再整源熔断
const qianfanWithBroken = `<tr><td>残缺</td><td>broken-1</td><td>推理服务</td><td>输入</td></tr>` + qianfanRows;
assert.deepEqual(extractFacts(qianfanCfg, qianfanPage(qianfanWithBroken)).map((f) => [f.modelText, f.billingMode, f.valueMicro, f.tierMin, f.tierMax]), [
  ['flash-1017', 'peak_offpeak', 2000000, undefined, undefined],
  ['ernie-5.1', 'tiered', 6000000, 32000, 128000],
]);
console.log('✓ 千帆纵向报价：原价、峰谷、阶梯、跨表去重、残缺行跳过和改版熔断');

const tencentCfg: WorkerSourceConfig = { ...cfg, adapter: 'tencent_pricing' };
const tencentHeader = `<tr><td>模型名称</td><td>model（调用参数）</td><td>条件 （token）</td><td>峰谷计费</td><td>推理输入 （元/百万 tokens）</td><td>推理输出 （元/百万 tokens）</td><td>缓存命中 （元/百万 tokens）</td><td>缓存写入-5min（元/百万 tokens）</td><td>缓存写入-1h（元/百万 tokens）</td></tr>`;
const tencentPage = (rows: string) => `<h1>模型价格</h1><h2>在线推理场景</h2><h3>语言模型</h3><h4>按 Token 计费（后付费）</h4><table>${tencentHeader}${rows}</table>`;
const tencentRows = `<tr><td>Hy4</td><td>hy4</td><td>-</td><td>-</td><td>6</td><td>18</td><td>0.3</td><td>-</td><td>-</td></tr>
<tr><td>Hy-MT3-Pro</td><td>hy-mt3-pro hy-mt2-pro</td><td>-</td><td>-</td><td>0.5</td><td>2</td><td>-</td><td>-</td><td>-</td></tr>
<tr><td>DeepSeek-V4.1-Flash</td><td>deepseek-v4.1-flash</td><td>-</td><td>空闲时段</td><td>1</td><td>4</td><td>0.02</td><td>-</td><td>-</td></tr>
<tr><td>DeepSeek-V4.1-Flash</td><td>deepseek-v4.1-flash</td><td>-</td><td>高峰时段</td><td>2</td><td>8</td><td>0.04</td><td>-</td><td>-</td></tr>
<tr><td>MiniMax-M3</td><td>minimax-m3</td><td>输入长度（0, 512k]</td><td>-</td><td>2.1</td><td>8.4</td><td>0.42</td><td>-</td><td>-</td></tr>
<tr><td>MiniMax-M3</td><td>minimax-m3</td><td>输入长度 512k+</td><td>-</td><td>4.2</td><td>16.8</td><td>0.84</td><td>-</td><td>-</td></tr>`;
assert.deepEqual(
  extractFacts(tencentCfg, tencentPage(tencentRows)).map((f) => [f.modelText, f.field, f.billingMode, f.valueMicro, f.tierMin, f.tierMax]),
  [
    ['hy4', 'input_price_micro', 'on_demand', 6000000, null, null],
    ['hy4', 'output_price_micro', 'on_demand', 18000000, null, null],
    ['hy4', 'cache_hit_input_micro', 'on_demand', 300000, null, null],
    ['hy-mt3-pro', 'input_price_micro', 'on_demand', 500000, null, null],
    ['hy-mt2-pro', 'input_price_micro', 'on_demand', 500000, null, null],
    ['hy-mt3-pro', 'output_price_micro', 'on_demand', 2000000, null, null],
    ['hy-mt2-pro', 'output_price_micro', 'on_demand', 2000000, null, null],
    ['hy-mt3-pro', 'cache_hit_input_micro', 'on_demand', null, null, null],
    ['hy-mt2-pro', 'cache_hit_input_micro', 'on_demand', null, null, null],
    ['deepseek-v4.1-flash', 'input_price_micro', 'peak_offpeak', 2000000, null, null],
    ['deepseek-v4.1-flash', 'output_price_micro', 'peak_offpeak', 8000000, null, null],
    ['deepseek-v4.1-flash', 'cache_hit_input_micro', 'peak_offpeak', 40000, null, null],
    ['minimax-m3', 'input_price_micro', 'tiered', 2100000, 0, 512000],
    ['minimax-m3', 'output_price_micro', 'tiered', 8400000, 0, 512000],
    ['minimax-m3', 'cache_hit_input_micro', 'tiered', 420000, 0, 512000],
    ['minimax-m3', 'input_price_micro', 'tiered', 4200000, 512000, null],
    ['minimax-m3', 'output_price_micro', 'tiered', 16800000, 512000, null],
    ['minimax-m3', 'cache_hit_input_micro', 'tiered', 840000, 512000, null],
  ],
);
assert.throws(() => extractFacts(tencentCfg, '<h1>模型价格</h1>'), /章节缺失/);
assert.throws(() => extractFacts(tencentCfg, tencentPage(tencentRows).replace('缓存命中', '缓存')), /表头变更/);
assert.throws(() => extractFacts(tencentCfg, tencentPage('<tr><td>X</td><td>x</td><td>未知区间</td><td>-</td><td>1</td><td>2</td><td>-</td><td>-</td><td>-</td></tr>')), /阶梯条件无法识别/);
assert.throws(
  () => extractFacts(tencentCfg, tencentPage(`<tr><td>Hy4</td><td>hy4</td><td>-</td><td>-</td><td>6</td><td>18</td><td>0.3</td><td>-</td><td>-</td></tr><tr><td>Hy4</td><td>hy4</td><td>-</td><td>-</td><td>7</td><td>18</td><td>0.3</td><td>-</td><td>-</td></tr>`)),
  /报价不一致/,
);
console.log('✓ 腾讯报价适配器：按量、峰谷、多 ID 拆分、阶梯与改版熔断');

const tencentPersonalHtml = `<h1>Token Plan 个人版套餐概览</h1>
<h2>通用 Token Plan 套餐</h2><h3>套餐详情</h3><table>
<tr><td>套餐</td><td>用量限制</td><td>价格</td><td>适用场景</td></tr>
<tr><td>体验套餐 （Lite）</td><td>每订阅月 780 积分</td><td>39元/月</td><td>入门</td></tr>
</table>
<h2>Hy Token Plan 套餐</h2><h3>套餐详情</h3><table>
<tr><td>套餐</td><td>用量限制</td><td>价格</td><td>适用场景</td></tr>
<tr><td>体验套餐 （Lite）</td><td>每订阅月 560 积分</td><td>28元/月</td><td>入门</td></tr>
</table>`;
assert.deepEqual(parseTencentPersonal(tencentPersonalHtml, 1, 1), {
  general_plans: [{ name: '体验套餐（Lite）', monthly_fee_micro: 39000000, monthly_points: 780 }],
  hy_plans: [{ name: '体验套餐（Lite）', monthly_fee_micro: 28000000, monthly_points: 560 }],
});
assert.throws(() => parseTencentPersonal(tencentPersonalHtml, 2, 1), /档位数量异常/);

const tencentEntProHtml = `<h1>Token Plan 企业版专业套餐</h1><h2>套餐详情</h2><h3>套餐规格与定价</h3><table>
<tr><td>层级</td><td>说明</td></tr>
<tr><td>套餐规格</td><td>单次购买最低 5 万积分</td></tr>
<tr><td>刊例价</td><td>5 万积分售价为 500 元/月</td></tr>
</table>`;
assert.deepEqual(parseTencentEnterprisePro(tencentEntProHtml), {
  plans: [{ name: '专业套餐起步规格（广州）', monthly_fee_micro: 500000000, monthly_points: 50000 }],
});
assert.throws(() => parseTencentEnterprisePro(tencentEntProHtml.replace('500 元/月', '价格面议')), /刊例价格式异常/);

const tencentEntLiteHtml = `<h1>Token Plan 企业版轻享套餐</h1><h2>套餐详情</h2><table>
<tr><td>配置项</td><td>说明</td></tr>
<tr><td>套餐规格</td><td>单次购买最低 5,000 万 tokens</td></tr>
<tr><td>刊例价</td><td>广州： 5,000 万 tokens 售价 100 元/月 新加坡：5,000 万 tokens 售价 130 元/月</td></tr>
</table>`;
assert.deepEqual(parseTencentEnterpriseLite(tencentEntLiteHtml), {
  plans: [
    { name: '轻享套餐起步规格（广州）', region: '广州', monthly_fee_micro: 100000000, monthly_tokens: 50000000 },
    { name: '轻享套餐起步规格（新加坡）', region: '新加坡', monthly_fee_micro: 130000000, monthly_tokens: 50000000 },
  ],
});
assert.throws(() => parseTencentEnterpriseLite(tencentEntLiteHtml.replace('新加坡：5,000 万 tokens 售价 130 元/月', '')), /地域刊例价异常/);
console.log('✓ 腾讯 Token Plan 解析：个人版双系列与企业版专业/轻享套餐');

db.close();
for (const f of [file, `${file}-wal`, `${file}-shm`]) if (fs.existsSync(f)) fs.unlinkSync(f);
console.log('\nWorker 测试全部通过');
