import path from 'node:path';
import { openDb } from '../src/db/index';
import { EXPORT_DIR, SEED_PATH, buildStaticExport, readJson, writeJsonStableBatch } from '../src/db/export';
import type { SeedFile } from '../src/db/seed';

/**
 * 把 SQLite 导出为运行时静态 JSON（data/export/*.json，gitignored，前端构建期 import）。
 * 所有文件先全部序列化、再逐个原子替换：生成中途出错时不会留下新旧混杂的半套数据。
 */
const db = openDb();
const seed = readJson<SeedFile>(SEED_PATH);
const data = buildStaticExport(db, seed);
const changed = writeJsonStableBatch(Object.entries(data).map(([name, value]) => [path.join(EXPORT_DIR, `${name}.json`), value] as const));
const counts = (data.meta as { counts: Record<string, number> }).counts;
console.log(
  `静态导出完成 → ${path.relative(process.cwd(), EXPORT_DIR)}（${changed.filter(Boolean).length}/${changed.length} 个文件有变化）：offers ${counts.offers}、pricing_rules ${counts.pricing_rules}、reserved_plans ${counts.reserved_plans}、token_plans ${counts.token_plans}、changes ${counts.change_events}`,
);
db.close();
