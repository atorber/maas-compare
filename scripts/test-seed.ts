import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, type DB } from '../src/db/index';
import { runMigrations } from '../src/db/migrate';
import { buildCorrectionsFromDb, buildStaticExport } from '../src/db/export';
import { getOffersWithPricing } from '../src/db/queries';
import { importSeed, SeedValidationError, type SeedChangeEvent, type SeedCorrection, type SeedFile, type SeedRule } from '../src/db/seed';
import { isRuleInEffect, parseInstant } from '../src/db/time';
import { eventIdentity, eventMergeKey } from './event-identity';

/**
 * 种子校验、归属一致性与时间窗的行为测试（全部在临时库里跑，不触碰 data/）：
 *   - 纠错 JSON → DB → JSON → DB 往返（F11）；
 *   - 套餐 / 历史事件的归属自相矛盾（F12）；
 *   - 区间、SLA、币种、安全整数等事实源校验（D05）；
 *   - 价格生效时间窗含 valid_from、与时间精度无关（F09）；
 *   - 变更事件身份能区分同日同名事件（F10）。
 */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maas-seed-'));
let dbSeq = 0;

/** 全新空库（已迁移到最新版本），供 importSeed 整库写入 */
function freshDb(): DB {
  const file = path.join(dir, `db-${++dbSeq}.sqlite`);
  const db = openDb(file);
  runMigrations(db, { backupDir: path.join(dir, 'backups') });
  return db;
}

const rule = (over: Partial<SeedRule> & Pick<SeedRule, '_key' | 'offer'>): SeedRule => ({
  billing_mode: 'on_demand',
  input_price_micro: 1_000_000,
  output_price_micro: 2_000_000,
  currency: 'CNY',
  fx_rate_micro: 1_000_000,
  source: 'src:test',
  verified_at: '2026-01-01T00:00:00Z',
  verified_by: 'manual',
  ...over,
});

/** 两个供应商、两个报价的最小种子 */
function baseSeed(): SeedFile {
  return {
    snapshot_date: '2026-01-02',
    sources: [
      { _key: 'src:test', url: 'https://example.com/pricing', publisher: '测试', source_type: 'official_pricing' },
      { _key: 'src:plans', url: 'https://example.com/plans', publisher: '测试', source_type: 'official_docs' },
    ],
    organizations: [
      { _key: 'org:a', name: '供应商 A', type: 'cloud' },
      { _key: 'org:b', name: '供应商 B', type: 'cloud' },
      { _key: 'org:maker', name: '模型厂商', type: 'model_vendor' },
    ],
    models: [{ _key: 'model:m', canonical_id: 'm', display_name: 'M', owner_org: 'org:maker', modalities: ['text'], aliases: [] }],
    offers: [
      { _key: 'offer:a', provider_org: 'org:a', model: 'model:m', provider_model_id: 'm', deployment: 'public_api', status: 'active' },
      { _key: 'offer:b', provider_org: 'org:b', model: 'model:m', provider_model_id: 'm', deployment: 'public_api', status: 'active' },
    ],
    pricing_rules: [rule({ _key: 'rule:a', offer: 'offer:a' }), rule({ _key: 'rule:b', offer: 'offer:b' })],
    service_attributes: [],
    token_plans: [],
    reserved_tpm_plans: [],
  };
}

const plan = (over: Partial<NonNullable<SeedFile['token_plans']>[number]> & { _key: string; provider_org: string }) => ({
  audience: 'personal' as const,
  series: '个人版',
  name: '基础档',
  monthly_fee_micro: 9_900_000,
  currency: 'CNY' as const,
  fx_rate_micro: 1_000_000,
  source: 'src:plans',
  verified_at: '2026-01-01T00:00:00Z',
  verified_by: 'manual' as const,
  ...over,
});

/** 期望 importSeed 以校验错误整体拒入，且错误信息包含 needle */
function expectRejected(seed: SeedFile, needle: string, extra: Parameters<typeof importSeed>[2] = {}): void {
  const db = freshDb();
  try {
    assert.throws(
      () => importSeed(db, seed, extra),
      (error: unknown) => error instanceof SeedValidationError && error.errors.some((e) => e.includes(needle)),
      `应因「${needle}」拒入`,
    );
  } finally {
    db.close();
  }
}

// ---------- 基线：最小种子可以导入 ----------
{
  const db = freshDb();
  const summary = importSeed(db, baseSeed());
  assert.equal(summary.offers, 2);
  assert.equal(summary.pricing_rules, 2);
  db.close();
  console.log('✓ 基线种子可导入');
}

// ---------- F11：pending 纠错 JSON → DB → JSON → DB 往返 ----------
{
  const corrections: SeedCorrection[] = [
    { offer: 'offer:a', field_name: 'input_price_micro', suggested_value: '1500000', status: 'pending', created_at: '2026-01-02T00:00:00Z' },
    { offer: 'offer:b', field_name: 'output_price_micro', suggested_value: '2500000', status: 'accepted', note: '已核对', contact_email: 'a@example.com', created_at: '2026-01-02T00:00:00Z' },
  ];
  const db = freshDb();
  assert.equal(importSeed(db, baseSeed(), { corrections }).corrections, 2);
  const roundTripped = buildCorrectionsFromDb(db);
  db.close();
  // 导出时默认值 pending 被省略——重新导入必须接受这种写法
  assert.equal(roundTripped[0]!.status, undefined);
  assert.equal(roundTripped[1]!.status, 'accepted');
  const db2 = freshDb();
  const summary = importSeed(db2, baseSeed(), { corrections: roundTripped });
  assert.equal(summary.corrections, 2);
  const stored = db2.prepare(`SELECT status, contact_email FROM user_corrections ORDER BY id`).all() as { status: string; contact_email: string | null }[];
  assert.deepEqual(stored, [{ status: 'pending', contact_email: null }, { status: 'accepted', contact_email: 'a@example.com' }]);
  db2.close();
  console.log('✓ pending 纠错往返（导出省略默认值 → 再导入）');
}

// ---------- F12：套餐与历史事件的归属一致性 ----------
{
  // 套餐挂在别家供应商的报价下 → 拒入
  expectRejected({ ...baseSeed(), token_plans: [plan({ _key: 'plan:x', provider_org: 'org:a', offer: 'offer:b' })] }, '不一致');
  // 预留套餐同理
  expectRejected(
    {
      ...baseSeed(),
      reserved_tpm_plans: [{ _key: 'reserved:x', provider_org: 'org:a', offer: 'offer:b', plan_name: '预留', currency: 'CNY', fx_rate_micro: 1_000_000, source: 'src:plans', verified_at: '2026-01-01T00:00:00Z', verified_by: 'manual' }],
    },
    '不一致',
  );
  // 套餐挂在自家报价下 → 通过
  const db = freshDb();
  importSeed(db, { ...baseSeed(), token_plans: [plan({ _key: 'plan:x', provider_org: 'org:a', offer: 'offer:a' })] });
  db.close();

  // 历史事件：报价 A + 属于报价 B 的规则 → 默认丢弃并告警，严格模式下报错
  const mismatch: SeedChangeEvent[] = [
    { offer: 'offer:a', provider_org: 'org:a', rule: 'rule:b', field_changed: 'input_price_micro', old_value: '1', new_value: '2', detected_at: '2026-01-02T00:00:00Z' },
    { offer: 'offer:a', field_changed: 'status', old_value: 'active', new_value: 'deprecated', detected_at: '2026-01-02T00:00:00Z' },
  ];
  const db3 = freshDb();
  assert.equal(importSeed(db3, baseSeed(), { changes: mismatch }).change_events, 1, '归属矛盾的事件应被丢弃');
  db3.close();
  const strict = process.env.MAAS_STRICT_REFS;
  process.env.MAAS_STRICT_REFS = '1';
  try {
    expectRejected(baseSeed(), 'rule:b 属于报价 offer:b', { changes: mismatch });
  } finally {
    if (strict === undefined) delete process.env.MAAS_STRICT_REFS;
    else process.env.MAAS_STRICT_REFS = strict;
  }

  // 历史事件：供应商与报价对不上 / 套餐属于别的供应商 → 同样丢弃
  const wrongOrg: SeedChangeEvent[] = [
    { offer: 'offer:a', provider_org: 'org:b', field_changed: 'status', old_value: 'active', new_value: 'stale', detected_at: '2026-01-02T00:00:00Z' },
    { provider_org: 'org:b', token_plan: 'plan:x', field_changed: 'token_plan_added', old_value: null, new_value: '基础档', detected_at: '2026-01-02T00:00:00Z' },
  ];
  const db4 = freshDb();
  const withPlan = { ...baseSeed(), token_plans: [plan({ _key: 'plan:x', provider_org: 'org:a' })] };
  assert.equal(importSeed(db4, withPlan, { changes: wrongOrg }).change_events, 0);
  db4.close();
  console.log('✓ 套餐 / 历史事件的归属一致性');
}

// ---------- D05：区间、SLA、币种、安全整数 ----------
{
  expectRejected({ ...baseSeed(), pricing_rules: [rule({ _key: 'rule:a', offer: 'offer:a', billing_mode: 'tiered', tier_min_tokens: 256_000, tier_max_tokens: 256_000 })] }, '必须小于');
  expectRejected({ ...baseSeed(), pricing_rules: [rule({ _key: 'rule:a', offer: 'offer:a', tier_min_tokens: 1 })] }, '只有 billing_mode=tiered');
  expectRejected({ ...baseSeed(), pricing_rules: [rule({ _key: 'rule:a', offer: 'offer:a', valid_from: '2026-02-01T00:00:00Z', valid_to: '2026-01-01T00:00:00Z' })] }, '必须早于');
  expectRejected({ ...baseSeed(), service_attributes: [{ offer: 'offer:a', sla_percent_micro: 999_000_000 }] }, '不能超过 100%');
  expectRejected({ ...baseSeed(), pricing_rules: [rule({ _key: 'rule:a', offer: 'offer:a', fx_rate_micro: 7_100_000 })] }, 'fx_rate_micro 必须是 1000000');
  expectRejected({ ...baseSeed(), pricing_rules: [rule({ _key: 'rule:a', offer: 'offer:a', input_price_micro: Number.MAX_SAFE_INTEGER + 2 })] }, '安全整数');
  // 合法边界：tier 下界 0、上界缺省；valid_to 晚于 valid_from；SLA 恰为 100%
  const db = freshDb();
  importSeed(db, {
    ...baseSeed(),
    pricing_rules: [
      rule({ _key: 'rule:a', offer: 'offer:a', billing_mode: 'tiered', tier_min_tokens: 0, tier_max_tokens: 256_000, valid_from: '2026-01-01T00:00:00Z', valid_to: '2027-01-01T00:00:00Z' }),
      rule({ _key: 'rule:b', offer: 'offer:b', billing_mode: 'tiered', tier_min_tokens: 256_000 }),
    ],
    service_attributes: [{ offer: 'offer:a', sla_percent_micro: 100_000_000 }],
  });
  db.close();
  console.log('✓ 区间 / SLA / 币种 / 安全整数校验');
}

// ---------- F09：价格生效时间窗 ----------
{
  const seed: SeedFile = {
    ...baseSeed(),
    pricing_rules: [
      rule({ _key: 'rule:now', offer: 'offer:a', input_price_micro: 1_000_000 }),
      rule({ _key: 'rule:future', offer: 'offer:a', input_price_micro: 2_000_000, valid_from: '2099-01-01T00:00:00Z' }),
      rule({ _key: 'rule:past', offer: 'offer:a', input_price_micro: 3_000_000, valid_to: '2020-01-01T00:00:00Z' }),
      rule({ _key: 'rule:window', offer: 'offer:b', input_price_micro: 4_000_000, valid_from: '2026-01-01T00:00:00Z', valid_to: '2026-12-12T10:00:00Z' }),
    ],
  };
  const db = freshDb();
  importSeed(db, seed);
  const staticKeys = () => ((buildStaticExport(db, seed).offers as { seed_key: string; pricing_rules: { seed_key: string }[] }[]).find((o) => o.seed_key === 'offer:a')?.pricing_rules ?? []).map((r) => r.seed_key);
  assert.deepEqual(staticKeys(), ['rule:now'], '静态导出只应包含当前生效的规则');
  const rowKeys = (now: string) => getOffersWithPricing(db, { now }).filter((r) => r.offer_seed_key === 'offer:b' && r.rule_seed_key != null).map((r) => r.rule_seed_key);
  // 同秒边界：now 比 valid_to 早 1ms 仍生效，晚 1ms（含毫秒的 now）即失效
  assert.deepEqual(rowKeys('2026-12-12T09:59:59.999Z'), ['rule:window']);
  assert.deepEqual(rowKeys('2026-12-12T10:00:00Z'), []);
  assert.deepEqual(rowKeys('2026-12-12T10:00:00.500Z'), []);
  // valid_from 含边界、valid_to 不含边界
  const at = parseInstant('2026-06-01T00:00:00Z')!;
  assert.equal(isRuleInEffect('2026-06-01T00:00:00Z', null, at), true);
  assert.equal(isRuleInEffect(null, '2026-06-01T00:00:00Z', at), false);
  assert.equal(isRuleInEffect(null, '2026-06-01T00:00:00.001Z', at), true);
  // 非法时间串：宁可不展示，也不当成长期有效
  assert.equal(isRuleInEffect('not-a-date', null, at), false);
  assert.equal(isRuleInEffect(null, 'not-a-date', at), false);
  assert.throws(() => getOffersWithPricing(db, { now: 'not-a-date' }), /无效的 now/);
  db.close();
  console.log('✓ 价格生效时间窗（含 valid_from、与精度无关）');
}

// ---------- F10：变更事件身份 ----------
{
  const base = { provider_org: 'org:tencent', field_changed: 'token_plan_added', old_value: null, new_value: 'Lite', detected_at: '2026-12-10T04:41:22Z' };
  const general = eventIdentity({ ...base, token_plan: 'plan:tencent-general-lite' });
  const hy = eventIdentity({ ...base, token_plan: 'plan:tencent-hy-lite' });
  assert.notEqual(general, hy, '同名不同档位的事件必须可区分');
  // 同日反复调价（改过去又改回来）不能被合并
  const back = eventIdentity({ offer: 'offer:a', rule: 'rule:a', field_changed: 'input_price_micro', old_value: '2', new_value: '1', detected_at: '2026-12-10T04:41:22Z' });
  const forth = eventIdentity({ offer: 'offer:a', rule: 'rule:a', field_changed: 'input_price_micro', old_value: '1', new_value: '2', detected_at: '2026-12-10T04:41:22Z' });
  assert.notEqual(back, forth);
  // 人工记录带 provider_org、git 推导不带，两者应视为同一事件
  const manual = eventIdentity({ offer: 'offer:a', provider_org: 'org:a', rule: 'rule:a', field_changed: 'status', old_value: 'active', new_value: 'deprecated', detected_at: '2026-12-10T04:41:22Z' });
  const generated = eventIdentity({ offer: 'offer:a', rule: 'rule:a', field_changed: 'status', old_value: 'active', new_value: 'deprecated', detected_at: '2026-12-10T04:41:22Z' });
  assert.equal(manual, generated);
  // 人工/采集器记录与 git 推导的同一次调价：时间相差几分钟时，合并键应视为同一条
  const detected = { offer: 'offer:a', rule: 'rule:a', field_changed: 'input_price_micro', old_value: '4000000', new_value: '9000000' };
  assert.equal(eventMergeKey({ ...detected, detected_at: '2026-12-04T17:53:59Z' }), eventMergeKey({ ...detected, detected_at: '2026-12-04T18:07:10Z' }));
  // 但旧值 / 新值不同的同一天事件不能被合并键吞掉
  assert.notEqual(eventMergeKey({ ...detected, old_value: '9000000', new_value: '4000000', detected_at: '2026-12-04T18:07:10Z' }), eventMergeKey({ ...detected, detected_at: '2026-12-04T18:07:10Z' }));
  // 精确身份则连时间不同也要区分（推导事件之间不去重掉真实存在的两次变动）
  assert.notEqual(eventIdentity({ ...detected, detected_at: '2026-12-04T17:53:59Z' }), eventIdentity({ ...detected, detected_at: '2026-12-04T18:07:10Z' }));
  console.log('✓ 变更事件身份');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('\n种子校验测试全部通过');
