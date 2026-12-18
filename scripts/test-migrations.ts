import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, type DB } from '../src/db/index';
import { loadMigrations, runMigrations } from '../src/db/migrate';

/**
 * 迁移回归测试：用一个「停留在旧版本、带着旧结构数据」的临时库跑完剩余迁移，
 * 验证带数据搬迁的迁移不会静默丢数据。全新建库时这些表都是空的，常规流程覆盖不到这些分支。
 */

const migrations = loadMigrations();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maas-mig-'));

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`断言失败：${message}`);
}

/** 建一个停留在 targetVersion 的库，并依次执行到该版本为止的迁移。 */
function legacyDb(name: string, targetVersion: number): DB {
  const db = openDb(path.join(dir, `${name}.sqlite`));
  for (const m of migrations.filter((item) => item.version <= targetVersion)) db.exec(m.sql);
  assert(db.pragma('user_version', { simple: true }) === targetVersion, `${name} 应停在 v${targetVersion}`);
  return db;
}

function insertBaseRows(db: DB, sourceId = 1): void {
  db.exec(`
    INSERT INTO organizations (id, seed_key, name, type, created_at) VALUES (1, 'org:test', '测试供应商', 'model_vendor', '2026-01-01T00:00:00Z');
    INSERT INTO models (id, seed_key, canonical_id, display_name, owner_org_id, created_at) VALUES (1, 'model:test', 'test-model', 'Test Model', 1, '2026-01-01T00:00:00Z');
    INSERT INTO source_references (id, seed_key, url, source_type, created_at) VALUES (${sourceId}, 'src:test', 'https://example.com/pricing', 'official_pricing', '2026-01-01T00:00:00Z');
    INSERT INTO offers (id, seed_key, provider_org_id, model_id, provider_model_id, deployment, status, created_at) VALUES (1, 'offer:test', 1, 1, 'test-model', 'public_api', 'active', '2026-01-01T00:00:00Z');
  `);
}

function insertSubscriptionRule(db: DB, id: number, seedKey: string, planName: string, monthlyFeeMicro: number | null): void {
  db.prepare(
    `INSERT INTO pricing_rules (id, seed_key, offer_id, billing_mode, plan_name, plan_monthly_fee_micro, plan_annual_discount_micro, plan_overage_on_demand, currency, fx_rate_micro, source_id, verified_at, verified_by, created_at)
     VALUES (?, ?, 1, 'subscription', ?, ?, 90000000, 1, 'CNY', 1000000, 1, '2026-01-01T00:00:00Z', 'manual', '2026-01-01T00:00:00Z')`,
  ).run(id, seedKey, planName, monthlyFeeMicro);
}

// ---------- 006：订阅报价搬迁为 Token Plan ----------
{
  // 有月费的订阅报价 → token_plans；没有月费的 → 中止迁移并给出可执行的提示，而不是随 plan_* 列一起丢失
  const db = legacyDb('006-abort', 5);
  insertBaseRows(db);
  insertSubscriptionRule(db, 1, 'rule:sub-personal', '个人版套餐', 9900000);
  insertSubscriptionRule(db, 2, 'rule:sub-broken', '缺月费的套餐', null);
  let message = '';
  try {
    runMigrations(db, { backupDir: path.join(dir, 'backups') });
  } catch (error) {
    message = (error as Error).message;
  }
  assert(message.includes('006_token_plans') && message.includes('plan_monthly_fee_micro'), `缺月费的订阅报价应中止迁移，实际：${message}`);
  assert(db.pragma('user_version', { simple: true }) === 5, '迁移中止后版本应保持 5（已回滚）');
  const kept = db.prepare(`SELECT COUNT(*) AS n FROM pricing_rules WHERE billing_mode = 'subscription'`).get() as { n: number };
  assert(kept.n === 2, '迁移中止后旧数据必须原样保留');

  // 补上缺失的月费后重新迁移：两条订阅报价都应变成套餐档位，plan_* 列随后删除
  db.prepare(`UPDATE pricing_rules SET plan_monthly_fee_micro = 19900000 WHERE id = 2`).run();
  runMigrations(db, { backupDir: path.join(dir, 'backups') });
  assert(db.pragma('user_version', { simple: true }) === migrations.at(-1)!.version, '迁移应走到最新版本');
  const plans = db.prepare(`SELECT seed_key, provider_org_id, offer_id, audience, name, monthly_fee_micro, annual_discount_micro, overage_on_demand, source_id, verified_by FROM token_plans ORDER BY id`).all() as Record<string, unknown>[];
  assert(plans.length === 2, `应搬迁出 2 个套餐档位，实际 ${plans.length}`);
  assert(plans[0]!.seed_key === 'plan:rule:sub-personal' && plans[0]!.audience === 'personal' && plans[0]!.monthly_fee_micro === 9900000, '个人版套餐应保留键名、月费并归为 personal');
  assert(plans[1]!.seed_key === 'plan:rule:sub-broken' && plans[1]!.monthly_fee_micro === 19900000, '补齐月费后的套餐也应被搬迁');
  assert(plans[0]!.provider_org_id === 1 && plans[0]!.offer_id === 1 && plans[0]!.annual_discount_micro === 90000000 && plans[0]!.overage_on_demand === 1 && plans[0]!.source_id === 1, '供应商、报价、折扣、来源应一并带过去');
  const columns = (db.prepare(`PRAGMA table_info(pricing_rules)`).all() as { name: string }[]).map((c) => c.name);
  assert(!columns.some((c) => c.startsWith('plan_')), 'pricing_rules 的 plan_* 列应已删除');
  db.close();
}

// ---------- 008：变更事件支持供应商级事件 ----------
{
  const db = legacyDb('008-org-scope', 7);
  insertBaseRows(db);
  db.prepare(
    `INSERT INTO pricing_rules (id, seed_key, offer_id, billing_mode, input_price_micro, currency, fx_rate_micro, source_id, verified_at, verified_by, created_at)
     VALUES (1, 'rule:ondemand', 1, 'on_demand', 1000000, 'CNY', 1000000, 1, '2026-01-01T00:00:00Z', 'manual', '2026-01-01T00:00:00Z')`,
  ).run();
  db.prepare(
    `INSERT INTO price_change_events (id, offer_id, pricing_rule_id, field_changed, old_value, new_value, detected_at, source_id, created_at)
     VALUES (1, 1, 1, 'input_price_micro', '2000000', '1000000', '2026-02-01T00:00:00Z', 1, '2026-02-01T00:00:00Z')`,
  ).run();
  runMigrations(db, { backupDir: path.join(dir, 'backups') });
  const event = db.prepare(`SELECT offer_id, provider_org_id, pricing_rule_id, new_value FROM price_change_events WHERE id = 1`).get() as { offer_id: number; provider_org_id: number; pricing_rule_id: number; new_value: string };
  assert(event.offer_id === 1 && event.provider_org_id === 1 && event.pricing_rule_id === 1 && event.new_value === '1000000', '008 应保留原事件并回填其供应商');
  let checkFailed = false;
  try {
    db.prepare(`INSERT INTO price_change_events (field_changed, detected_at, created_at) VALUES ('x', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`).run();
  } catch {
    checkFailed = true;
  }
  assert(checkFailed, '归属不明（既无报价也无供应商）的事件应被 CHECK 约束拒绝');
  db.close();
}

// ---------- 迁移脚本自身的约定 ----------
for (const m of migrations) {
  assert(m.sql.includes(`PRAGMA user_version = ${m.version};`), `${m.name} 末尾应声明 PRAGMA user_version = ${m.version}`);
}
assert(new Set(migrations.map((m) => m.version)).size === migrations.length, '迁移版本号不应重复');

fs.rmSync(dir, { recursive: true, force: true });
console.log(`迁移测试全部通过（${migrations.length} 个迁移，最新 v${migrations.at(-1)!.version}）`);
