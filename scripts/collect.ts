import path from 'node:path';
import { DB_PATH, type DB } from '../src/db/index';
import { runMigrations } from '../src/db/migrate';
import { isSourceEnabled, runWorker, type WorkerSourceConfig } from '../src/db/worker';
import {
  HISTORY_PATH,
  SEED_PATH,
  WORKER_CONFIG_PATH,
  WORKER_STATE_PATH,
  buildChangeEventsFromDb,
  buildSeedFromDb,
  buildWorkerStateFromDb,
  readJson,
  writeJsonStableBatch,
} from '../src/db/export';
import type { SeedFile } from '../src/db/seed';
import { importBundle, resetDbFile } from './import-bundle';
import { QIANFAN_PLAN_SOURCES, QIANFAN_PLAN_TRIGGER, collectQianfanTokenPlans } from './qianfan-token-plans';
import { TENCENT_PLAN_SOURCES, TENCENT_PLAN_TRIGGER, collectTencentTokenPlans } from './tencent-token-plans';
import { stalePlanResults, type PlanCollectResult } from './token-plan-seed';

/**
 * GitHub Actions 定时调用的采集入口（本地也可直接运行）：
 *   data/*.json（唯一事实源）→ 重建 SQLite → 抓取 / 提取 / 熔断 / 幂等写 → 由数据库导出 → 一次性发布
 *   data/seed.json、data/history/change_events.json、data/worker/state.json
 *
 * - 每次都从 JSON 重建派生数据库：本地或 CI 缓存里的 data/db.sqlite 可能落后于 JSON（手工改过种子、
 *   迁移已变更），绝不能用它反写 JSON。
 * - 报价来源与套餐来源的结果都先写回数据库，再统一导出，state.json 因此同时反映两类来源的采集状态。
 * - 内容无变化的文件不重写（避免空 diff）；没有启用的来源时直接退出、不回写任何文件。
 * - 所有来源都失败时仍发布 stale 状态，并以非零退出码结束，供站点展示异常。
 */

const configs = readJson<WorkerSourceConfig[]>(WORKER_CONFIG_PATH, []);
const seed = readJson<SeedFile>(SEED_PATH);

const enabled = configs.filter(isSourceEnabled);
if (enabled.length === 0) {
  console.log('data/worker/sources.json 中没有 enabled: true 的来源，跳过采集（不回写任何文件）');
  process.exit(0);
}
const isEnabled = (source: string) => enabled.some((config) => config.source === source);

// 1) 套餐采集：只修改内存中的种子对象（不落盘），结果随下一步一起入库
const planResults: PlanCollectResult[] = [];
if (isEnabled(QIANFAN_PLAN_TRIGGER)) {
  planResults.push(...(await collectQianfanTokenPlans(seed).catch((error: unknown) => stalePlanResults(QIANFAN_PLAN_SOURCES, error))));
}
if (isEnabled(TENCENT_PLAN_TRIGGER)) {
  planResults.push(...(await collectTencentTokenPlans(seed).catch((error: unknown) => stalePlanResults(TENCENT_PLAN_SOURCES, error))));
}

// 2) 从 JSON 重建派生数据库（含上一步刚采到的套餐），再运行报价采集
const db = resetDbFile(DB_PATH);
runMigrations(db);
const imported = importBundle(db, seed);
console.log(`已从 JSON 重建数据库 ${path.relative(process.cwd(), DB_PATH)}：报价 ${imported.summary.pricing_rules} 条，Token Plan ${imported.summary.token_plans} 个，变更事件 ${imported.summary.change_events} 条`);

const results = await runWorker(db, enabled);
for (const r of results) {
  // 提取 / 匹配 / 更新分开计数：提取很多但匹配很少，通常意味着页面改版或本站报价已下架
  console.log(`${r.status === 'ok' ? '✓' : '✗'} ${r.source}: ${r.status}，提取 ${r.factCount} 条，匹配 ${r.matched} 条，更新 ${r.updated} 条，变更 ${r.changes.length} 条${r.locked ? `，锁定跳过 ${r.locked} 条` : ''}${r.error ? `，错误：${r.error}` : ''}`);
  for (const c of r.changes) console.log(`    ${c.offer_seed_key}.${c.field}: ${c.old} → ${c.new}`);
}
recordPlanResults(db, planResults);
for (const r of planResults) {
  console.log(`${r.status === 'ok' ? '✓' : '✗'} ${r.source}: ${r.status}，套餐档位 ${r.factCount} 条${r.lastError ? `，错误：${r.lastError}（保留上次的档位）` : ''}`);
}

const anyOk = results.some((r) => r.status === 'ok') || planResults.some((r) => r.status === 'ok');
const snapshotDate = anyOk ? new Date().toISOString().slice(0, 10) : seed.snapshot_date;
const [seedChanged, historyChanged, workerStateChanged] = writeJsonStableBatch([
  [SEED_PATH, buildSeedFromDb(db, snapshotDate, { data_notice: seed.data_notice, fx_rates: seed.fx_rates })],
  [HISTORY_PATH, buildChangeEventsFromDb(db)],
  [WORKER_STATE_PATH, buildWorkerStateFromDb(db)],
]);
db.close();
console.log(`发布：seed.json ${seedChanged ? '已更新' : '无变化'}，history ${historyChanged ? '已更新' : '无变化'}，worker/state.json ${workerStateChanged ? '已更新' : '无变化'}`);

if (!anyOk) {
  console.error('所有来源均失败，已发布 stale 状态；请检查 data/worker/sources.json 与网络');
  process.exit(1);
}

/** 把套餐来源的结果写回 source_references，口径与报价采集一致：失败只标 stale，保留上次的事实数与抓取时间。 */
function recordPlanResults(db: DB, list: PlanCollectResult[]): void {
  const find = db.prepare<[string], { id: number }>(`SELECT id FROM source_references WHERE seed_key = ?`);
  const markOk = db.prepare(`UPDATE source_references SET fetch_status = 'ok', last_error = NULL, last_fact_count = ?, last_fetched_at = ?, captured_at = COALESCE(?, captured_at) WHERE id = ?`);
  const markStale = db.prepare(`UPDATE source_references SET fetch_status = 'stale', last_error = ? WHERE id = ?`);
  db.transaction(() => {
    for (const r of list) {
      const src = find.get(r.source);
      if (!src) continue;
      if (r.status === 'ok') markOk.run(r.factCount, r.verifiedAt, r.verifiedAt, src.id);
      else markStale.run(r.lastError, src.id);
    }
  })();
}
