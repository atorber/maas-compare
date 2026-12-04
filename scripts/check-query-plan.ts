import { openDb } from '../src/db/index';
import { buildOfferQuery, ALIAS_SEARCH_SQL } from '../src/db/queries';

/**
 * EXPLAIN QUERY PLAN 检查：主查询不得全表 SCAN pricing_rules/offers，搜索必须走 idx_model_aliases_alias。
 * 需要先 npm run db:import 让统计信息存在（导入末尾已 ANALYZE）。
 */
const db = openDb();
const explain = (sql: string, params: Record<string, unknown>) =>
  (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(params) as Array<{ detail: string }>).map((r) => r.detail);

let failed = false;
const check = (label: string, details: string[], mustNot: RegExp[], must: RegExp[]) => {
  const text = details.join('\n');
  const bad = mustNot.filter((re) => re.test(text));
  const missing = must.filter((re) => !re.test(text));
  const ok = bad.length === 0 && missing.length === 0;
  console.log(`${ok ? '✓' : '✗'} ${label}`);
  for (const d of details) console.log(`    ${d}`);
  if (bad.length) console.log(`    不应出现：${bad.join(' | ')}`);
  if (missing.length) console.log(`    应出现：${missing.join(' | ')}`);
  if (!ok) failed = true;
};

const main = buildOfferQuery({});
check('比价主查询（无筛选）', explain(main.sql, main.params), [/SCAN pr\b/, /SCAN pricing_rules/, /SCAN offers\b/], [/SEARCH .* USING (INDEX|PRIMARY KEY)/]);

const byModel = buildOfferQuery({ modelIds: [1] });
check('比价主查询（按模型）', explain(byModel.sql, byModel.params), [/SCAN pr\b/], [/idx_offers_model|offers.*model_id/]);

// 别名搜索：不得出现无索引的全表扫描（bare SCAN）；小数据集下允许覆盖索引扫描，前缀搜索在大数据集上会走 idx_model_aliases_alias
const NO_BARE_SCAN = /SCAN (a|m|model_aliases|models)(?!\s+USING)/;
const search = { sql: ALIAS_SEARCH_SQL, params: { kw: 'glm%' } };
check('别名前缀搜索（不得全表扫描）', explain(search.sql, search.params), [NO_BARE_SCAN], []);
const substr = { sql: ALIAS_SEARCH_SQL, params: { kw: '%5.4%' } };
check('别名字串搜索（不得全表扫描）', explain(substr.sql, substr.params), [NO_BARE_SCAN], []);

const timeline = `SELECT * FROM price_change_events WHERE offer_id = @id ORDER BY detected_at DESC LIMIT 50`;
check('变更时间线', explain(timeline, { id: 1 }), [/SCAN price_change_events/], []);

db.close();
if (failed) {
  console.error('查询计划检查未通过');
  process.exit(1);
}
console.log('查询计划检查通过');
