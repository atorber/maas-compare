import fs from 'node:fs';
import path from 'node:path';
import { openDb } from '../src/db/index';

/** 用 VACUUM INTO 做一致性备份（不要直接 cp 正在写入的 WAL 文件）。 */
const db = openDb();
const dir = path.resolve(process.cwd(), 'backups');
fs.mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const target = path.join(dir, `backup-${stamp}.sqlite`);
db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
db.close();
console.log(`备份完成：${target}`);
