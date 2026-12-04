import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';

export type DB = Database.Database;

/** 数据库文件路径；可用环境变量 MAAS_DB_PATH 覆盖（测试时指向临时文件）。 */
export const DB_PATH = process.env.MAAS_DB_PATH ?? path.resolve(process.cwd(), 'data', 'db.sqlite');

/**
 * 打开数据库并执行初始化 PRAGMA。
 * foreign_keys 是连接级设置，必须每次打开时执行；其余三条按规格固定。
 */
export function openDb(file: string = DB_PATH): DB {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('foreign_keys = ON');
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('busy_timeout = 5000');
  return db;
}

/** 当前 UTC 时间，ISO 8601，精确到秒。 */
export function nowUtc(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}
