import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { EXPORT_DIR, STATIC_EXPORT_FILES } from '../src/db/export';

/**
 * 确认前端构建 / 类型检查直接 import 的 data/export/*.json 已生成（见 src/lib/data.ts）。
 * 这些文件不入库：缺任何一个就先跑一遍 npm run pipeline。
 */
const missing = STATIC_EXPORT_FILES.filter((name) => !fs.existsSync(path.join(EXPORT_DIR, `${name}.json`)));
if (missing.length === 0) {
  console.log('data/export/*.json 已就绪');
} else {
  console.log(`data/export 缺少 ${missing.join('、')}，先运行 npm run pipeline 生成`);
  const run = spawnSync('npm', ['run', 'pipeline'], { stdio: 'inherit', shell: process.platform === 'win32' });
  if (run.status !== 0) process.exit(run.status ?? 1);
}
