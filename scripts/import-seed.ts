import { openDb } from '../src/db/index';
import { importBundle } from './import-bundle';

/**
 * 导入 data/seed.json + 变更历史 + 纠错 + Worker 状态到 SQLite（需要先 db:reset && db:migrate）。
 * 具体口径见 scripts/import-bundle.ts —— 采集入口 scripts/collect.ts 走同一份实现，避免两条路径导入结果不一致。
 */
const db = openDb();
const { summary, generated, snapshotDate } = importBundle(db);
console.log(
  `导入完成：${summary.organizations} 家机构、${summary.models} 个模型、${summary.offers} 个 offer、${summary.pricing_rules} 条报价、` +
    `${summary.service_attributes} 组服务属性、${summary.reserved_tpm_plans} 个预留套餐、${summary.token_plans} 个 Token Plan、${summary.change_events} 条变更（git 自动 ${generated} 条）、${summary.corrections} 条纠错（快照 ${snapshotDate}）`,
);
db.close();
