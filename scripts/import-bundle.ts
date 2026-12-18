import fs from 'node:fs';
import { eventMergeKey } from './event-identity';
import { DB_PATH, openDb, type DB } from '../src/db/index';
import { CORRECTIONS_PATH, HISTORY_PATH, SEED_PATH, WORKER_STATE_PATH, readJson } from '../src/db/export';
import { importSeed, type ImportSummary, type SeedChangeEvent, type SeedCorrection, type SeedFile, type WorkerStateEntry } from '../src/db/seed';
import { historyFromGit } from './seed-history';

/** 删除派生数据库（含 -wal / -shm）并重建空库；随后需运行 runMigrations 与 importBundle。 */
export function resetDbFile(file: string = DB_PATH): DB {
  for (const name of [file, `${file}-wal`, `${file}-shm`]) fs.rmSync(name, { force: true });
  const db = openDb(file);
  console.log(`已重建空数据库：${file}`);
  return db;
}

/**
 * 把 data/ 下的 JSON 全量导入一个空库：seed.json + 变更历史 + 纠错 + Worker 状态。
 * 变更事件 = 人工记录的 data/history/change_events.json + 从 git 历史自动推导的每次修改。
 * 任何一条校验失败则整体不写入（importSeed 抛出 SeedValidationError）。
 *
 * @param seed 默认读取 data/seed.json；采集入口会传入「已含本轮新采套餐」的内存对象
 */
export function importBundle(db: DB, seed: SeedFile = readJson<SeedFile>(SEED_PATH)): { summary: ImportSummary; generated: number; snapshotDate: string } {
  const manual = readJson<SeedChangeEvent[]>(HISTORY_PATH, []);

  // 静态站没有后台：seed.json 的每一次提交都由 git 历史还原成变更事件，让「变更日志」不再是空页
  const generated = historyFromGit(seed);
  // 人工记录优先：同一次变动（同主体、同字段、同旧值→新值、同一天）已有人工/采集器记录时，
  // 不再追加 git 推导出的那条，避免变更日志出现重复条目（见 eventMergeKey）。
  // git 推导事件之间的去重在 historyFromGit 里用精确身份完成（REVIEW F10）。
  const seen = new Set(manual.map(eventMergeKey));
  const changes = [...manual, ...generated.filter((e) => !seen.has(eventMergeKey(e)))];

  // 「移除类」事件引用的报价 / 规则已不在种子里，入库时必然因悬空引用被丢弃（MAAS_STRICT_REFS=1 时则直接报错）。
  // 这里提前跳过并提示改用软下线（status: deprecated），让整条删除的报价在变更日志里仍有迹可循。
  const removed = changes.filter((e) => e.field_changed.endsWith('_removed'));
  const storable = changes.filter((e) => !e.field_changed.endsWith('_removed'));
  if (removed.length) {
    console.log(`跳过 ${removed.length} 条移除类变更事件（整条删除的报价无法入库；如需在变更日志中保留历史，请把 status 改为 deprecated）`);
    for (const e of removed.slice(0, 5)) console.log(`  - ${e.field_changed}: ${e.offer}${e.rule ? ` / ${e.rule}` : ''}`);
  }

  const corrections = readJson<SeedCorrection[]>(CORRECTIONS_PATH, []);
  const workerState = readJson<WorkerStateEntry[]>(WORKER_STATE_PATH, []);
  return { summary: importSeed(db, seed, { changes: storable, corrections, workerState }), generated: generated.length, snapshotDate: seed.snapshot_date };
}
