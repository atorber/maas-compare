import fs from 'node:fs';
import path from 'node:path';
import type { DB } from './index';
import { nowUtc } from './index';
import { isRuleInEffect, parseInstant } from './time';
import { MICRO_FIELDS, TOKEN_PLAN_MICRO_FIELDS, type SeedChangeEvent, type SeedCorrection, type SeedFile, type SeedRule, type WorkerStateEntry } from './seed';
import { BILLING_MODE_ORDER } from '../lib/billing';

/**
 * 数据文件与静态导出：
 *   data/seed.json（唯一事实源）、data/history/change_events.json、data/corrections.json、
 *   data/worker/{sources,state}.json → importSeed → SQLite → buildStaticExport → data/export/*.json（gitignored）。
 * 所有写文件都走 writeJsonStable：内容相同不写，避免仓库出现无意义 diff。
 */

export const PROJECT_ROOT = path.resolve(import.meta.dirname, '..', '..');
export const DATA_DIR = path.join(PROJECT_ROOT, 'data');
export const SEED_PATH = path.join(DATA_DIR, 'seed.json');
export const HISTORY_PATH = path.join(DATA_DIR, 'history', 'change_events.json');
export const CORRECTIONS_PATH = path.join(DATA_DIR, 'corrections.json');
export const WORKER_DIR = path.join(DATA_DIR, 'worker');
export const WORKER_CONFIG_PATH = path.join(WORKER_DIR, 'sources.json');
export const WORKER_STATE_PATH = path.join(WORKER_DIR, 'state.json');
export const EXPORT_DIR = path.join(DATA_DIR, 'export');
export const DB_PATH = process.env.MAAS_DB_PATH ?? path.join(DATA_DIR, 'db.sqlite');

export function readJson<T>(file: string, fallback?: T): T {
  if (!fs.existsSync(file)) {
    if (fallback !== undefined) return fallback;
    throw new Error(`文件不存在：${file}`);
  }
  return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
}

/** 内容相同则不写（返回是否写入），2 空格缩进 + 末尾换行，保证 diff 纯净；写入方式见 writeJsonStableBatch。 */
export function writeJsonStable(file: string, value: unknown): boolean {
  return writeJsonStableBatch([[file, value]])[0];
}

/**
 * 发布一组由同一份源数据派生的 JSON 文件。
 * - 先把全部内容序列化到内存：任何一处序列化抛错时，磁盘上一个文件都不会被改动；
 * - 逐个文件原子替换（同目录临时文件 + rename），不会因为写到一半被打断而留下截断的 JSON；
 * - 内容未变的文件不重写（返回 false），避免仓库出现只改时间戳的空 diff。
 * 多个文件之间不是文件系统级事务：rename 阶段进程被杀，仍可能只有前几个文件更新；
 * 下次运行会用同一份源数据重新生成，结果一致。
 */
export function writeJsonStableBatch(entries: Array<readonly [file: string, value: unknown]>): boolean[] {
  const rendered = entries.map(([file, value]) => [file, `${JSON.stringify(value, null, 2)}\n`] as const);
  return rendered.map(([file, next]) => {
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === next) return false;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // 临时文件必须和目标文件同目录，rename 才是同一文件系统内的原子替换
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.writeFileSync(tmp, next, 'utf8');
      fs.renameSync(tmp, file);
    } catch (error) {
      fs.rmSync(tmp, { force: true });
      throw error;
    }
    return true;
  });
}

type Json = Record<string, unknown>;
const parseJsonArray = (v: unknown): string[] => {
  if (typeof v !== 'string') return [];
  try {
    const a = JSON.parse(v);
    return Array.isArray(a) ? a.map(String) : [];
  } catch {
    return [];
  }
};

export function slugify(seedKey: string): string {
  return seedKey.replace(/^offer:/, '').replace(/[^A-Za-z0-9._-]+/g, '-');
}

/* ---------- SQLite → seed.json ---------- */

type KeyRow = { seed_key: string | null };
type OfferKeyRow = { seed_key: string; model: string };

export function buildSeedFromDb(
  db: DB,
  snapshotDate: string,
  opts: { data_notice?: string | null; fx_rates?: SeedFile['fx_rates'] } = {},
): SeedFile {
  const orgKey = (id: number) => (db.prepare<[number], KeyRow>(`SELECT seed_key FROM organizations WHERE id = ?`).get(id)?.seed_key ?? '');
  const modelKey = (id: number) => (db.prepare<[number], KeyRow>(`SELECT seed_key FROM models WHERE id = ?`).get(id)?.seed_key ?? '');
  const offerKey2 = db.prepare<[number], OfferKeyRow>(`SELECT o.seed_key AS seed_key, m.seed_key AS model FROM offers o JOIN models m ON m.id = o.model_id WHERE o.id = ?`);
  const sourceKey = (id: number | null) => (id == null ? null : (db.prepare<[number], KeyRow>(`SELECT seed_key FROM source_references WHERE id = ?`).get(id)?.seed_key ?? null));

  const sources = db
    .prepare<[], Json>(`SELECT seed_key, url, publisher, source_type, captured_at, raw_snapshot_ref, min_facts, shrink_tolerance FROM source_references ORDER BY id`)
    .all()
    .map((r) => {
      const out: Json = { _key: r.seed_key, url: r.url, publisher: r.publisher ?? null, source_type: r.source_type, captured_at: r.captured_at ?? null };
      if (r.raw_snapshot_ref) out.raw_snapshot_ref = r.raw_snapshot_ref;
      if (r.min_facts !== 6) out.min_facts = r.min_facts;
      if (r.shrink_tolerance !== 0.7) out.shrink_tolerance = r.shrink_tolerance;
      return out;
    });

  const organizations = db.prepare<[], Json>(`SELECT seed_key, name, type, official_site, notes, parent_group FROM organizations ORDER BY id`).all().map((r) => {
   const out: Json = { _key: r.seed_key, name: r.name, type: r.type };
   if (r.official_site) out.official_site = r.official_site;
   if (r.notes) out.notes = r.notes;
    if (r.parent_group) out.parent_group = r.parent_group;
    return out;
  });

  const models = db.prepare<[], Json>(`SELECT id, seed_key, canonical_id, display_name, owner_org_id, context_window, modalities, aliases FROM models ORDER BY id`).all().map((r) => {
    const out: Json = { _key: r.seed_key, canonical_id: r.canonical_id, display_name: r.display_name };
    const owner = r.owner_org_id == null ? null : orgKey(Number(r.owner_org_id));
    if (owner) out.owner_org = owner;
    if (r.context_window != null) out.context_window = r.context_window;
    const modalities = parseJsonArray(r.modalities);
    const aliases = parseJsonArray(r.aliases);
    if (modalities.length) out.modalities = modalities;
    if (aliases.length) out.aliases = aliases;
    return out;
  });

  const offers = db.prepare<[], Json>(`SELECT id, seed_key, provider_org_id, model_id, provider_model_id, deployment, direct_connect_cn, invoice_support, data_retention, status FROM offers ORDER BY id`).all().map((r) => {
    const out: Json = {
      _key: r.seed_key,
      provider_org: orgKey(Number(r.provider_org_id)),
      model: modelKey(Number(r.model_id)),
      provider_model_id: r.provider_model_id,
      deployment: r.deployment,
    };
    if (r.direct_connect_cn != null) out.direct_connect_cn = r.direct_connect_cn;
    if (r.invoice_support != null) out.invoice_support = r.invoice_support;
    if (r.data_retention != null) out.data_retention = r.data_retention;
    out.status = r.status;
    return out;
  });

  const cols = MICRO_FIELDS.join(', ');
  const rules = db.prepare<[], Json>(`SELECT id, seed_key, offer_id, billing_mode, unit, tier_min_tokens, tier_max_tokens, ${cols}, free_quota_desc, currency, fx_rate_micro, source_id, verified_at, verified_by, valid_from, valid_to, locked FROM pricing_rules ORDER BY id`).all().map((r) => {
    const out: Json = {
      _key: r.seed_key,
      offer: offerKey2.get(Number(r.offer_id))?.seed_key ?? '',
      billing_mode: r.billing_mode,
      currency: r.currency,
      fx_rate_micro: r.fx_rate_micro,
      source: sourceKey(Number(r.source_id)),
      verified_at: r.verified_at,
      verified_by: r.verified_by,
    };
    if (Number(r.locked)) out.locked = true;
    if (r.unit !== 'per_1m_tokens') out.unit = r.unit;
    if (r.tier_min_tokens != null) out.tier_min_tokens = r.tier_min_tokens;
    if (r.tier_max_tokens != null) out.tier_max_tokens = r.tier_max_tokens;
    for (const f of MICRO_FIELDS) if (r[f] != null) out[f] = r[f];
    if (r.free_quota_desc != null) out.free_quota_desc = r.free_quota_desc;
    if (r.valid_from != null) out.valid_from = r.valid_from;
    if (r.valid_to != null) out.valid_to = r.valid_to;
    return out;
  });

  const serviceAttributes = db.prepare<[], Json>(`SELECT offer_id, sla_percent_micro, sla_scope_note, rate_limit_tpm, rate_limit_rpm, p95_latency_ms, private_deployment, audit_log, compliance_notes, source_id, verified_at, verified_by FROM service_attributes ORDER BY offer_id`).all().map((r) => {
    const out: Json = { offer: offerKey2.get(Number(r.offer_id))?.seed_key ?? '' };
    for (const k of ['sla_percent_micro', 'sla_scope_note', 'rate_limit_tpm', 'rate_limit_rpm', 'p95_latency_ms', 'compliance_notes'] as const) if (r[k] != null) out[k] = r[k];
    for (const k of ['private_deployment', 'audit_log'] as const) if (r[k] != null) out[k] = r[k];
    const s = sourceKey(r.source_id == null ? null : Number(r.source_id));
    if (s) out.source = s;
    if (r.verified_at != null) out.verified_at = r.verified_at;
    if (r.verified_by != null) out.verified_by = r.verified_by;
    return out;
  });

  const reservedTpmPlans = db
    .prepare<[], Json>(`SELECT seed_key, provider_org_id, offer_id, plan_name, reserved_tpm, monthly_fee_micro, currency, fx_rate_micro, billing_cycle, commitment_note, notes, source_id, verified_at, verified_by FROM reserved_tpm_plans ORDER BY id`)
    .all()
    .map((r) => {
      const offer = r.offer_id == null ? null : (offerKey2.get(Number(r.offer_id))?.seed_key ?? null);
      const out: Json = {
        _key: r.seed_key,
        provider_org: orgKey(Number(r.provider_org_id)),
        ...(offer != null ? { offer } : {}),
        plan_name: r.plan_name,
        currency: r.currency,
        fx_rate_micro: r.fx_rate_micro,
        verified_at: r.verified_at,
        verified_by: r.verified_by,
      };
      // source 未知时省略字段而不是写空串（REVIEW 4.8：空串会让下次导入的 KEY_RE 校验直接失败）
      const planSource = r.source_id == null ? null : sourceKey(Number(r.source_id));
      if (planSource) out.source = planSource;
      if (r.reserved_tpm != null) out.reserved_tpm = r.reserved_tpm;
      if (r.monthly_fee_micro != null) out.monthly_fee_micro = r.monthly_fee_micro;
      if (r.billing_cycle != null) out.billing_cycle = r.billing_cycle;
      if (r.commitment_note != null) out.commitment_note = r.commitment_note;
      if (r.notes != null) out.notes = r.notes;
      return out;
    });

  const tokenPlans = db
    .prepare<[], Json>(`SELECT seed_key, provider_org_id, offer_id, audience, series, series_note, name, region, monthly_fee_micro, promo_monthly_fee_micro, currency, fx_rate_micro, monthly_tokens, monthly_points, bonus_points, input_price_micro, output_price_micro, cache_hit_input_micro, offpeak_multiplier_micro, offpeak_window, annual_discount_micro, stacked_discount_micro, overage_on_demand, notes, source_id, verified_at, verified_by FROM token_plans ORDER BY id`)
    .all()
    .map((r) => {
      const out: Json = {
        _key: r.seed_key,
        provider_org: orgKey(Number(r.provider_org_id)),
        audience: r.audience,
        series: r.series,
        name: r.name,
        currency: r.currency,
        fx_rate_micro: r.fx_rate_micro,
      };
      if (r.offer_id != null) {
        const offer = offerKey2.get(Number(r.offer_id))?.seed_key;
        if (offer) out.offer = offer;
      }
      // 字段顺序与 data/seed.json 的写法保持一致，便于人工对照
      if (r.series_note != null) out.series_note = r.series_note;
      if (r.region != null) out.region = r.region;
      for (const k of ['monthly_fee_micro', 'promo_monthly_fee_micro'] as const) if (r[k] != null) out[k] = r[k];
      for (const k of ['monthly_tokens', 'monthly_points', 'bonus_points'] as const) if (r[k] != null) out[k] = r[k];
      for (const k of ['input_price_micro', 'output_price_micro', 'cache_hit_input_micro', 'offpeak_multiplier_micro'] as const) if (r[k] != null) out[k] = r[k];
      if (r.offpeak_window != null) out.offpeak_window = r.offpeak_window;
      for (const k of ['annual_discount_micro', 'stacked_discount_micro'] as const) if (r[k] != null) out[k] = r[k];
      if (r.overage_on_demand != null) out.overage_on_demand = r.overage_on_demand;
      if (r.notes != null) out.notes = r.notes;
      // source 未知时省略字段而不是写空串（空串会让下次导入的 KEY_RE 校验直接失败）
      const planSource = r.source_id == null ? null : sourceKey(Number(r.source_id));
      if (planSource) out.source = planSource;
      out.verified_at = r.verified_at;
      out.verified_by = r.verified_by;
      return out;
    });

  const seed: Json = { snapshot_date: snapshotDate };
  if (opts.data_notice) seed.data_notice = opts.data_notice;
  if (opts.fx_rates) seed.fx_rates = opts.fx_rates;
  seed.sources = sources;
  seed.organizations = organizations;
  seed.models = models;
  seed.offers = offers;
  seed.pricing_rules = rules;
  seed.service_attributes = serviceAttributes;
  seed.reserved_tpm_plans = reservedTpmPlans;
  seed.token_plans = tokenPlans;
  return seed as unknown as SeedFile;
}

/* ---------- SQLite → history / corrections / worker state ---------- */

const num = (v: unknown): number | null => (v == null || v === '' ? null : Number(v));

export function buildChangeEventsFromDb(db: DB): SeedChangeEvent[] {
  const rows = db
    .prepare<[], Json>(`SELECT e.offer_id, e.provider_org_id, e.token_plan_id, e.reserved_plan_id, e.pricing_rule_id, e.field_changed, e.old_value, e.new_value, e.effective_at, e.detected_at, e.source_id, e.review_status, e.created_at, o.seed_key AS offer_key, org.seed_key AS provider_org_key, t.seed_key AS token_plan_key, p.seed_key AS reserved_plan_key, r.seed_key AS rule_key, s.seed_key AS source_key FROM price_change_events e LEFT JOIN offers o ON o.id = e.offer_id LEFT JOIN organizations org ON org.id = e.provider_org_id LEFT JOIN token_plans t ON t.id = e.token_plan_id LEFT JOIN reserved_tpm_plans p ON p.id = e.reserved_plan_id LEFT JOIN pricing_rules r ON r.id = e.pricing_rule_id LEFT JOIN source_references s ON s.id = e.source_id ORDER BY e.id`)
    .all();
  return rows.map((r) => {
    const out: SeedChangeEvent = {
      field_changed: String(r.field_changed),
      old_value: r.old_value == null ? null : String(r.old_value),
      new_value: r.new_value == null ? null : String(r.new_value),
      detected_at: String(r.detected_at),
    };
    if (r.offer_key) out.offer = String(r.offer_key);
    if (r.provider_org_key) out.provider_org = String(r.provider_org_key);
    if (r.token_plan_key) out.token_plan = String(r.token_plan_key);
    if (r.reserved_plan_key) out.reserved_plan = String(r.reserved_plan_key);
    if (r.rule_key) out.rule = String(r.rule_key);
    if (r.effective_at) out.effective_at = String(r.effective_at);
    if (r.source_key) out.source = String(r.source_key);
    if (r.review_status && r.review_status !== 'auto_detected') out.review_status = r.review_status as SeedChangeEvent['review_status'];
    if (r.created_at) out.created_at = String(r.created_at);
    return out;
  });
}

export function buildCorrectionsFromDb(db: DB): SeedCorrection[] {
  return db
    .prepare<[], Json>(`SELECT c.offer_id, c.field_name, c.suggested_value, c.source_url, c.note, c.contact_email, c.status, c.created_at, o.seed_key AS offer_key FROM user_corrections c JOIN offers o ON o.id = c.offer_id ORDER BY c.id`)
    .all()
    .map((r) => {
      const out: SeedCorrection = { offer: String(r.offer_key), field_name: String(r.field_name), suggested_value: r.suggested_value == null ? null : String(r.suggested_value) };
      if (r.source_url) out.source_url = String(r.source_url);
      if (r.note) out.note = String(r.note);
      if (r.contact_email) out.contact_email = String(r.contact_email);
      if (r.status && r.status !== 'pending') out.status = r.status as SeedCorrection['status'];
      if (r.created_at) out.created_at = String(r.created_at);
      return out;
    });
}

export function buildWorkerStateFromDb(db: DB): WorkerStateEntry[] {
  return db.prepare<[], Json>(`SELECT seed_key, last_fact_count, fetch_status, last_error, last_fetched_at FROM source_references ORDER BY id`).all().map((r) => ({
    source: String(r.seed_key),
    last_fact_count: num(r.last_fact_count),
    fetch_status: r.fetch_status as WorkerStateEntry['fetch_status'],
    last_error: r.last_error == null ? null : String(r.last_error),
    last_fetched_at: r.last_fetched_at == null ? null : String(r.last_fetched_at),
  }));
}

/* ---------- SQLite → 静态 JSON ---------- */

// 计费方式的展示顺序只在 src/lib/billing.ts 定义一次（REVIEW 4.8）
const MODE_RANK = new Map<string, number>(BILLING_MODE_ORDER.map((m, i) => [m, i]));

/** buildStaticExport 的输出文件名（data/export/<name>.json）；前端在 src/lib/data.ts 里逐个 import */
export const STATIC_EXPORT_FILES = ['meta', 'offers', 'changes', 'sources', 'organizations', 'models', 'reserved_plans', 'token_plans'] as const;

export interface StaticExport {
  meta: Json;
  offers: Json[];
  changes: Json[];
  sources: Json[];
  organizations: Json[];
  models: Json[];
  reserved_plans: Json[];
  token_plans: Json[];
}

export function buildStaticExport(db: DB, seed: SeedFile): StaticExport {
  const now = nowUtc();
  // 时间窗比较统一走毫秒时间戳（含 valid_from、与 ISO 精度无关），见 src/db/time.ts
  const nowMs = parseInstant(now)!;
  const orgById = new Map(db.prepare<[], Json>(`SELECT id, seed_key, name, type, official_site, notes, parent_group FROM organizations`).all().map((r) => [Number(r.id), r]));
  const sourceById = new Map(db.prepare<[], Json>(`SELECT id, seed_key, url, publisher, source_type, captured_at, fetch_status FROM source_references`).all().map((r) => [Number(r.id), r]));
  const modelById = new Map(
    db.prepare<[], Json>(`SELECT id, seed_key, canonical_id, display_name, owner_org_id, context_window, modalities, aliases FROM models`).all().map((r) => [Number(r.id), r]),
  );
  const sourceRef = (id: unknown) => {
    const s = sourceById.get(Number(id));
    if (!s) return null;
    return { id: Number(s.id), seed_key: s.seed_key, url: s.url, publisher: s.publisher ?? null, source_type: s.source_type, captured_at: s.captured_at ?? null, fetch_status: s.fetch_status };
  };
  const modelRef = (id: unknown) => {
    const m = modelById.get(Number(id));
    if (!m) return null;
    return {
      id: Number(m.id),
      seed_key: m.seed_key,
      canonical_id: m.canonical_id,
      display_name: m.display_name,
      context_window: m.context_window == null ? null : Number(m.context_window),
      modalities: parseJsonArray(m.modalities),
      aliases: parseJsonArray(m.aliases),
      owner_org_id: m.owner_org_id == null ? null : Number(m.owner_org_id),
    };
  };

  const cols = MICRO_FIELDS.join(', ');
  const ruleStmt = db.prepare<[number], Json>(`SELECT id, seed_key, billing_mode, unit, tier_min_tokens, tier_max_tokens, ${cols}, free_quota_desc, currency, fx_rate_micro, verified_at, verified_by, valid_from, valid_to, locked, source_id FROM pricing_rules WHERE offer_id = ?`);
  const attrStmt = db.prepare<[number], Json>(`SELECT sla_percent_micro, sla_scope_note, rate_limit_tpm, rate_limit_rpm, p95_latency_ms, private_deployment, audit_log, compliance_notes, verified_at, verified_by, source_id FROM service_attributes WHERE offer_id = ?`);
  const offerRows = db
    .prepare<[], Json>(`SELECT o.id, o.seed_key, o.provider_model_id, o.deployment, o.direct_connect_cn, o.invoice_support, o.data_retention, o.status, o.provider_org_id, o.model_id FROM offers o ORDER BY o.id`)
    .all();

  const offers = offerRows.map((o) => {
    const org = orgById.get(Number(o.provider_org_id));
    const attrs = attrStmt.get(Number(o.id));
    const attrSource = attrs ? sourceRef(attrs.source_id) : null;
    return {
      id: Number(o.id),
      slug: slugify(String(o.seed_key)),
      seed_key: o.seed_key,
      provider_model_id: o.provider_model_id,
      deployment: o.deployment,
      direct_connect_cn: o.direct_connect_cn == null ? null : Number(o.direct_connect_cn),
      invoice_support: o.invoice_support == null ? null : Number(o.invoice_support),
      data_retention: o.data_retention ?? null,
      status: o.status,
      provider: org
        ? { id: Number(org.id), seed_key: org.seed_key, name: org.name, type: org.type, official_site: org.official_site ?? null, notes: org.notes ?? null, parent_group: org.parent_group ?? null }
        : null,
      model: modelRef(o.model_id),
      pricing_rules: ruleStmt
        .all(Number(o.id))
        // 生效时间窗按解析后的时间戳判断（含 valid_from、精度无关）；直接比字符串会漏掉 valid_from
        .filter((r) => isRuleInEffect(String(r.valid_from ?? '') || null, String(r.valid_to ?? '') || null, nowMs))
        .sort((a, b) => (MODE_RANK.get(String(a.billing_mode)) ?? 99) - (MODE_RANK.get(String(b.billing_mode)) ?? 99) || Number(a.id) - Number(b.id))
        .map((r) => ({
          id: Number(r.id),
          seed_key: r.seed_key,
          billing_mode: r.billing_mode,
          unit: r.unit,
          tier_min_tokens: r.tier_min_tokens == null ? null : Number(r.tier_min_tokens),
          tier_max_tokens: r.tier_max_tokens == null ? null : Number(r.tier_max_tokens),
          ...Object.fromEntries(MICRO_FIELDS.map((f) => [f, r[f] == null ? null : Number(r[f])])),
          free_quota_desc: r.free_quota_desc ?? null,
          currency: r.currency,
          fx_rate_micro: Number(r.fx_rate_micro),
          verified_at: r.verified_at,
          verified_by: r.verified_by,
          valid_from: r.valid_from ?? null,
          valid_to: r.valid_to ?? null,
          locked: Number(r.locked) === 1,
          source: sourceRef(r.source_id),
        })),
      service_attributes: attrs
        ? {
            sla_percent_micro: attrs.sla_percent_micro == null ? null : Number(attrs.sla_percent_micro),
            sla_scope_note: attrs.sla_scope_note ?? null,
            rate_limit_tpm: attrs.rate_limit_tpm == null ? null : Number(attrs.rate_limit_tpm),
            rate_limit_rpm: attrs.rate_limit_rpm == null ? null : Number(attrs.rate_limit_rpm),
            p95_latency_ms: attrs.p95_latency_ms == null ? null : Number(attrs.p95_latency_ms),
            private_deployment: attrs.private_deployment == null ? null : Number(attrs.private_deployment),
            audit_log: attrs.audit_log == null ? null : Number(attrs.audit_log),
            compliance_notes: attrs.compliance_notes ?? null,
            verified_at: attrs.verified_at ?? null,
            verified_by: attrs.verified_by ?? null,
            source: attrSource ? { url: attrSource.url, publisher: attrSource.publisher, source_type: attrSource.source_type } : null,
          }
        : null,
    };
  });

  const reservedPlans = db
    .prepare<[], Json>(`SELECT p.id, p.seed_key, p.provider_org_id, p.offer_id, p.plan_name, p.reserved_tpm, p.monthly_fee_micro, p.currency, p.fx_rate_micro, p.billing_cycle, p.commitment_note, p.notes, p.verified_at, p.verified_by, p.source_id, org.seed_key AS provider_seed_key, org.name AS provider_name, org.type AS provider_type, o.seed_key AS offer_key, m.display_name AS model_name FROM reserved_tpm_plans p JOIN organizations org ON org.id = p.provider_org_id LEFT JOIN offers o ON o.id = p.offer_id LEFT JOIN models m ON m.id = o.model_id ORDER BY p.id`)
    .all()
    .map((r) => {
      const s = sourceRef(r.source_id);
      return {
        id: Number(r.id),
        seed_key: r.seed_key,
        provider_org_id: Number(r.provider_org_id),
        offer_id: r.offer_id == null ? null : Number(r.offer_id),
        offer_slug: r.offer_key ? slugify(String(r.offer_key)) : null,
        provider_seed_key: r.provider_seed_key,
        provider_name: r.provider_name,
        provider_type: r.provider_type,
        model_name: r.model_name ?? null,
        plan_name: r.plan_name,
        reserved_tpm: r.reserved_tpm == null ? null : Number(r.reserved_tpm),
        monthly_fee_micro: r.monthly_fee_micro == null ? null : Number(r.monthly_fee_micro),
        currency: r.currency,
        fx_rate_micro: Number(r.fx_rate_micro),
        billing_cycle: r.billing_cycle ?? null,
        commitment_note: r.commitment_note ?? null,
        notes: r.notes ?? null,
        verified_at: r.verified_at,
        verified_by: r.verified_by,
        source: s ? { url: s.url, publisher: s.publisher, source_type: s.source_type } : null,
      };
    });

  const tokenPlans = db
    .prepare<[], Json>(`SELECT t.id, t.seed_key, t.offer_id, t.audience, t.series, t.series_note, t.name, t.region, t.monthly_fee_micro, t.promo_monthly_fee_micro, t.currency, t.fx_rate_micro, t.monthly_tokens, t.monthly_points, t.bonus_points, t.input_price_micro, t.output_price_micro, t.cache_hit_input_micro, t.offpeak_multiplier_micro, t.offpeak_window, t.annual_discount_micro, t.stacked_discount_micro, t.overage_on_demand, t.notes, t.source_id, t.verified_at, t.verified_by, t.provider_org_id, org.seed_key AS provider_seed_key, org.name AS provider_name, org.type AS provider_type, org.official_site AS provider_official_site, org.notes AS provider_notes, org.parent_group AS provider_parent_group, o.seed_key AS offer_key, o.provider_model_id AS offer_provider_model_id, o.model_id AS offer_model_id FROM token_plans t JOIN organizations org ON org.id = t.provider_org_id LEFT JOIN offers o ON o.id = t.offer_id ORDER BY t.id`)
    .all()
    .map((r) => {
      const s = sourceRef(r.source_id);
      const micro = (v: unknown) => (v == null ? null : Number(v));
      return {
        id: Number(r.id),
        seed_key: r.seed_key,
        provider: { id: Number(r.provider_org_id), seed_key: r.provider_seed_key, name: r.provider_name, type: r.provider_type, official_site: r.provider_official_site ?? null, notes: r.provider_notes ?? null, parent_group: r.provider_parent_group ?? null },
        offer_id: r.offer_id == null ? null : Number(r.offer_id),
        offer: r.offer_key ? { id: Number(r.offer_id), slug: slugify(String(r.offer_key)), provider_model_id: r.offer_provider_model_id, model: modelRef(r.offer_model_id) } : null,
        audience: r.audience,
        series: r.series,
        series_note: r.series_note ?? null,
        name: r.name,
        region: r.region ?? null,
        monthly_fee_micro: micro(r.monthly_fee_micro),
        promo_monthly_fee_micro: micro(r.promo_monthly_fee_micro),
        currency: r.currency,
        fx_rate_micro: Number(r.fx_rate_micro),
        monthly_tokens: micro(r.monthly_tokens),
        monthly_points: micro(r.monthly_points),
        bonus_points: micro(r.bonus_points),
        input_price_micro: micro(r.input_price_micro),
        output_price_micro: micro(r.output_price_micro),
        cache_hit_input_micro: micro(r.cache_hit_input_micro),
        offpeak_multiplier_micro: micro(r.offpeak_multiplier_micro),
        offpeak_window: r.offpeak_window ?? null,
        annual_discount_micro: micro(r.annual_discount_micro),
        stacked_discount_micro: micro(r.stacked_discount_micro),
        overage_on_demand: micro(r.overage_on_demand),
        notes: r.notes ?? null,
        verified_at: r.verified_at,
        verified_by: r.verified_by,
        source: s,
      };
    });

  const changes = db
    .prepare<[], Json>(`SELECT e.id, e.offer_id, e.provider_org_id, e.token_plan_id, e.reserved_plan_id, e.pricing_rule_id, e.field_changed, e.old_value, e.new_value, e.effective_at, e.detected_at, e.review_status, o.seed_key AS offer_key, o.provider_model_id, r.billing_mode, r.seed_key AS rule_key, s.url AS source_url, s.publisher AS source_publisher, org.name AS provider_name, org.type AS provider_type, m.display_name AS model_name, t.name AS token_plan_name, p.plan_name AS reserved_plan_name FROM price_change_events e LEFT JOIN offers o ON o.id = e.offer_id LEFT JOIN organizations org ON org.id = COALESCE(e.provider_org_id, o.provider_org_id) LEFT JOIN models m ON m.id = o.model_id LEFT JOIN token_plans t ON t.id = e.token_plan_id LEFT JOIN reserved_tpm_plans p ON p.id = e.reserved_plan_id LEFT JOIN pricing_rules r ON r.id = e.pricing_rule_id LEFT JOIN source_references s ON s.id = e.source_id ORDER BY e.detected_at DESC, e.id DESC`)
    .all()
    .map((r) => ({
      id: Number(r.id),
      offer_id: r.offer_id == null ? null : Number(r.offer_id),
      offer_slug: r.offer_key ? slugify(String(r.offer_key)) : null,
      provider_name: r.provider_name,
      provider_type: r.provider_type ?? null,
      model_name: r.model_name ?? null,
      provider_model_id: r.provider_model_id ?? null,
      token_plan_name: r.token_plan_name ?? null,
      reserved_plan_name: r.reserved_plan_name ?? null,
      rule_seed_key: r.rule_key ?? null,
      billing_mode: r.billing_mode ?? null,
      field_changed: r.field_changed,
      old_value: r.old_value == null ? null : String(r.old_value),
      new_value: r.new_value == null ? null : String(r.new_value),
      effective_at: r.effective_at ?? null,
      detected_at: r.detected_at,
      source_url: r.source_url ?? null,
      source_publisher: r.source_publisher ?? null,
      review_status: r.review_status,
    }));

  const sources = db
    .prepare<[], Json>(`SELECT id, seed_key, url, publisher, source_type, captured_at, fetch_status, last_error, last_fetched_at, min_facts, shrink_tolerance, last_fact_count FROM source_references ORDER BY id`)
    .all()
    .map((r) => ({ ...r, id: Number(r.id), min_facts: Number(r.min_facts), shrink_tolerance: Number(r.shrink_tolerance), last_fact_count: num(r.last_fact_count) }));

  const organizations = [...orgById.values()]
    .sort((a, b) => Number(a.id) - Number(b.id))
    .map((r) => ({ id: Number(r.id), seed_key: r.seed_key, name: r.name, type: r.type, official_site: r.official_site ?? null, notes: r.notes ?? null, parent_group: r.parent_group ?? null }));

  const activeOffers = new Map<number, number>();
  for (const o of offers) if (o.model && o.status === 'active') activeOffers.set(o.model.id, (activeOffers.get(o.model.id) ?? 0) + 1);
  const providerAliases = new Map<number, string[]>();
  for (const a of db.prepare<[], Json>(`SELECT model_id, alias FROM model_aliases WHERE provider_org_id IS NOT NULL ORDER BY id`).all()) {
    const mid = Number(a.model_id);
    providerAliases.set(mid, [...(providerAliases.get(mid) ?? []), String(a.alias)]);
  }
  const models = [...modelById.values()]
    .sort((a, b) => Number(a.id) - Number(b.id))
    .map((m) => ({
      id: Number(m.id),
      seed_key: m.seed_key,
      canonical_id: m.canonical_id,
      display_name: m.display_name,
      context_window: m.context_window == null ? null : Number(m.context_window),
      modalities: parseJsonArray(m.modalities),
      aliases: parseJsonArray(m.aliases),
      provider_aliases: providerAliases.get(Number(m.id)) ?? [],
      owner_org_id: num(m.owner_org_id),
      active_offers: activeOffers.get(Number(m.id)) ?? 0,
    }));

 const counts = {
   organizations: organizations.length,
    /** 有报价的供应商数：不含只做模型研发、本站未收录其报价的模型厂商 */
    selling_organizations: new Set(offerRows.map((o) => Number(o.provider_org_id))).size,
    models: models.length,
    offers: offers.length,
    pricing_rules: offers.reduce((n, o) => n + o.pricing_rules.length, 0),
    reserved_plans: reservedPlans.length,
    token_plans: tokenPlans.length,
    change_events: changes.length,
  };
  const meta = {
    snapshot_date: seed.snapshot_date,
    generated_at: now,
    data_notice: seed.data_notice ?? null,
    fx_rates: seed.fx_rates ?? null,
    counts,
  };
  return { meta, offers, changes, sources, organizations, models, reserved_plans: reservedPlans, token_plans: tokenPlans };
}
