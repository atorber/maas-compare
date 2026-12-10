import fs from 'node:fs';
import path from 'node:path';
import { openDb } from '../src/db/index';
import { EXPORT_DIR, SEED_PATH, buildStaticExport, readJson, writeJsonStable } from '../src/db/export';
import type { SeedFile } from '../src/db/seed';

/** 把 SQLite 导出为运行时静态 JSON（data/export/*.json，gitignored，前端构建期 import）。 */
const db = openDb();
const seed = readJson<SeedFile>(SEED_PATH);
const data = buildStaticExport(db, seed);
fs.mkdirSync(EXPORT_DIR, { recursive: true });
for (const [name, value] of Object.entries(data)) {
  writeJsonStable(path.join(EXPORT_DIR, `${name}.json`), value);
}
const counts = (data.meta as { counts: Record<string, number> }).counts;
console.log(`静态导出完成 → ${path.relative(process.cwd(), EXPORT_DIR)}：offers ${counts.offers}、pricing_rules ${counts.pricing_rules}、reserved_plans ${counts.reserved_plans}、token_plans ${counts.token_plans}、changes ${counts.change_events}`);
db.close();
