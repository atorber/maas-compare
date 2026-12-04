import { openDb } from '../src/db/index';
import { runMigrations } from '../src/db/migrate';

const db = openDb();
const applied = runMigrations(db);
console.log(applied.length ? `已应用迁移：${applied.map((m) => `${m.version} (${m.name})`).join(', ')}` : '无新迁移，schema 已是最新');
db.close();
