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

export type SourceAdapter = 'html_table' | 'markdown_table' | 'json' | 'embedded_json' | 'qianfan_pricing' | 'tencent_pricing';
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
  /** html_table：只解析页面中第 N 张表（0 起），用于同页含多地域/多品类表格的页面。默认解析全部 */
  table_index?: number;
  /** html_table：只解析指定的多张表（0 起），优先于 table_index；用于同页含多品类但夹带地域表的页面 */
  table_indices?: number[];
  /** html_table：模型单元格为空时沿用上一行的模型名（rowspan/续行，如 峰谷计费 的第二行） */
  model_carry?: boolean;
  /** html_table：某列表头含 column 文本且单元格含 contains 文本的行整行跳过（如 峰谷计费=空闲时段） */
  skip_rows_where?: { column: string; contains: string };
  /** html_table：阶梯列（表头别名，如 "单次请求的输入 Token 数"）。配置后每行事实携带 tierMin/tierMax，
   *  只匹配 billing_mode=tiered 且 tier_min_tokens 相同的规则；单元格为空视为不分阶梯 */
  tier_column?: string[];
  /** html_table：表头行数。1 = 首行即表头（允许 <td> 表头）；≥2 = 合并前 N 行（自动展开 colspan）。默认取首个含 <th> 的行 */
  header_rows?: number;
  /** html_table：表布局。columns = 转置表（模型在表头列，指标在行首），默认 rows（模型一行） */
  layout?: 'rows' | 'columns';
  /** layout=columns：行首指标文本（includes 匹配）→ 字段 */
  row_fields?: Partial<Record<MicroField, string[]>>;
  /** layout=columns：只保留行首（非模型列）含该文本的行，例如 "高峰时段" */
  row_filter?: string;
  /** 从模型文本中去掉脚注的正则，例如 "\\(\\d+\\)$" 把 "deepseek-flash(1)" 变成 "deepseek-flash" */
  model_strip?: string;
  /** markdown_table：只解析所在小节标题（如 "## 在线推理（常规）"）含该文本的表 */
  section?: string;
  /** json / embedded_json：列表路径（点路径），例如 "data"；embedded_json 的路径按文本定位，如 "data.models" */
  list_path?: string;
  /** embedded_json：`specification` 取值 → 字段，例如 {"prompt":"input_price_micro","completion":"output_price_micro"} */
  spec_fields?: Record<string, MicroField>;
  /** embedded_json：只保留该字段等于该值的条目，例如 subType=chat */
  where?: { field: string; equals: string };
  /** embedded_json：条目内价格数组路径，默认 "pricing" */
  pricing_path?: string;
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
  /** 阶梯下限/上限（token 数，含下限、不含上限）；非阶梯来源为空 */
  tierMin?: number | null;
  tierMax?: number | null;
  /** 纵向价格表可以在一个来源中同时提供多个计费模式。 */
  billingMode?: 'on_demand' | 'peak_offpeak' | 'tiered';
  /** 单元格有内容但无法解析为价格（如"价格面议"）：不是"暂不支持"这类明确的空值，视为页面改版信号，整源不写入 */
  unparsed?: boolean;
  /** 原始单元格文本，仅用于错误提示 */
  raw?: string;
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
  /** 从页面提取出的事实条数（解析后、匹配前） */
  factCount: number;
  /** 匹配到本站报价的事实条数（去重后） */
  matched: number;
  /** 实际写入报价的事实条数（不含被人工锁定跳过的） */
  updated: number;
  changes: FactChange[];
  /** 命中已人工锁定（pricing_rules.locked = 1）规则而被跳过的事实数 */
  locked: number;
  error?: string;
}

export interface WorkerDeps {
  fetcher?: Fetcher;
  robots?: (url: string) => boolean | Promise<boolean>;
  now?: () => string;
}

const UA = 'maas-compare/0.1 (+read-only pricing aggregator; respects robots.txt)';
const DEFAULT_MODEL_HEADERS = ['模型', '模型名称', 'Model', '模型 ID', '模型ID'];
const ZERO_WIDTH = /[\u200B-\u200D\uFEFF]/g;

/* ---------- 抓取 ---------- */

export const defaultFetcher: Fetcher = async (url) => {
  const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/json' }, signal: AbortSignal.timeout(20000) });
  return { status: res.status, text: await res.text() };
};

type RobotsRule = { allow: boolean; prefix: string };
/** 按 origin 缓存解析后的规则（1 小时），每次请求再按具体路径求值；同一站点不同路径可以有不同的允许结果。 */
const robotsCache = new Map<string, { rules: RobotsRule[] | null; at: number }>();

/** 极简 robots.txt 解析：仅看 User-agent:* 组的 Disallow/Allow 前缀规则（规则缓存 1 小时，按请求路径匹配）。 */
export async function isAllowedByRobots(url: string): Promise<boolean> {
  const u = new URL(url);
  const key = `${u.protocol}//${u.host}`;
  let hit = robotsCache.get(key);
  if (!hit || Date.now() - hit.at >= 3600_000) {
    let rules: RobotsRule[] | null = null;
    try {
      const res = await fetch(`${key}/robots.txt`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(10_000) });
      if (res.status === 200) {
        const lines = (await res.text()).split(/\r?\n/).map((l) => l.replace(/#.*$/, '').trim());
        let inStar = false;
        const parsed: RobotsRule[] = [];
        for (const line of lines) {
          const m = /^(user-agent|disallow|allow)\s*:\s*(.*)$/i.exec(line);
          if (!m) continue;
          if (/^user-agent$/i.test(m[1])) {
            if (parsed.length) break; // 下一个组开始
            inStar = m[2] === '*';
          } else if (inStar) {
            parsed.push({ allow: /^allow$/i.test(m[1]), prefix: m[2] });
          }
        }
        rules = parsed;
      }
    } catch {
      // robots 拉取失败视为不限制
    }
    hit = { rules, at: Date.now() };
    robotsCache.set(key, hit);
  }
  if (!hit.rules) return true;
  const path = u.pathname + u.search;
  let best: { allow: boolean; len: number } | null = null;
  for (const r of hit.rules) {
    if (path.startsWith(r.prefix) && (!best || r.prefix.length > best.len)) best = { allow: r.allow, len: r.prefix.length };
  }
  return best ? best.allow : true;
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
  // 渲染模式同样先过 robots：robots.txt 约束的是抓取行为，与是否用浏览器渲染无关
  const robots = deps.robots ?? isAllowedByRobots;
  if (!(await robots(url))) throw new Error('robots.txt 禁止抓取该路径');
  const fetcher = deps.fetcher ?? defaultFetcher;
  if (cfg.render && deps.fetcher) return fetcher(url);
  if (cfg.render) return renderWithPlaywright(url, cfg.timeout_ms ?? 30_000);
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
  return decodeEntities(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(ZERO_WIDTH, '').replace(/\s+/g, ' ').trim();
}

const EMPTY_CELL_RE = /^([-–—]+|暂不支持|不支持|不适用|无|n\/a|待定|暂无)$/i;
/** "目前仅供免费体验/限时免费" 这类无法作为报价的单元格：视为明确空值（不触发改版熔断） */
const FREE_EXPERIENCE_RE = /免费体验|仅供免费/;
/** 规范化单元格文本：去掉零宽字符与全部空白。 */
const normCell = (text: string) => text.replace(ZERO_WIDTH, '').replace(/\s+/g, '').trim();

/**
 * 明确的"没有值"：空、"--"、"暂不支持"、"无"、"n/a"、"待定"、"暂无"。
 * 只有这一类才允许把报价字段写成 NULL；有内容但解析不出来的单元格不算（见 parseCellMicro → unparsed）。
 */
export function isExplicitEmpty(text: string): boolean {
  const raw = normCell(text);
  return !raw || EMPTY_CELL_RE.test(raw) || FREE_EXPERIENCE_RE.test(raw);
}

interface CellNumber {
  num: number;
  /** 计价单位：'K' = 元/千 tokens，'M' = 元/百万 tokens（缺省） */
  unit: 'K' | 'M';
  multiplier: boolean;
  percent: boolean;
}
const CELL_NUMBER_RE = /[¥$￥]?(\d[\d,]*(?:\.\d+)?)(?:元)?(?:\/)?(百万tokens(?:\/1m)?|1m|百万tokens|千tokens|1k)?(x|×)?(%|％)?/i;
function matchCellNumber(raw: string): CellNumber | null {
  const m = CELL_NUMBER_RE.exec(raw);
  if (!m || m[1] == null) return null;
  const num = parseFloat(m[1].replace(/,/g, ''));
  if (!Number.isFinite(num)) return null;
  return { num, unit: m[2] && /千|1k/i.test(m[2]) ? 'K' : 'M', multiplier: m[3] != null, percent: m[4] != null };
}

/**
 * 单元格文本 → 微单位整数。元/百万 tokens → ×1e6；元/千 tokens → ×1e3；"免费" → 0；
 * "3 折" → 0.3×1e6（multiplier）；"99.9%" → ×1e6（percent）。
 * 明确的空值（"--"、"暂不支持"、空）→ null；有内容但无法识别 → null（调用方用 isExplicitEmpty 区分两者）。
 */
export function parseCellMicro(text: string, kind?: CellKind): number | null {
  const raw = normCell(text);
  if (isExplicitEmpty(text)) return null;
  if (/免费$/u.test(raw)) return 0;
  const zh = /^(\d+(?:\.\d+)?)折$/u.exec(raw);
  if (zh) return Math.round(parseFloat(zh[1]) * 100_000);
  const m = matchCellNumber(raw);
  if (!m) return null;
  if (kind === 'multiplier' || m.multiplier) return Math.round(m.num * 1_000_000);
  if (kind === 'percent' || m.percent) return Math.round(m.num * 1_000_000);
  // 元/千 tokens → 元/百万 tokens 需 ×1000，再 ×1e6 得微单位：1 千 = 1e3 个 token，1 百万 / 1 千 = 1e3
  return Math.round(m.num * (m.unit === 'K' ? 1_000_000_000 : 1_000_000));
}

/**
 * json 适配器用：把字符串还原成"元/百万 tokens"的裸数值（"8.5" → 8.5，"8.5元" → 8.5，"8元/千tokens" → 8000），
 * 单位换算交给 unit_scale。之前直接复用 parseCellMicro 会把字符串值再放大 1e6。
 */
export function parsePlainNumber(text: string): number | null {
  const raw = normCell(text);
  if (isExplicitEmpty(text)) return null;
  if (/免费$/u.test(raw)) return 0;
  const m = matchCellNumber(raw);
  return m ? m.num * (m.unit === 'K' ? 1_000 : 1) : null;
}

interface ParsedTable {
  /** 展开 colspan/rowspan 后的单元格网格（各行等长） */
  grid: string[][];
  /** 每行是否含 <th> */
  hasTh: boolean[];
}
/** 把一段 <table> HTML 解析成展开 colspan/rowspan 后的单元格网格。 */
export function buildGrid(tableHtml: string, resetAtFullRow = false): ParsedTable {
  const grid: string[][] = [];
  const hasTh: boolean[] = [];
  /** rowspan 结转：carry[目标行号][列号] = 文本 */
  const carry: Array<Record<number, string>> = [];
  const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let r: RegExpExecArray | null;
  let ri = 0;
  while ((r = rowRe.exec(tableHtml))) {
    const cells = [...r[1].matchAll(/<t(h|d)\b([^>]*)>([\s\S]*?)<\/t\1>/gi)];
    // 千帆的部分 rowspan 比实际续行长一行；完整行显式提供所有列，结束旧分组。
    if (resetAtFullRow && grid.length && cells.length === grid[0].length) carry.length = ri;
    const held = carry[ri] ?? {};
    const row: string[] = [];
    let ci = 0;
    for (const c of cells) {
      while (held[ci] != null) { row[ci] = held[ci]; ci++; }
      const text = stripTags(c[3]);
      // 兼容 \ 转义的属性引号（如 rowspan=\"2\"，阿里云/Next.js 序列化 HTML）
      const cs = Number(/colspan=\\?"?(\d+)/i.exec(c[2])?.[1] ?? 1);
      const rs = Number(/rowspan=\\?"?(\d+)/i.exec(c[2])?.[1] ?? 1);
      for (let k = 0; k < cs; k++) {
        row[ci + k] = text;
        for (let k2 = 1; k2 < rs; k2++) (carry[ri + k2] ??= {})[ci + k] = text;
      }
      ci += cs;
    }
    while (held[ci] != null) { row[ci] = held[ci]; ci++; }
    if (row.length) { hasTh[grid.length] = /<th\b/i.test(r[1]); grid.push(row); }
    ri++;
  }
  return { grid, hasTh };
}
function extractTables(html: string): ParsedTable[] {
  const out: ParsedTable[] = [];
  const tableRe = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
  let t: RegExpExecArray | null;
  while ((t = tableRe.exec(html))) out.push(buildGrid(t[1]));
  return out;
}

/** 取表头并返回数据区起始行号。header_rows≥1 时合并前 N 行；否则取首个含 <th> 的行。 */
function splitHeaderData(cfg: WorkerSourceConfig, t: ParsedTable): { header: string[]; dataStart: number } | null {
  if (cfg.header_rows != null) {
    const n = Math.max(1, cfg.header_rows);
    if (t.grid.length < n) return null;
    const merged: string[] = [];
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < t.grid[i].length; j++) {
        const cell = t.grid[i][j];
        if (cell == null || cell === '') continue;
        merged[j] = merged[j] ? `${merged[j]} ${cell}` : cell;
      }
    }
    return { header: merged, dataStart: n };
  }
  const hi = t.hasTh.findIndex(Boolean);
  return hi >= 0 ? { header: t.grid[hi], dataStart: hi + 1 } : null;
}

function headerIndex(headers: string[], aliases: string[] | undefined): number {
  const list = aliases ?? [];
  const norm = (s: string) => s.replace(ZERO_WIDTH, '').replace(/\s+/g, '').toLowerCase();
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

/** Markdown 单元格清洗：去零宽字符、<br> → 空格、`\-`→`-`、`\|`→`|`。 */
function cleanMarkdownCell(s: string): string {
  return s.replace(ZERO_WIDTH, '').replace(/<br\s*\/?>/gi, ' ').replace(/\\\|/g, '|').replace(/\\-/g, '-').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}
/** 解析 Markdown 管道表，返回每张表的小节标题、表头行、数据行（跳过 `|---|` 分隔行）。 */
function parseMarkdownTables(md: string): { section: string; header: string[]; rows: string[][] }[] {
  const out: { section: string; header: string[]; rows: string[][] }[] = [];
  const lines = md.split(/\r?\n/);
  let section = '';
  let i = 0;
  const toCells = (ln: string) => ln.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cleanMarkdownCell);
  while (i < lines.length) {
    const line = lines[i];
    const h = /^#{1,6}\s+(.*)$/.exec(line.trim());
    if (h) { section = h[1].trim(); i++; continue; }
    if (!line.trim().startsWith('|')) { i++; continue; }
    const block: string[] = [];
    while (i < lines.length && lines[i].trim().startsWith('|')) { block.push(lines[i]); i++; }
    if (block.length < 2) continue;
    const header = toCells(block[0]);
    const rows: string[][] = [];
    for (let k = 1; k < block.length; k++) {
      const cells = toCells(block[k]);
      if (cells.every((c) => /^:?-{3,}:?$/.test(c))) continue;
      rows.push(cells);
    }
    if (header.length && rows.length) out.push({ section, header, rows });
  }
  return out;
}

/** 千帆在线推理刊例价：模型版本按行分组，指标各占一行。 */
function extractQianfanFacts(text: string): Fact[] {
  const sections = new Set(['按量后付费', '按量后付费-1', '按量后付费-2']);
  const facts = new Map<string, Fact>();
  for (const [, id, body] of text.matchAll(/<h4\b[^>]*\bid="(按量后付费(?:-\d+)?)"[^>]*>[\s\S]*?<\/h4>([\s\S]*?)(?=<h[1-4]\b|$)/gi)) {
    if (!sections.delete(id)) throw new Error(`千帆报价章节重复或未知：${id}`);
    const tables = [...body.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)];
    if (tables.length !== 1) throw new Error(`千帆报价表结构变更：${id}`);
    const [header, ...rows] = buildGrid(tables[0][1], true).grid;
    const required = ['模型名称', '版本名称', '服务内容', '子项', '在线推理', '单位'];
    if (!header || required.some((name) => header.filter((cell) => cell === name).length !== 1)) throw new Error(`千帆报价表头变更：${id}`);
    const cols = required.map((name) => header.indexOf(name));
    // 页面偶有残缺行（单元格数量与表头不一致，或含空单元格）。这类行拿不到完整报价，
    // 只记录并跳过；若因此导致事实数骤降，仍由 min_facts / shrink_tolerance 熔断兜底。
    let skippedRows = 0;
    for (const row of rows) {
      if (row.length !== header.length || row.some((cell) => cell == null)) {
        skippedRows++;
        continue;
      }
      const [name, version, service, item, price, unit] = cols.map((i) => row[i]);
      if (normCell(unit).toLowerCase() !== '元/千tokens' || !service.startsWith('推理服务')) continue;
      const modelText = version.replace(/（即将下线）$|[）)]$/u, '').trim().toLowerCase();
      if (!/^[\w.-]+(?: [\w.-]+)?$/.test(modelText)) throw new Error(`千帆模型版本无法识别：${version}`);
      const label = normCell(item).normalize('NFKC');
      if (label.includes('空闲时段')) continue;
      const field = ({ 输入: 'input_price_micro', 输出: 'output_price_micro', 命中缓存: 'cache_hit_input_micro' } as const)[label.split('(')[0] as '输入' | '输出' | '命中缓存'];
      if (!field) continue;
      // 生效期仅在人可读备注中给出，不能当永久缓存价。
      if (field === 'cache_hit_input_micro' && /限时|生效日期/.test(name)) continue;
      let billingMode: Fact['billingMode'] = 'on_demand';
      let tierMin: number | undefined;
      let tierMax: number | undefined;
      if (label.includes('高峰时段')) {
        if (!/高峰时段:8:00-22:00\)$/.test(label)) throw new Error(`千帆高峰区间变更：${item}`);
        billingMode = 'peak_offpeak';
      } else if (modelText === 'ernie-5.1') {
        const range = /\((?:(\d+)k<)?输入<=(\d+)k\)$/i.exec(label);
        if (!range) throw new Error(`千帆阶梯区间无法识别：${item}`);
        billingMode = 'tiered';
        tierMin = Number(range[1] ?? 0) * 1000;
        tierMax = Number(range[2]) * 1000;
      } else if (label.includes('(') || /输入Token数/i.test(normCell(service))) continue;
      const raw = normCell(price).normalize('NFKC');
      const decimal = /^(?:活动价:\d+(?:\.\d+)?原价:)?(\d+(?:\.\d+)?)$/.exec(raw)?.[1];
      const valueMicro = decimal == null ? null : Math.round(Number(decimal) * 1_000_000_000);
      if (valueMicro == null || !Number.isSafeInteger(valueMicro)) throw new Error(`千帆在线刊例价无法识别：${version} ${item} ${price}`);
      const key = JSON.stringify([modelText, field, billingMode, tierMin, tierMax]);
      const previous = facts.get(key);
      if (previous && previous.valueMicro !== valueMicro) throw new Error(`千帆同版本报价不一致：${version} ${item}`);
      facts.set(key, { modelText, field, billingMode, tierMin, tierMax, valueMicro });
    }
    if (skippedRows) console.warn(`千帆报价章节 ${id}：跳过 ${skippedRows} 行残缺数据`);
  }
  if (sections.size) throw new Error(`千帆报价缺少章节：${[...sections].join('、')}`);
  return [...facts.values()];
}

function sliceHeadingSection(html: string, level: number, title: string): string {
  const headings = [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)];
  const matches = headings.filter((h) => Number(h[1]) === level && stripTags(h[2]) === title);
  if (matches.length !== 1) throw new Error(`腾讯报价章节缺失或重复：H${level} ${title}`);
  const match = matches[0];
  const start = (match.index ?? 0) + match[0].length;
  const next = headings.find((h) => (h.index ?? 0) >= start && Number(h[1]) <= level);
  return html.slice(start, next?.index);
}

const TENCENT_PRICING_HEADERS = [
  '模型名称',
  'model（调用参数）',
  '条件（token）',
  '峰谷计费',
  '推理输入（元/百万tokens）',
  '推理输出（元/百万tokens）',
  '缓存命中（元/百万tokens）',
  '缓存写入-5min（元/百万tokens）',
  '缓存写入-1h（元/百万tokens）',
];

/** 腾讯云 TokenHub 模型价格（广州地域语言模型按量主表）：含多调用 ID、峰谷时段与长度阶梯。 */
function extractTencentFacts(text: string): Fact[] {
  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(text);
  if (!h1 || stripTags(h1[1]) !== '模型价格') throw new Error('腾讯报价页面标题不符');
  const onlineSection = sliceHeadingSection(text, 2, '在线推理场景');
  const langSection = sliceHeadingSection(onlineSection, 3, '语言模型');
  const onDemandSection = sliceHeadingSection(langSection, 4, '按 Token 计费（后付费）');
  const tables = [...onDemandSection.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)];
  if (!tables.length) throw new Error('腾讯报价缺少广州主表');
  const { grid } = buildGrid(tables[0][1]);
  if (grid.length < 2) throw new Error('腾讯报价主表数据为空');
  const [header, ...rows] = grid;
  const normHeader = header.map((cell) => normCell(cell).toLowerCase());
  if (JSON.stringify(normHeader) !== JSON.stringify(TENCENT_PRICING_HEADERS)) {
    throw new Error(`腾讯报价表头变更：${header.join(' | ')}`);
  }

  const facts = new Map<string, Fact>();
  const priceCols: ReadonlyArray<readonly [number, MicroField]> = [
    [4, 'input_price_micro'],
    [5, 'output_price_micro'],
    [6, 'cache_hit_input_micro'],
  ];
  let carriedModel = '';
  for (const row of rows) {
    if (row.length !== header.length || row.some((cell) => cell == null)) {
      throw new Error('腾讯报价行列数异常');
    }
    const modelCell = row[1].trim() || carriedModel;
    if (!modelCell) continue;
    carriedModel = modelCell;

    const peakCell = normCell(row[3]);
    let billingMode: Fact['billingMode'];
    if (peakCell === '空闲时段') continue;
    else if (peakCell === '高峰时段') billingMode = 'peak_offpeak';
    else if (isExplicitEmpty(peakCell)) billingMode = 'on_demand';
    else throw new Error(`腾讯峰谷计费列无法识别：${row[3]}`);

    let tierMin: number | null = null;
    let tierMax: number | null = null;
    if (!isExplicitEmpty(row[2])) {
      const range = parseTierRange(row[2]);
      if (!range) throw new Error(`腾讯阶梯条件无法识别：${row[2]}`);
      tierMin = range.min;
      tierMax = range.max;
      if (billingMode === 'on_demand') billingMode = 'tiered';
    }

    const modelIds = modelCell.split(/\s+/).filter(Boolean);
    for (const [colIdx, field] of priceCols) {
      const cell = row[colIdx];
      const valueMicro = parseCellMicro(cell);
      if (valueMicro == null && !isExplicitEmpty(cell)) {
        throw new Error(`腾讯模型价格无法识别：${modelCell} ${cell}`);
      }
      for (const id of modelIds) {
        const modelText = id.toLowerCase();
        const key = JSON.stringify([modelText, field, billingMode, tierMin, tierMax]);
        const previous = facts.get(key);
        if (previous && previous.valueMicro !== valueMicro) {
          throw new Error(`腾讯同模型报价不一致：${id} ${field}`);
        }
        facts.set(key, { modelText, field, billingMode, tierMin, tierMax, valueMicro });
      }
    }
  }
  return [...facts.values()];
}

/** 从页面/接口文本中提取事实（不访问数据库）。 */
export function extractFacts(cfg: WorkerSourceConfig, text: string): Fact[] {
  const facts: Fact[] = [];
  if (cfg.adapter === 'qianfan_pricing') return extractQianfanFacts(text);
  if (cfg.adapter === 'tencent_pricing') return extractTencentFacts(text);
  if (cfg.adapter === 'embedded_json') {
    // Next.js RSC flight：价格嵌在多个 self.__next_f.push([1,"…"]) 字符串里，先拼接并反转义，再按括号匹配取出目标数组
    const re = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g;
    let m: RegExpExecArray | null;
    let buf = '';
    while ((m = re.exec(text))) buf += JSON.parse(`"${m[1]}"`);
    if (!buf) throw new Error('页面中没有 self.__next_f.push 数据');
    const path = cfg.list_path ?? '';
    const key = path.split('.').pop() ?? '';
    const at = buf.indexOf(`"${key}":[`);
    if (at < 0) throw new Error(`flight 数据中找不到 "${key}":[`);
    const arrStart = buf.indexOf('[', at);
    let depth = 0, inStr = false, esc = false, end = -1;
    for (let i = arrStart; i < buf.length; i++) {
      const ch = buf[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === '[') depth++;
      else if (ch === ']') { depth--; if (depth === 0) { end = i; break; } }
    }
    if (end < 0) throw new Error(`"${key}" 数组未闭合`);
    const list = JSON.parse(buf.slice(arrStart, end + 1)) as unknown[];
    const fields = cfg.fields ?? {};
    const specFields = cfg.spec_fields ?? {};
    const scale = cfg.unit_scale ?? 1;
    for (const item of list) {
      if (item == null || typeof item !== 'object') continue;
      if (cfg.where && getByPath(item, cfg.where.field) !== cfg.where.equals) continue;
      const modelText = fields.model ? getByPath(item, fields.model) : undefined;
      if (modelText == null) continue;
      const pricing = getByPath(item, cfg.pricing_path ?? 'pricing');
      if (!Array.isArray(pricing)) continue;
      for (const p of pricing) {
        if (p == null || typeof p !== 'object') continue;
        const field = specFields[String(getByPath(p, 'specification'))];
        if (!field) continue;
        const v = getByPath(p, 'price');
        const n = typeof v === 'number' ? v : typeof v === 'string' ? parsePlainNumber(v) : null;
        facts.push({
          modelText: String(modelText),
          field,
          valueMicro: n == null ? null : Math.round(n * scale * 1_000_000),
          unparsed: n == null,
          raw: typeof v === 'string' ? v : undefined,
        });
      }
    }
    return facts;
  }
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
        if (v === undefined || v === null) {
          facts.push({ modelText: String(modelText), field, valueMicro: null });
          continue;
        }
        const n = typeof v === 'number' ? (Number.isFinite(v) ? v : null) : typeof v === 'string' ? parsePlainNumber(v) : null;
        facts.push({
          modelText: String(modelText),
          field,
          valueMicro: n == null ? null : Math.round(n * scale * 1_000_000),
          unparsed: n == null && (typeof v !== 'string' || !isExplicitEmpty(v)),
          raw: typeof v === 'string' ? v : undefined,
        });
      }
    }
    return facts;
  }
  if (cfg.adapter === 'markdown_table') {
    const cols = cfg.columns ?? {};
    const stripModel = cfg.model_strip ? new RegExp(cfg.model_strip, 'g') : null;
    const cleanModel = (s: string) => (stripModel ? s.replace(stripModel, '').trim() : s.trim());
    for (const { section, header, rows } of parseMarkdownTables(text)) {
      if (cfg.section && !section.includes(cfg.section)) continue;
      const mi = headerIndex(header, cols.model ?? DEFAULT_MODEL_HEADERS);
      if (mi < 0) continue;
      const idx: Partial<Record<MicroField, number>> = {};
      for (const f of MICRO_FIELD_LIST) {
        const i = headerIndex(header, cols[f]);
        if (i >= 0 && i !== mi) idx[f] = i;
      }
      if (!Object.keys(idx).length) continue;
      for (const row of rows) {
        const modelText = cleanModel(row[mi] ?? '');
        if (!modelText) continue;
        for (const [f, i] of Object.entries(idx) as Array<[MicroField, number]>) {
          const cell = row[i];
          if (cell == null || cell === '') continue;
          const valueMicro = parseCellMicro(cell, f.endsWith('multiplier_micro') ? 'multiplier' : undefined);
          facts.push({ modelText, field: f, valueMicro, unparsed: valueMicro == null && !isExplicitEmpty(cell), raw: cell });
        }
      }
    }
    return facts;
  }
  const cols = cfg.columns ?? {};
  const stripModel = cfg.model_strip ? new RegExp(cfg.model_strip, 'g') : null;
  const cleanModel = (s: string) => (stripModel ? s.replace(stripModel, '').trim() : s.trim());
  const allTables = extractTables(text);
  let tables = allTables;
  if (cfg.table_indices && cfg.table_indices.length) tables = cfg.table_indices.map((i) => allTables[i]).filter(Boolean) as typeof allTables;
  else if (cfg.table_index != null) tables = allTables.slice(cfg.table_index, cfg.table_index + 1);

  if (cfg.layout === 'columns') {
    const rowFields = cfg.row_fields ?? {};
    const normLbl = (s: string) => s.replace(/\s+/g, '').toLowerCase();
    for (const t of tables) {
      const hd = splitHeaderData(cfg, t);
      if (!hd || hd.header.length < 2) continue;
      const labelNorm = normLbl(hd.header[0] ?? '');
      // 模型列：跳过与首个标签列相同的「模型」合并列（如 deepseek 转置表 header=模型/模型/模型/deepseek-flash/deepseek-v4-pro）
      const modelCols: Array<{ index: number; text: string }> = [];
      for (let i = 1; i < hd.header.length; i++) {
        const h = hd.header[i];
        if (!h) continue;
        if (labelNorm && normLbl(h) === labelNorm) continue;
        modelCols.push({ index: i, text: cleanModel(h) });
      }
      if (!modelCols.length) continue;
      const firstModelIdx = modelCols[0].index;
      for (let ri = hd.dataStart; ri < t.grid.length; ri++) {
        const row = t.grid[ri];
        const label = row.slice(0, firstModelIdx).filter((x) => x != null && x !== '').join(' ');
        // 行标签去空白后再匹配（<br>/合并列会产生空格，如 "百万tokens输入 （缓存未命中） 空闲时段"）
        const labelKey = normLbl(label);
        if (cfg.row_filter && !labelKey.includes(normLbl(cfg.row_filter))) continue;
        let field: MicroField | null = null;
        for (const f of MICRO_FIELD_LIST) {
          const aliases = rowFields[f];
          if (aliases && aliases.some((a) => labelKey.includes(normLbl(a)))) { field = f; break; }
        }
        if (!field) continue;
        for (const mc of modelCols) {
          const cell = row[mc.index];
          if (!mc.text || cell == null || cell === '') continue;
          const valueMicro = parseCellMicro(cell, field.endsWith('multiplier_micro') ? 'multiplier' : undefined);
          facts.push({ modelText: mc.text, field, valueMicro, unparsed: valueMicro == null && !isExplicitEmpty(cell), raw: cell });
        }
      }
    }
    return facts;
  }

  for (const t of tables) {
    const hd = splitHeaderData(cfg, t);
    if (!hd) continue;
    const ti = cfg.tier_column && cfg.tier_column.length ? headerIndex(hd.header, cfg.tier_column) : -1;
    // 阶梯列不是价格列：从候选表头里抹掉，避免 "输入" 这类宽别名误命中 "单次请求的输入 Token"
    const priceHeader = hd.header.slice();
    if (ti >= 0) priceHeader[ti] = '\u0000tier';
    const mi = headerIndex(priceHeader, cols.model ?? DEFAULT_MODEL_HEADERS);
    if (mi < 0) continue;
    const idx: Partial<Record<MicroField, number>> = {};
    for (const f of MICRO_FIELD_LIST) {
      const i = headerIndex(priceHeader, cols[f]);
      if (i >= 0 && i !== mi && i !== ti) idx[f] = i;
    }
    if (!Object.keys(idx).length) continue;
    const skip = cfg.skip_rows_where ? headerIndex(hd.header, [cfg.skip_rows_where.column]) : -1;
    let carried = '';
    for (let ri = hd.dataStart; ri < t.grid.length; ri++) {
      const row = t.grid[ri];
      const modelText = cleanModel(row[mi] ?? '') || (cfg.model_carry ? carried : '');
      if (!modelText) continue;
      carried = modelText;
      if (skip >= 0 && (row[skip] ?? '').includes(cfg.skip_rows_where!.contains)) continue;
      const tier = ti >= 0 ? parseTierRange(row[ti] ?? '') : null;
      for (const [f, i] of Object.entries(idx) as Array<[MicroField, number]>) {
        const cell = row[i];
        // 行比表头短（合并单元格等）：该列没有数据，不产生事实，避免把现有价格写成 NULL
        if (cell == null || cell === '') continue;
        const valueMicro = parseCellMicro(cell, f.endsWith('multiplier_micro') ? 'multiplier' : undefined);
        facts.push({
          modelText,
          field: f,
          valueMicro,
          unparsed: valueMicro == null && !isExplicitEmpty(cell),
          raw: cell,
          tierMin: tier?.min ?? null,
          tierMax: tier?.max ?? null,
        });
      }
    }
  }
  return facts;
}
const MICRO_FIELD_LIST: MicroField[] = ['input_price_micro', 'output_price_micro', 'cache_hit_input_micro', 'cache_write_micro', 'batch_input_micro', 'batch_output_micro', 'peak_multiplier_micro', 'offpeak_multiplier_micro', 'offpeak_input_micro', 'offpeak_output_micro', 'offpeak_cache_hit_micro'];

/* ---------- 入库 ---------- */

interface ResolvedFact extends Fact {
  ruleId: number;
  offerId: number;
  offerSeedKey: string;
}

/** "0<Token≤256K" / "256K<Token≤1M" / "输入长度 (0, 512k]" / "0-32K" → {min,max}（min 含、max 不含）；无法识别返回 null */
export function parseTierRange(cell: string): { min: number; max: number | null } | null {
  const s = cell.replace(/\s+/g, '').toLowerCase();
  const tok = (v: string): number | null => {
    const m = /^(\d+(?:\.\d+)?)(k|m)?$/.exec(v);
    if (!m) return null;
    const n = Number(m[1]);
    return m[2] ? Math.round(n * (m[2] === 'k' ? 1e3 : 1e6)) : n;
  };
  let m = /^(\d+(?:\.\d+)?(?:k|m)?)<(?:token(?:s)?)?[≤<](?:<)?(\d+(?:\.\d+)?(?:k|m)?)$/.exec(s);
  if (m) { const min = tok(m[1]), max = tok(m[2]); return min != null && max != null ? { min, max } : null; }
  // "输入长度 (0, 512k]"、"输入长度（0, 32K]"，允许任意前缀标签与半角/全角括号、方括号
  m = /^[^（(\[]*[（(\[](\d+(?:\.\d+)?(?:k|m)?)[,，](\d+(?:\.\d+)?(?:k|m)?)(?:k|m)?[）)\]]$/.exec(s);
  if (m) { const min = tok(m[1]), max = tok(m[2]); return min != null && max != null ? { min, max } : null; }
  m = /^(\d+(?:\.\d+)?(?:k|m)?)-(\d+(?:\.\d+)?(?:k|m)?)$/.exec(s);
  if (m) { const min = tok(m[1]), max = tok(m[2]); return min != null && max != null ? { min, max } : null; }
  m = /^>(\d+(?:\.\d+)?(?:k|m)?)$/.exec(s);
  if (m) { const min = tok(m[1]); return min != null ? { min, max: null } : null; }
  m = /^(?:[^0-9<≤>-]*)(\d+(?:\.\d+)?(?:k|m)?)\+$/.exec(s);
  if (m) { const min = tok(m[1]); return min != null ? { min, max: null } : null; }
  return null;
}

function resolveFacts(db: DB, cfg: WorkerSourceConfig, facts: Fact[]): { resolved: ResolvedFact[]; unresolved: number } {
  const org = db.prepare<[string], { id: number }>(`SELECT id FROM organizations WHERE seed_key = ?`).get(cfg.provider_org);
  if (!org) throw new Error(`provider_org ${cfg.provider_org} 不存在`);
  const mode = cfg.billing_mode ?? 'on_demand';
  const rows = db.prepare<[number], { rule_id: number; offer_id: number; offer_seed_key: string; model_id: string; billing_mode: string; tier_min: number | null; tier_max: number | null; source_key: string }>(
    `SELECT pr.id AS rule_id, o.id AS offer_id, o.seed_key AS offer_seed_key, o.provider_model_id AS model_id, pr.billing_mode AS billing_mode, pr.tier_min_tokens AS tier_min, pr.tier_max_tokens AS tier_max, s.seed_key AS source_key
       FROM offers o JOIN pricing_rules pr ON pr.offer_id = o.id
       LEFT JOIN source_references s ON s.id = pr.source_id
      WHERE o.provider_org_id = ? AND o.status = 'active'`).all(org.id);
  const byModel = new Map<string, typeof rows>();
  for (const r of rows) {
    const k = r.model_id.toLowerCase();
    if (!byModel.has(k)) byModel.set(k, []);
    byModel.get(k)!.push(r);
  }
  const resolved: ResolvedFact[] = [];
  const seen = new Set<string>();
  for (const f of facts) {
    const tMin = f.tierMin ?? null;
    const key = `${f.modelText}\u0000${f.field}\u0000${f.billingMode ?? ''}\u0000${tMin ?? ''}`;
    if (seen.has(key)) continue;
    const cand = byModel.get(f.modelText.trim().toLowerCase()) ?? [];
    const row = cand.find((r) => {
      if ((cfg.adapter === 'qianfan_pricing' || cfg.adapter === 'tencent_pricing') && r.source_key !== cfg.source) return false;
      if (tMin == null) return r.billing_mode === (f.billingMode ?? mode);
      return r.billing_mode === 'tiered' && r.tier_min === tMin && (!f.billingMode || r.tier_max === f.tierMax);
    });
    if (!row) continue;
    seen.add(key);
    resolved.push({ ...f, ruleId: row.rule_id, offerId: row.offer_id, offerSeedKey: row.offer_seed_key });
  }
  return { resolved, unresolved: facts.length - resolved.length };
}

type RuleValueRow = { offer_id: number; seed_key: string; v: number | null; locked: number };

export async function processSource(db: DB, cfg: WorkerSourceConfig, deps: WorkerDeps = {}): Promise<SourceResult> {
  const now = deps.now ?? nowUtc;
  const result: SourceResult = { source: cfg.source, status: 'stale', factCount: 0, matched: 0, updated: 0, changes: [], locked: 0 };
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
    const unparsed = facts.filter((f) => f.unparsed);
    if (unparsed.length) {
      throw new Error(`${unparsed.length} 个单元格有内容但无法解析为价格（如"${unparsed[0].raw ?? ''}"），疑似页面改版或列映射需要更新，本次不写入`);
    }
    if (facts.length < src.min_facts) throw new Error(`事实数 ${facts.length} 低于 minFacts ${src.min_facts}，疑似页面改版`);
    if (src.last_fact_count != null && facts.length < Math.floor(src.last_fact_count * src.shrink_tolerance)) {
      throw new Error(`事实数骤降：${facts.length} < ${Math.floor(src.last_fact_count * src.shrink_tolerance)}（上次 ${src.last_fact_count} × ${src.shrink_tolerance}）`);
    }
    const { resolved, unresolved } = resolveFacts(db, cfg, facts);
    result.matched = resolved.length;
    // 提取到了事实却一条都对不上本站报价（报价下架、模型 ID 改名）：页面可能已经改版，不能当作"成功抓取"刷新核实时间
    if (!resolved.length) throw new Error(`提取到 ${facts.length} 条事实，但没有一条匹配本站报价（报价已下架或模型 ID 变更），本次不写入`);
    if ((cfg.adapter === 'qianfan_pricing' || cfg.adapter === 'tencent_pricing') && resolved.length < src.min_facts) throw new Error(`${cfg.source} 匹配报价数 ${resolved.length} 低于 minFacts ${src.min_facts}，本次不写入`);
    if (unresolved) console.warn(`[${cfg.source}] ${unresolved} 条事实未匹配到 offer`);

    const ts = now();
    // 按字段缓存 prepared 语句（字段名来自 MICRO_FIELDS 白名单，已由 resolveFacts 过滤）
    const ruleStmts = new Map<MicroField, Statement<[number], RuleValueRow>>();
    // 第 3 个参数是新值，只用于判断「值是否真的变了」以决定要不要把 verified_by 置为 auto
    const updateStmts = new Map<MicroField, Statement<[number | null, string, number | null, number, number], void>>();
    const getRule = (f: MicroField): ((id: number) => RuleValueRow | undefined) => {
      let s = ruleStmts.get(f);
      if (!s) {
        s = db.prepare<[number], RuleValueRow>(`SELECT offer_id, seed_key, locked, ${f} AS v FROM pricing_rules WHERE id = ?`);
        ruleStmts.set(f, s);
      }
      return s.get.bind(s);
    };
    const getUpdate = (f: MicroField): ((...p: [number | null, string, number | null, number, number]) => void) => {
      let s = updateStmts.get(f);
      if (!s) {
        // 值确实变更时才把 verified_by 改成 auto；值未变（只刷新 verified_at）时保留原核实方式，
        // 避免人工核实过的价格被一次「无变化的抓取」静默降级成自动核实。
        s = db.prepare<[number | null, string, number | null, number, number], void>(`UPDATE pricing_rules SET ${f} = ?, verified_at = ?, verified_by = CASE WHEN ${f} IS ? THEN verified_by ELSE 'auto' END, source_id = ? WHERE id = ?`);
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
        if (rule?.locked) {
          // 人工锁定：不更新价格、不记事件、不写快照（解锁后仍以锁定前的快照为基准比较）
          result.locked++;
          continue;
        }
        result.updated++;
        const snap = snapshot.get(f.ruleId, f.field);
        const old = snap ? (snap.value == null ? null : Number(snap.value)) : rule ? rule.v : null;
        if (old !== f.valueMicro) {
          if (old !== null) {
            insertEvent.run(f.offerId, f.ruleId, f.field, String(old), f.valueMicro == null ? null : String(f.valueMicro), ts, src.id, ts);
            result.changes.push({ offer_seed_key: f.offerSeedKey, field: f.field, old, new: f.valueMicro });
          }
          getUpdate(f.field)(f.valueMicro, ts, f.valueMicro, src.id, f.ruleId);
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

/** 来源是否启用：只有显式 enabled: true 才会运行（缺省视为关闭，与 README 约定一致）。 */
export function isSourceEnabled(cfg: WorkerSourceConfig): boolean {
  return cfg.enabled === true;
}

/** 并发运行所有启用的来源；单个来源失败只影响自身。 */
export async function runWorker(db: DB, configs: WorkerSourceConfig[], deps: WorkerDeps = {}): Promise<SourceResult[]> {
  const enabled = configs.filter(isSourceEnabled);
  return Promise.all(enabled.map((cfg) => processSource(db, cfg, deps)));
}

export type { WorkerStateEntry };
