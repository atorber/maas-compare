import { execFileSync } from 'node:child_process';
import path from 'node:path';
import type { SeedChangeEvent, SeedFile, SeedOffer, SeedReservedPlan, SeedRule, SeedServiceAttrs } from '../src/db/seed';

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
const OFFER_FIELDS: (keyof SeedOffer)[] = ['status', 'deployment', 'direct_connect_cn', 'invoice_support', 'data_retention'];
const RESERVED_FIELDS: (keyof SeedReservedPlan)[] = ['plan_name', 'reserved_tpm', 'monthly_fee_micro', 'billing_cycle', 'commitment_note'];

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
  return reserved?.source ?? null;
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

  // pricing_rules：新增 / 字段变化（删除的规则不再引用，跳过）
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

  // reserved_tpm_plans：新增 / 字段变化
  const oldReserved = new Map((oldSeed.reserved_tpm_plans ?? []).map((p) => [p._key, p]));
  for (const p of newSeed.reserved_tpm_plans ?? []) {
    const prev = oldReserved.get(p._key);
    if (!prev) {
      push({ offer: p.offer, rule: null, field_changed: 'reserved_plan_added', old_value: null, new_value: p.plan_name, source: p.source });
      continue;
    }
    for (const f of RESERVED_FIELDS) {
      const a = str(prev[f]);
      const b = str(p[f]);
      if (a !== b) push({ offer: p.offer, rule: null, field_changed: f, old_value: a, new_value: b, source: p.source });
    }
  }

  return events;
}

/** 从 git 历史重建 data/seed.json 的全部修改事件（仅保留当前仍存在的 offer / rule / source） */
export function historyFromGit(currentSeed: SeedFile): SeedChangeEvent[] {
  const offerKeys = new Set(currentSeed.offers.map((o) => o._key));
  const ruleKeys = new Set(currentSeed.pricing_rules.map((r) => r._key));
  const sourceKeys = new Set(currentSeed.sources.map((s) => s._key));
  const valid = (e: SeedChangeEvent) => offerKeys.has(e.offer) && (!e.rule || ruleKeys.has(e.rule)) && (!e.source || sourceKeys.has(e.source));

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
  // 同一 offer/字段/新值/日期只保留一条，避免多个提交重复生成
  const seen = new Set<string>();
  return out.filter((e) => {
    const key = `${e.offer}|${e.rule ?? ''}|${e.field_changed}|${e.new_value ?? ''}|${e.detected_at.slice(0, 10)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
