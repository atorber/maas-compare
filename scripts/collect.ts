import { openDb } from '../src/db/index';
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
  writeJsonStable,
} from '../src/db/export';
import type { SeedFile } from '../src/db/seed';
import { collectQianfanTokenPlans } from './qianfan-token-plans';
import { collectTencentTokenPlans } from './tencent-token-plans';

/**
 * GitHub Actions 定时调用的采集入口：
 *   data/worker/sources.json → 抓取/提取/熔断/幂等写 → 回写 data/seed.json、data/history/change_events.json、data/worker/state.json
 * 文件内容无变化时不写入（避免仓库出现空 diff）；没有启用的来源时直接退出、不回写任何文件；
 * 全部来源都失败时以非零退出码提示配置或网络故障（状态文件已回写为 stale，供站点展示）。
 */
const db = openDb();
const configs = readJson<WorkerSourceConfig[]>(WORKER_CONFIG_PATH, []);
const seed = readJson<SeedFile>(SEED_PATH);

const enabled = configs.filter(isSourceEnabled);
if (enabled.length === 0) {
  console.log('data/worker/sources.json 中没有 enabled: true 的来源，跳过采集（不回写任何文件）');
  db.close();
  process.exit(0);
}

const results = await runWorker(db, enabled);
for (const r of results) {
  console.log(`${r.status === 'ok' ? '✓' : '✗'} ${r.source}: ${r.status}，事实 ${r.factCount} 条，变更 ${r.changes.length} 条${r.locked ? `，锁定跳过 ${r.locked} 条` : ''}${r.error ? `，错误：${r.error}` : ''}`);
  for (const c of r.changes) console.log(`    ${c.offer_seed_key}.${c.field}: ${c.old} → ${c.new}`);
}

const anyOk = results.some((r) => r.status === 'ok');
const snapshotDate = anyOk ? new Date().toISOString().slice(0, 10) : seed.snapshot_date;
const changed = {
  seed: writeJsonStable(SEED_PATH, buildSeedFromDb(db, snapshotDate, { data_notice: seed.data_notice, fx_rates: seed.fx_rates })),
  history: writeJsonStable(HISTORY_PATH, buildChangeEventsFromDb(db)),
  workerState: writeJsonStable(WORKER_STATE_PATH, buildWorkerStateFromDb(db)),
};
console.log(`回写：seed.json ${changed.seed ? '已更新' : '无变化'}，history ${changed.history ? '已更新' : '无变化'}，worker/state.json ${changed.workerState ? '已更新' : '无变化'}`);
db.close();

const qianfanPlanOk = enabled.some((config) => config.source === 'src:baidu-model-pricing')
  ? await collectQianfanTokenPlans().catch((error: unknown) => {
      console.warn('千帆 Token Plan 快照采集失败', error);
      return false;
    })
  : false;

const tencentPlanOk = enabled.some((config) => config.source === 'src:tencent-pricing')
  ? await collectTencentTokenPlans().catch((error: unknown) => {
      console.warn('腾讯 Token Plan 快照采集失败', error);
      return false;
    })
  : false;

if (!anyOk && !qianfanPlanOk && !tencentPlanOk) {
  console.error('所有来源均失败，请检查 data/worker/sources.json 与网络');
  process.exit(1);
}
