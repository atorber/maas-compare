import { openDb } from '../src/db/index';
import { importSeed, type SeedChangeEvent, type SeedCorrection } from '../src/db/seed';
import { CORRECTIONS_PATH, HISTORY_PATH, WORKER_STATE_PATH, SEED_PATH, readJson } from '../src/db/export';
import type { SeedFile, WorkerStateEntry } from '../src/db/seed';
import { historyFromGit } from './seed-history';

/**
 * 导入 data/seed.json + 变更历史 + 纠错 + Worker 状态到 SQLite。
 * 变更事件 = 人工记录的 data/history/change_events.json + 从 git 历史自动推导的每次修改。
 * 任何一条校验失败则整体不写入。
 */
const db = openDb();
const seed = readJson<SeedFile>(SEED_PATH);
const manual = readJson<SeedChangeEvent[]>(HISTORY_PATH, []);

// 静态站没有后台：seed.json 的每一次提交都由 git 历史还原成变更事件，让「变更日志」不再是空页
const generated = historyFromGit(seed);
const seen = new Set(manual.map((e) => `${e.offer}|${e.rule ?? ''}|${e.field_changed}|${e.new_value ?? ''}|${e.detected_at.slice(0, 10)}`));
const changes = [...manual, ...generated.filter((e) => !seen.has(`${e.offer}|${e.rule ?? ''}|${e.field_changed}|${e.new_value ?? ''}|${e.detected_at.slice(0, 10)}`))];

const corrections = readJson<SeedCorrection[]>(CORRECTIONS_PATH, []);
const workerState = readJson<WorkerStateEntry[]>(WORKER_STATE_PATH, []);
const summary = importSeed(db, seed, { changes, corrections, workerState });
console.log(
  `导入完成：${summary.organizations} 家机构、${summary.models} 个模型、${summary.offers} 个 offer、${summary.pricing_rules} 条报价、` +
    `${summary.service_attributes} 组服务属性、${summary.reserved_tpm_plans} 个预留套餐、${summary.change_events} 条变更（git 自动 ${generated.length} 条）、${summary.corrections} 条纠错（快照 ${seed.snapshot_date}）`,
);
db.close();
