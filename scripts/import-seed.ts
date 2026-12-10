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

// 「移除类」事件必然引用已不存在的 kind（price_change_events.offer_id 是 NOT NULL 外键），
// 无法入库；这里直接跳过并提示改用软下线（status: deprecated），避免每条都刷一条告警（REVIEW 4.6）。
const removed = changes.filter((e) => e.field_changed.endsWith('_removed'));
const storable = changes.filter((e) => !e.field_changed.endsWith('_removed'));
if (removed.length) {
  console.log(`跳过 ${removed.length} 条移除类变更事件（整条删除的报价无法入库；如需在变更日志中保留历史，请把 status 改为 deprecated）`);
  for (const e of removed.slice(0, 5)) console.log(`  - ${e.field_changed}: ${e.offer}${e.rule ? ` / ${e.rule}` : ''}`);
}

const corrections = readJson<SeedCorrection[]>(CORRECTIONS_PATH, []);
const workerState = readJson<WorkerStateEntry[]>(WORKER_STATE_PATH, []);
const summary = importSeed(db, seed, { changes: storable, corrections, workerState });
console.log(
  `导入完成：${summary.organizations} 家机构、${summary.models} 个模型、${summary.offers} 个 offer、${summary.pricing_rules} 条报价、` +
    `${summary.service_attributes} 组服务属性、${summary.reserved_tpm_plans} 个预留套餐、${summary.token_plans} 个 Token Plan、${summary.change_events} 条变更（git 自动 ${generated.length} 条）、${summary.corrections} 条纠错（快照 ${seed.snapshot_date}）`,
);
db.close();
