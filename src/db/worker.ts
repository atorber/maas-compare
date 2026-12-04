import type { Statement } from 'better-sqlite3';
import { nowUtc, type DB } from './index';
import { isMicroField } from './queries';
import type { MicroField, WorkerStateEntry } from './seed';

/**
 * 价格采集 Worker。
 *
 * 设计原则（来自规格）：
 *   - 每个来源独立运行、独立失败，互不串行；
 *   - 抓取失败（HTTP 非 200、robots 禁止、超时）→ 来源标记 stale，不写入任何数据；
 *   - 事实数低于 minFacts 或低于上次 × shrinkTolerance → 熔断（防页面改版导致"假降价"）；
 *   - 事务内幂等写快照（source_facts），只有数值真正变化且旧值非 NULL 时才写 price_change_events；
 *   - 新值为 NULL 时写入 NULL（页面显示"未核实"），不沿用旧值。
 */

export type SourceAdapter = 'html_table' | 'json';
export type FactField = MicroField | 'model';
export type CellKind = 'multiplier' | 'percent';

export interface WorkerSourceConfig {
  /** source_references.seed_key，例如 "src:zhipu-pricing" */
  source: string;
  /** organizations.seed_key，用于把事实匹配到该供应商的 offer */
  provider_org: string;
  adapter: SourceAdapter;
  /** 未填则使用 source_references.url */
  url?: string;
  enabled?: boolean;
  /** 需要浏览器渲染时为 true（需安装 playwright 并提供注入的 fetcher/渲染器） */
  render?: boolean;
  /** 事实写入的计费模式，默认 on_demand */
  billing_mode?: string;
  /** html_table：表头别名 → 字段 */
  columns?: Partial<Record<FactField, string[]>>;
  /** json：列表路径（点路径），例如 "data" */
  list_path?: string;
  /** json：字段路径，例如 { model: "id", input_price_micro: "input" } */
  fields?: Partial<Record<FactField, string>>;
  /** json：数值单位换算到"元"的倍数（例如接口以元返回则 1，以万元返回则 10000），默认 1 */
  unit_scale?: number;
  timeout_ms?: number;
}

export interface FetchResponse {
  status: number;
  text: string;
}
export type Fetcher = (url: string) => Promise<FetchResponse>;

export interface Fact {
  modelText: string;
  field: MicroField;
  valueMicro: number | null;
}

export interface FactChange {
  offer_seed_key: string;
  field: MicroField;
  old: number | null;
  new: number | null;
}

export interface SourceResult {
  source: string;
  status: 'ok' | 'stale';
  factCount: number;
  changes: FactChange[];
  error?: string;
}

export interface WorkerDeps {
  fetcher?: Fetcher;
  robots?: (url: string) => boolean | Promise<boolean>;
  now?: () => string;
}

const UA = 'maas-compare/0.1 (+read-only pricing aggregator; respects robots.txt)';
const DEFAULT_MODEL_HEADERS = ['模型', '模型名称', 'Model', '模型 ID', '模型ID'];

/* ---------- 抓取 ---------- */

export const defaultFetcher: Fetcher = async (url) => {
  const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/json' }, signal: AbortSignal.timeout(20000) });
  return { status: res.status, text: await res.text() };
};

const robotsCache = new Map<string, { allowed: boolean; at: number }>();

/** 极简 robots.txt 解析：仅看 User-agent:* 组的 Disallow/Allow 前缀规则（结果缓存 1 小时）。 */
export async function isAllowedByRobots(url: string): Promise<boolean> {
  const u = new URL(url);
  const key = `${u.protocol}//${u.host}`;
  const hit = robotsCache.get(key);
  if (hit && Date.now() - hit.at < 3600_000) return hit.allowed;
  let allowed = true;
  try {
    const res = await fetch(`${key}/robots.txt`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(10_000) });
    if (res.status === 200) {
      const lines = (await res.text()).split(/\r?\n/).map((l) => l.replace(/#.*$/, '').trim());
      let inStar = false;
      const rules: { allow: boolean; prefix: string }[] = [];
      for (const line of lines) {
        const m = /^(user-agent|disallow|allow)\s*:\s*(.*)$/i.exec(line);
        if (!m) continue;
        if (/^user-agent$/i.test(m[1])) {
          if (rules.length) break; // 下一个组开始
          inStar = m[2] === '*';
        } else if (inStar) {
          rules.push({ allow: /^allow$/i.test(m[1]), prefix: m[2] });
        }
      }
      const path = u.pathname + u.search;
      let best: { allow: boolean; len: number } | null = null;
      for (const r of rules) {
        if (path.startsWith(r.prefix) && (!best || r.prefix.length > best.len)) best = { allow: r.allow, len: r.prefix.length };
      }
      if (best) allowed = best.allow;
    }
  } catch {
    // robots 拉取失败视为不限制
  }
  robotsCache.set(key, { allowed, at: Date.now() });
  return allowed;
}

interface PlaywrightLike {
  chromium: { launch(): Promise<{ newPage(opts?: { userAgent?: string }): Promise<{ goto(url: string, opts?: unknown): Promise<{ status(): number }>; content(): Promise<string> }>; close(): Promise<void> }> };
}

async function renderWithPlaywright(url: string, timeoutMs: number): Promise<FetchResponse> {
  let pw: PlaywrightLike;
  try {
    const moduleName = 'playwright';
    pw = (await import(moduleName)) as PlaywrightLike;
  } catch {
    throw new Error('页面需要浏览器渲染但未安装 playwright（npm i -D playwright && npx playwright install chromium）');
  }
  const browser = await pw.chromium.launch();
  try {
    const page = await browser.newPage({ userAgent: UA });
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    if (!resp || resp.status() !== 200) throw new Error(`HTTP ${resp ? resp.status() : 'no response'}`);
    return { status: 200, text: await page.content() };
  } finally {
    await browser.close();
  }
}

async function fetchSource(cfg: WorkerSourceConfig, url: string, deps: WorkerDeps): Promise<FetchResponse> {
  const fetcher = deps.fetcher ?? defaultFetcher;
  if (cfg.render && deps.fetcher) return fetcher(url);
  if (cfg.render) return renderWithPlaywright(url, cfg.timeout_ms ?? 30_000);
  const robots = deps.robots ?? isAllowedByRobots;
  if (!(await robots(url))) throw new Error('robots.txt 禁止抓取该路径');
  const res = await fetcher(url);
  if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
  return res;
}

/* ---------- 解析 ---------- */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', times: '×', yen: '¥', comma: ',' };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
export function stripTags(html: string): string {
  return decodeEntities(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/**
 * 单元格文本 → 微单位整数。元/百万 tokens → ×1e6；"3 折" → 0.3×1e6（multiplier）；"99.9%" → ×1e6（percent）。
 * 无法识别（"--"、"暂不支持"、空）→ null。
 */
export function parseCellMicro(text: string, kind?: CellKind): number | null {
  const raw = text.replace(/\s+/g, '').trim();
  if (!raw || /^[-–—]+$/u.test(raw) || /^(暂不支持|无|n\/a|待定|暂无)$/i.test(raw)) return null;
  const zh = /^(\d+(?:\.\d+)?)折$/u.exec(raw);
  if (zh) return Math.round(parseFloat(zh[1]) * 100_000);
  const m = /[¥$￥]?\s*(\d[\d,]*(?:\.\d+)?)\s*(百万tokens\/1m|\/1m|\/百万tokens|百万tokens)?\s*(x|×)?\s*(%|％)?/i.exec(raw);
  if (!m || m[1] == null) return null;
  const num = parseFloat(m[1].replace(/,/g, ''));
  if (!Number.isFinite(num)) return null;
  if (kind === 'multiplier' || m[3]) return Math.round(num * 1_000_000);
  if (kind === 'percent' || m[4]) return Math.round(num * 1_000_000);
  return Math.round(num * 1_000_000);
}

interface ParsedTable {
  headers: string[];
  rows: string[][];
}
function extractTables(html: string): ParsedTable[] {
  const out: ParsedTable[] = [];
  const tableRe = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
  let t: RegExpExecArray | null;
  while ((t = tableRe.exec(html))) {
    const headers: string[] = [];
    const rows: string[][] = [];
    const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let r: RegExpExecArray | null;
    while ((r = rowRe.exec(t[1]))) {
      const cells = [...r[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => stripTags(c[1]));
      if (!cells.length) continue;
      if (/<th\b/i.test(r[1]) && !headers.length) headers.push(...cells);
          else rows.push(cells);
        }
    if (headers.length && rows.length) out.push({ headers, rows });
  }
  return out;
}

function headerIndex(headers: string[], aliases: string[] | undefined): number {
  const list = aliases ?? [];
  const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase();
  for (const a of list) {
    const i = headers.findIndex((h) => norm(h) === norm(a));
    if (i >= 0) return i;
  }
  for (const a of list) {
    const i = headers.findIndex((h) => norm(h).includes(norm(a)));
    if (i >= 0) return i;
  }
  return -1;
}

function getByPath(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, k) => (acc != null && typeof acc === 'object' ? (acc as Record<string, unknown>)[k] : undefined), obj);
}

/** 从页面/接口文本中提取事实（不访问数据库）。 */
export function extractFacts(cfg: WorkerSourceConfig, text: string): Fact[] {
  const facts: Fact[] = [];
  if (cfg.adapter === 'json') {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('JSON 解析失败');
    }
    const list = cfg.list_path ? getByPath(data, cfg.list_path) : data;
    if (!Array.isArray(list)) throw new Error(`list_path "${cfg.list_path ?? ''}" 不是数组`);
    const fields = cfg.fields ?? {};
    const scale = cfg.unit_scale ?? 1;
    for (const item of list) {
      if (item == null || typeof item !== 'object') continue;
      const modelText = fields.model ? getByPath(item, fields.model) : undefined;
      if (modelText == null) continue;
      for (const [field, p] of Object.entries(fields)) {
        if (field === 'model' || !isMicroField(field) || !p) continue;
        const v = getByPath(item, p);
        const n = typeof v === 'number' ? v : typeof v === 'string' ? parseCellMicro(v) : null;
        facts.push({ modelText: String(modelText), field, valueMicro: n == null ? null : Math.round(n * scale * 1_000_000) });
      }
    }
    return facts;
  }
  const cols = cfg.columns ?? {};
  const tables = extractTables(text);
  for (const { headers, rows } of tables) {
    const mi = headerIndex(headers, cols.model ?? DEFAULT_MODEL_HEADERS);
    if (mi < 0) continue;
    const idx: Partial<Record<MicroField, number>> = {};
    for (const f of MICRO_FIELD_LIST) {
      const i = headerIndex(headers, cols[f]);
      if (i >= 0 && i !== mi) idx[f] = i;
    }
    if (!Object.keys(idx).length) continue;
    for (const row of rows) {
      const modelText = row[mi];
      if (!modelText) continue;
      for (const [f, i] of Object.entries(idx) as Array<[MicroField, number]>) {
        const cell = row[i];
        facts.push({ modelText, field: f, valueMicro: cell == null ? null : parseCellMicro(cell, f.endsWith('multiplier_micro') ? 'multiplier' : undefined) });
      }
    }
  }
  return facts;
}
const MICRO_FIELD_LIST: MicroField[] = ['input_price_micro', 'output_price_micro', 'cache_hit_input_micro', 'cache_write_micro', 'batch_input_micro', 'batch_output_micro', 'peak_multiplier_micro', 'offpeak_multiplier_micro'];

/* ---------- 入库 ---------- */

interface ResolvedFact extends Fact {
  ruleId: number;
  offerId: number;
  offerSeedKey: string;
}

function resolveFacts(db: DB, cfg: WorkerSourceConfig, facts: Fact[]): { resolved: ResolvedFact[]; unresolved: number } {
  const org = db.prepare<[string], { id: number }>(`SELECT id FROM organizations WHERE seed_key = ?`).get(cfg.provider_org);
  if (!org) throw new Error(`provider_org ${cfg.provider_org} 不存在`);
  const mode = cfg.billing_mode ?? 'on_demand';
  const stmt = db.prepare<[number, string, string], { rule_id: number; offer_id: number; offer_seed_key: string }>(
    `SELECT pr.id AS rule_id, o.id AS offer_id, o.seed_key AS offer_seed_key
       FROM offers o JOIN pricing_rules pr ON pr.offer_id = o.id
      WHERE o.provider_org_id = ? AND LOWER(o.provider_model_id) = LOWER(?) AND pr.billing_mode = ? AND o.status = 'active'`,
  );
  const resolved: ResolvedFact[] = [];
  const seen = new Set<string>();
  for (const f of facts) {
    const key = `${f.modelText}\u0000${f.field}`;
    if (seen.has(key)) continue;
    const row = stmt.get(org.id, f.modelText.trim(), mode);
    if (!row) continue;
    seen.add(key);
    resolved.push({ ...f, ruleId: row.rule_id, offerId: row.offer_id, offerSeedKey: row.offer_seed_key });
  }
  return { resolved, unresolved: facts.length - resolved.length };
}

type RuleValueRow = { offer_id: number; seed_key: string; v: number | null };

export async function processSource(db: DB, cfg: WorkerSourceConfig, deps: WorkerDeps = {}): Promise<SourceResult> {
  const now = deps.now ?? nowUtc;
  const result: SourceResult = { source: cfg.source, status: 'stale', factCount: 0, changes: [] };
  const src = db.prepare<[string], { id: number; url: string; min_facts: number; shrink_tolerance: number; last_fact_count: number | null }>(`SELECT id, url, min_facts, shrink_tolerance, last_fact_count FROM source_references WHERE seed_key = ?`).get(cfg.source);
  const fail = (err: unknown): SourceResult => {
    const msg = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    if (src) db.prepare(`UPDATE source_references SET fetch_status = 'stale', last_error = ? WHERE id = ?`).run(msg, src.id);
    result.status = 'stale';
    result.error = msg;
    return result;
  };
  if (!src) return fail(new Error(`source ${cfg.source} 不在 source_references 中`));

  try {
    const url = cfg.url ?? src.url;
    const res = await fetchSource(cfg, url, deps);
    const facts = extractFacts(cfg, res.text);
    result.factCount = facts.length;
    if (facts.length < src.min_facts) throw new Error(`事实数 ${facts.length} 低于 minFacts ${src.min_facts}，疑似页面改版`);
    if (src.last_fact_count != null && facts.length < Math.floor(src.last_fact_count * src.shrink_tolerance)) {
      throw new Error(`事实数骤降：${facts.length} < ${Math.floor(src.last_fact_count * src.shrink_tolerance)}（上次 ${src.last_fact_count} × ${src.shrink_tolerance}）`);
    }
    const { resolved, unresolved } = resolveFacts(db, cfg, facts);
    if (unresolved) console.warn(`[${cfg.source}] ${unresolved} 条事实未匹配到 offer`);

    const ts = now();
    // 按字段缓存 prepared 语句（字段名来自 MICRO_FIELDS 白名单，已由 resolveFacts 过滤）
    const ruleStmts = new Map<MicroField, Statement<[number], RuleValueRow>>();
    const updateStmts = new Map<MicroField, Statement<[number | null, string, number, number], void>>();
    const getRule = (f: MicroField): ((id: number) => RuleValueRow | undefined) => {
      let s = ruleStmts.get(f);
      if (!s) {
        s = db.prepare<[number], RuleValueRow>(`SELECT offer_id, seed_key, ${f} AS v FROM pricing_rules WHERE id = ?`);
        ruleStmts.set(f, s);
      }
      return s.get.bind(s);
    };
    const getUpdate = (f: MicroField): ((...p: [number | null, string, number, number]) => void) => {
      let s = updateStmts.get(f);
      if (!s) {
        s = db.prepare<[number | null, string, number, number], void>(`UPDATE pricing_rules SET ${f} = ?, verified_at = ?, verified_by = 'auto', source_id = ? WHERE id = ?`);
        updateStmts.set(f, s);
      }
      return s.run.bind(s);
    };
    const snapshot = db.prepare<[number, string], { value: string | null }>(`SELECT value FROM source_facts WHERE pricing_rule_id = ? AND field_name = ?`);
    const upsertSnapshot = db.prepare<[number, string, string | null, string, number], void>(`INSERT INTO source_facts (pricing_rule_id, field_name, value, observed_at, source_id) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (pricing_rule_id, field_name) DO UPDATE SET value = excluded.value, observed_at = excluded.observed_at, source_id = excluded.source_id`);
    const insertEvent = db.prepare<[number, number, string, string | null, string | null, string, number, string], void>(
      `INSERT INTO price_change_events (offer_id, pricing_rule_id, field_changed, old_value, new_value, detected_at, source_id, review_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'auto_detected', ?)`,
    );

    db.transaction(() => {
      for (const f of resolved) {
        const rule = getRule(f.field)(f.ruleId);
        const snap = snapshot.get(f.ruleId, f.field);
        const old = snap ? (snap.value == null ? null : Number(snap.value)) : rule ? rule.v : null;
        if (old !== f.valueMicro) {
          if (old !== null) {
            insertEvent.run(f.offerId, f.ruleId, f.field, String(old), f.valueMicro == null ? null : String(f.valueMicro), ts, src.id, ts);
            result.changes.push({ offer_seed_key: f.offerSeedKey, field: f.field, old, new: f.valueMicro });
          }
          getUpdate(f.field)(f.valueMicro, ts, src.id, f.ruleId);
        }
        upsertSnapshot.run(f.ruleId, f.field, f.valueMicro == null ? null : String(f.valueMicro), ts, src.id);
      }
      db.prepare(`UPDATE source_references SET fetch_status = 'ok', last_error = NULL, last_fact_count = ?, last_fetched_at = ? WHERE id = ?`).run(facts.length, ts, src.id);
    })();
    result.status = 'ok';
    return result;
  } catch (err) {
    return fail(err);
  }
}

/** 并发运行所有启用的来源；单个来源失败只影响自身。 */
export async function runWorker(db: DB, configs: WorkerSourceConfig[], deps: WorkerDeps = {}): Promise<SourceResult[]> {
  const enabled = configs.filter((c) => c.enabled !== false);
  return Promise.all(enabled.map((cfg) => processSource(db, cfg, deps)));
}

export type { WorkerStateEntry };
