import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { eventIdentity } from './event-identity';
import type { SeedChangeEvent, SeedFile, SeedOffer, SeedReservedPlan, SeedRule, SeedServiceAttrs, SeedTokenPlan } from '../src/db/seed';

/**
 * 从 git 历史推导 data/seed.json 的每一次修改，生成变更事件。
 * 站点是静态的、没有后台，人工改价也应当出现在「变更日志」里，
 * 因此构建时对比 seed.json 相邻提交版本即可。
 */
const ROOT = path.resolve(import.meta.dirname, '..', 'data');

const PRICE_FIELDS = [
  'input_price_micro',
  'output_price_micro',
  'cache_hit_input_micro',
  'cache_write_micro',
  'batch_input_micro',
  'batch_output_micro',
  'peak_multiplier_micro',
  'offpeak_multiplier_micro',
  'offpeak_input_micro',
  'offpeak_output_micro',
  'offpeak_cache_hit_micro',
] as const;
const RULE_FIELDS: (keyof SeedRule)[] = [...PRICE_FIELDS, 'billing_mode', 'tier_min_tokens', 'tier_max_tokens', 'free_quota_desc', 'currency', 'fx_rate_micro'];
const ATTR_FIELDS: (keyof SeedServiceAttrs)[] = [
  'sla_percent_micro',
  'rate_limit_tpm',
  'rate_limit_rpm',
  'p95_latency_ms',
  'private_deployment',
  'audit_log',
  'compliance_notes',
];
// provider_model_id 反映厂商侧模型标识，改动即「改名」，必须出现在变更日志里（REVIEW 4.6）
const OFFER_FIELDS: (keyof SeedOffer)[] = ['status', 'deployment', 'direct_connect_cn', 'invoice_support', 'data_retention', 'provider_model_id'];
const RESERVED_FIELDS: (keyof SeedReservedPlan)[] = ['plan_name', 'reserved_tpm', 'monthly_fee_micro', 'billing_cycle', 'commitment_note'];
const TOKEN_PLAN_FIELDS: (keyof SeedTokenPlan)[] = [
  'name',
  'audience',
  'series',
  'series_note',
  'offer',
  'region',
  'monthly_fee_micro',
  'promo_monthly_fee_micro',
  'monthly_tokens',
  'monthly_points',
  'bonus_points',
  'input_price_micro',
  'output_price_micro',
  'cache_hit_input_micro',
  'offpeak_multiplier_micro',
  'offpeak_window',
  'annual_discount_micro',
  'stacked_discount_micro',
  'overage_on_demand',
  'notes',
];

function git(args: string[]): string {
  return execFileSync('git', args, { cwd: path.resolve(ROOT, '..'), encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}

function isoUtc(at: string): string {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

const str = (v: unknown): string | null => (v == null ? null : typeof v === 'string' ? v : String(v));

/** 同一个 offer 的第一个可用来源（offers 本身没有 source 字段） */
function offerSource(seed: SeedFile, offerKey: string): string | null {
  const rule = seed.pricing_rules.find((r) => r.offer === offerKey);
  if (rule) return rule.source;
  const attrs = seed.service_attributes.find((s) => s.offer === offerKey);
  if (attrs?.source) return attrs.source;
  const reserved = (seed.reserved_tpm_plans ?? []).find((p) => p.offer === offerKey);
  if (reserved) return reserved.source;
  const tokenPlan = (seed.token_plans ?? []).find((p) => p.offer === offerKey);
  return tokenPlan?.source ?? null;
}

/** 把旧文件与新文件之间可展示的变化转成变更事件 */
export function diffSeeds(oldSeed: SeedFile, newSeed: SeedFile, detectedAt: string): SeedChangeEvent[] {
  const events: SeedChangeEvent[] = [];
  const at = isoUtc(detectedAt);
  const push = (e: Omit<SeedChangeEvent, 'detected_at' | 'review_status'>) => {
    if (e.old_value != null && e.new_value != null && e.old_value === e.new_value) return;
    events.push({ ...e, detected_at: at, review_status: 'auto_detected' });
  };

  // offers：新增 / 字段变化
  const oldOffers = new Map(oldSeed.offers.map((o) => [o._key, o]));
  for (const o of newSeed.offers) {
    const prev = oldOffers.get(o._key);
    const src = offerSource(newSeed, o._key);
    if (!prev) {
      if (src) push({ offer: o._key, rule: null, field_changed: 'offer_added', old_value: null, new_value: `${o.provider_org} / ${o.model}`, source: src });
      continue;
    }
    for (const f of OFFER_FIELDS) {
      const a = str(prev[f]);
      const b = str(o[f]);
      if (a !== b && src) push({ offer: o._key, rule: null, field_changed: f, old_value: a, new_value: b, source: src });
    }
  }

  // 删除：报价 / 规则 / 服务属性 / 预留套餐被整条移除时给出移除事件。
  // 注意 price_change_events.offer_id 是 NOT NULL 外键，被删掉的报价无法入库，
  // 因此导入环节会把这类事件连同悬空引用一起丢弃并告警；规范做法是把 status 改成 deprecated（软下线）。
  for (const o of oldSeed.offers) {
    if (newSeed.offers.some((x) => x._key === o._key)) continue;
    const src = offerSource(oldSeed, o._key);
    if (src) push({ offer: o._key, rule: null, field_changed: 'offer_removed', old_value: `${o.provider_org} / ${o.model}`, new_value: null, source: src });
  }
  for (const r of oldSeed.pricing_rules) {
    if (newSeed.pricing_rules.some((x) => x._key === r._key)) continue;
    push({ offer: r.offer, rule: r._key, field_changed: 'pricing_rule_removed', old_value: r.billing_mode, new_value: null, source: r.source });
  }

  // pricing_rules：新增 / 字段变化
  const oldRules = new Map(oldSeed.pricing_rules.map((r) => [r._key, r]));
  for (const r of newSeed.pricing_rules) {
    const prev = oldRules.get(r._key);
    if (!prev) {
      push({ offer: r.offer, rule: r._key, field_changed: 'pricing_rule_added', old_value: null, new_value: r.billing_mode, source: r.source });
      continue;
    }
    for (const f of RULE_FIELDS) {
      const a = str(prev[f]);
      const b = str(r[f]);
      if (a !== b) push({ offer: r.offer, rule: r._key, field_changed: f, old_value: a, new_value: b, source: r.source });
    }
  }

  // service_attributes：字段变化
  const oldAttrs = new Map(oldSeed.service_attributes.map((s) => [s.offer, s]));
  for (const s of newSeed.service_attributes) {
    const prev = oldAttrs.get(s.offer);
    if (!prev) {
      // 新增服务属性标记为一次变化，便于追溯来源
      const src = s.source ?? offerSource(newSeed, s.offer);
      if (src) push({ offer: s.offer, rule: null, field_changed: 'service_attributes_added', old_value: null, new_value: src, source: src });
      continue;
    }
    for (const f of ATTR_FIELDS) {
      const a = str(prev[f]);
      const b = str(s[f]);
      const src = s.source ?? offerSource(newSeed, s.offer);
      if (a !== b && src) push({ offer: s.offer, rule: null, field_changed: f, old_value: a, new_value: b, source: src });
    }
  }

  for (const s of oldSeed.service_attributes) {
    if (newSeed.service_attributes.some((x) => x.offer === s.offer)) continue;
    const src = s.source ?? offerSource(oldSeed, s.offer);
    if (src) push({ offer: s.offer, rule: null, field_changed: 'service_attributes_removed', old_value: src, new_value: null, source: src });
  }

  // reserved_tpm_plans：新增 / 字段变化 / 移除。
  // 事件表 price_change_events.offer_id 是 NOT NULL 外键：只有绑定了报价（offer）的预留套餐
  // 能生成事件；供应商级套餐（offer 为空）不入变更日志。
  const oldReserved = new Map((oldSeed.reserved_tpm_plans ?? []).map((p) => [p._key, p]));
  for (const p of newSeed.reserved_tpm_plans ?? []) {
    const prev = oldReserved.get(p._key);
    // 归属：绑定了报价就是报价级事件，否则是供应商级事件（迁移 008 起允许）
    const scope = p.offer ? { offer: p.offer } : { provider_org: p.provider_org };
    if (!prev) {
      push({ ...scope, reserved_plan: p._key, rule: null, field_changed: 'reserved_plan_added', old_value: null, new_value: p.plan_name, source: p.source });
      continue;
    }
    for (const f of RESERVED_FIELDS) {
      const a = str(prev[f]);
      const b = str(p[f]);
      if (a !== b) push({ ...scope, reserved_plan: p._key, rule: null, field_changed: f, old_value: a, new_value: b, source: p.source });
    }
  }

  for (const p of oldSeed.reserved_tpm_plans ?? []) {
    if ((newSeed.reserved_tpm_plans ?? []).some((x) => x._key === p._key)) continue;
    const scope = p.offer ? { offer: p.offer } : { provider_org: p.provider_org };
    if (p.source) push({ ...scope, reserved_plan: p._key, rule: null, field_changed: 'reserved_plan_removed', old_value: p.plan_name, new_value: null, source: p.source });
  }

  // token_plans：新增 / 字段变化 / 移除。
  // 绑定了报价的套餐记成报价级事件；供应商级套餐（offer 为空）记成供应商级事件
  // （迁移 008 起 price_change_events 允许 offer_id 为空、改用 provider_org_id 归属）。
  const oldTokenPlans = new Map((oldSeed.token_plans ?? []).map((p) => [p._key, p]));
  for (const p of newSeed.token_plans ?? []) {
    const scope = p.offer ? { offer: p.offer } : { provider_org: p.provider_org };
    const prev = oldTokenPlans.get(p._key);
    if (!prev) {
      push({ ...scope, token_plan: p._key, rule: null, field_changed: 'token_plan_added', old_value: null, new_value: p.name, source: p.source });
      continue;
    }
    for (const f of TOKEN_PLAN_FIELDS) {
      const a = str(prev[f]);
      const b = str(p[f]);
      if (a !== b) push({ ...scope, token_plan: p._key, rule: null, field_changed: f, old_value: a, new_value: b, source: p.source });
    }
  }

  for (const p of oldSeed.token_plans ?? []) {
    if ((newSeed.token_plans ?? []).some((x) => x._key === p._key)) continue;
    const scope = p.offer ? { offer: p.offer } : { provider_org: p.provider_org };
    push({ ...scope, token_plan: p._key, rule: null, field_changed: 'token_plan_removed', old_value: p.name, new_value: null, source: p.source });
  }

  return events;
}

/** 从 git 历史重建 data/seed.json 的全部修改事件（仅保留当前仍存在的 offer / rule / source） */
export function historyFromGit(currentSeed: SeedFile): SeedChangeEvent[] {
  const offerKeys = new Set(currentSeed.offers.map((o) => o._key));
  const ruleKeys = new Set(currentSeed.pricing_rules.map((r) => r._key));
  const sourceKeys = new Set(currentSeed.sources.map((s) => s._key));
  // 移除类事件引用的键必然已不存在，不能按「键必须存在」过滤（REVIEW 4.6）
  const isRemoval = (e: SeedChangeEvent) => e.field_changed.endsWith('_removed');
  const orgKeys = new Set(currentSeed.organizations.map((o) => o._key));
  const tokenPlanKeys = new Set((currentSeed.token_plans ?? []).map((p) => p._key));
  const reservedPlanKeys = new Set((currentSeed.reserved_tpm_plans ?? []).map((p) => p._key));
  const valid = (e: SeedChangeEvent) =>
    (isRemoval(e) || e.offer == null || offerKeys.has(e.offer)) &&
    (isRemoval(e) || e.provider_org == null || orgKeys.has(e.provider_org)) &&
    (isRemoval(e) || e.token_plan == null || tokenPlanKeys.has(e.token_plan)) &&
    (isRemoval(e) || e.reserved_plan == null || reservedPlanKeys.has(e.reserved_plan)) &&
    (isRemoval(e) || !e.rule || ruleKeys.has(e.rule)) &&
    (!e.source || sourceKeys.has(e.source));

  let log = '';
  try {
    log = git(['log', '--reverse', '--format=%H|%aI', '--', 'data/seed.json']);
  } catch {
    return [];
  }
  const commits = log
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [hash, at] = line.split('|');
      return { hash, at };
    });
  if (commits.length < 2) return [];

  const versions: { seed: SeedFile; at: string }[] = [];
  for (const c of commits) {
    try {
      versions.push({ seed: JSON.parse(git(['show', `${c.hash}:data/seed.json`])) as SeedFile, at: c.at });
    } catch {
      // 解析失败的版本忽略（例如文件被删除）
    }
  }

  const out: SeedChangeEvent[] = [];
  for (let i = 1; i < versions.length; i++) {
    out.push(...diffSeeds(versions[i - 1].seed, versions[i].seed, versions[i].at).filter(valid));
  }
  // 事件身份 = 归属主体（报价 / 供应商 / 规则 / 套餐 / 预留套餐）+ 字段 + 旧值 + 新值 + 精确到秒的发生时间。
  // 只按「日期」去重会把同一天里两条不同的调价 / 两个同名档位的新增合成一条（REVIEW F10：
  // 腾讯通用与 Hy 系列四组同名档位各吞一条新增事件，23 条新增变 19 条）；
  // 只按「字段+新值」去重则会吞掉同日反复调价。多个提交重放同一事件时，detected_at 一致才会被合并。
  const seen = new Set<string>();
  return out.filter((e) => {
    const key = eventIdentity(e);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
