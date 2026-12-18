import fs from 'node:fs';
import path from 'node:path';
import type { DB } from './index';

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

const MIGRATIONS_DIR = path.resolve(import.meta.dirname, 'migrations');

/** 读取 src/db/migrations/NNN_name.sql，按版本号排序。目录不存在视为错误，避免"无迁移可用"被误判为 schema 已最新。 */
export function loadMigrations(dir: string = MIGRATIONS_DIR): Migration[] {
  if (!fs.existsSync(dir)) throw new Error(`迁移目录不存在：${dir}`);
  return fs
    .readdirSync(dir)
    .filter((f) => /^\d{3,}_.*\.sql$/.test(f))
    .sort()
    .map((f) => ({
      version: parseInt(f.slice(0, 3), 10),
      name: f.replace(/\.sql$/, ''),
      sql: fs.readFileSync(path.join(dir, f), 'utf8'),
    }));
}

/**
 * 前向迁移：读取 PRAGMA user_version，依次执行所有版本大于它的脚本。
 * - 每个迁移在独立事务中执行，脚本自身负责 `PRAGMA user_version = N`。
 * - 若数据库已有版本（非全新），迁移前先 VACUUM INTO 备份到 backups/。
 * - 不做自动回滚：失败即抛错并保留现场，由人工处理。
 */
export function runMigrations(db: DB, options: { backupDir?: string; migrationsDir?: string } = {}): Migration[] {
  const current = db.pragma('user_version', { simple: true }) as number;
  const migrations = loadMigrations(options.migrationsDir);
  const pending = migrations.filter((m) => m.version > current);
  if (pending.length === 0) return [];

  if (current > 0) {
    const backupDir = options.backupDir ?? path.resolve(process.cwd(), 'backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const target = backupTarget(backupDir, current);
    db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  }

  for (const m of pending) {
    db.exec('BEGIN');
    try {
      db.exec(m.sql);
      const after = db.pragma('user_version', { simple: true }) as number;
      if (after !== m.version) {
        throw new Error(`迁移 ${m.name} 执行后 user_version=${after}，期望 ${m.version}；请确认脚本末尾有 PRAGMA user_version = ${m.version}`);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw new Error(`迁移 ${m.name} 失败（已回滚该步，不做自动降级）：${(err as Error).message}`);
    }
  }
  return pending;
}

/** 备份文件名精确到秒；同一秒内对同一版本的库再次迁移时追加序号，避免 VACUUM INTO 因目标已存在而失败。 */
function backupTarget(backupDir: string, version: number): string {
  const base = path.join(backupDir, `pre-migrate-v${version}-${stamp()}`);
  let target = `${base}.sqlite`;
  for (let n = 2; fs.existsSync(target); n++) target = `${base}.${n}.sqlite`;
  return target;
}

function stamp(): string {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}
