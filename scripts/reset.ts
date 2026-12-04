import fs from 'node:fs';
import { DB_PATH, openDb } from '../src/db/index';

/** 删除数据库文件（含 -wal/-shm）并重建空库。随后需运行 npm run db:migrate。 */
const file = process.env.MAAS_DB_PATH ?? DB_PATH;
for (const f of [file, `${file}-wal`, `${file}-shm`]) {
  if (fs.existsSync(f)) fs.unlinkSync(f);
}
openDb(file).close();
console.log(`已重建空数据库：${file}`);
