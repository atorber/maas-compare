import { openDb } from '../src/db/index';
import { importSeed, type SeedChangeEvent, type SeedCorrection } from '../src/db/seed';
import { CORRECTIONS_PATH, HISTORY_PATH, WORKER_STATE_PATH, SEED_PATH, readJson } from '../src/db/export';
import type { SeedFile, WorkerStateEntry } from '../src/db/seed';

/** 导入 data/seed.json + 变更历史 + 纠错 + Worker 状态到 SQLite。任何一条校验失败则整体不写入。 */
const db = openDb();
const seed = readJson<SeedFile>(SEED_PATH);
const changes = readJson<SeedChangeEvent[]>(HISTORY_PATH, []);
const corrections = readJson<SeedCorrection[]>(CORRECTIONS_PATH, []);
const workerState = readJson<WorkerStateEntry[]>(WORKER_STATE_PATH, []);
const summary = importSeed(db, seed, { changes, corrections, workerState });
console.log(
  `导入完成：${summary.organizations} 家机构、${summary.models} 个模型、${summary.offers} 个 offer、${summary.pricing_rules} 条报价、` +
    `${summary.service_attributes} 组服务属性、${summary.change_events} 条变更、${summary.corrections} 条纠错（快照 ${seed.snapshot_date}）`,
);
db.close();
