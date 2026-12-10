/**
 * 下线供应商（正式脚本，替代一次性手改）：
 *   - 只删除该机构的报价、计价规则、服务属性、Token Plan 与 TPM 预留套餐；
 *   - 模型与变更历史（data/history/change_events.json）全部保留
 *     （引用已删报价的事件在导入时按既定策略丢弃，文件本身不动）；
 *   - 名下仍有模型的机构：保留机构记录并标记为只做研发（type=model_vendor + 备注）；
 *     名下无模型的机构：删除机构记录；
 *   - 仅被该机构数据引用、且未被任何存活行或历史事件引用的来源一并移除；
 *     worker 采集来源不删除，只改为 enabled: false，可随时重新启用。
 *
 * 用法：
 *   npm run retire -- org:xxx          # 预览（默认，不写盘）
 *   npm run retire -- org:xxx --apply  # 写入 data/seed.json 与 data/worker/sources.json
 * 写盘后请运行 npm run pipeline && npm run build 重建站点并验证，再提交。
 */
import { HISTORY_PATH, SEED_PATH, WORKER_CONFIG_PATH, readJson, writeJsonStable } from '../src/db/export';
import type { SeedFile, SeedOrg } from '../src/db/seed';

interface WorkerSource {
  source: string;
  provider_org: string;
  enabled: boolean;
}

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const orgKey = args.find((a) => !a.startsWith('--'));

if (!orgKey) {
  console.error('用法：npm run retire -- <org-key> [--apply]（默认仅预览）');
  process.exit(1);
}

const seed = readJson<SeedFile>(SEED_PATH);
const worker = readJson<WorkerSource[]>(WORKER_CONFIG_PATH, []);
const events = readJson<Array<{ source?: string | null }>>(HISTORY_PATH, []);
const org = seed.organizations.find((o) => o._key === orgKey);
if (!org) {
  console.error(`未找到机构 ${orgKey}；现有机构：${seed.organizations.map((o) => o._key).join('、')}`);
  process.exit(1);
}

// 1) 该机构将被移除的行
const offers = seed.offers.filter((o) => o.provider_org === orgKey);
const offerKeys = new Set(offers.map((o) => o._key));
const rules = seed.pricing_rules.filter((r) => offerKeys.has(r.offer));
const attrs = seed.service_attributes.filter((a) => offerKeys.has(a.offer));
const tokenPlans = seed.token_plans?.filter((p) => p.provider_org === orgKey) ?? [];
const reserved = seed.reserved_tpm_plans?.filter((p) => p.provider_org === orgKey) ?? [];
const models = seed.models.filter((m) => m.owner_org === orgKey);

// 2) 该机构涉及的来源：来自其规则 / 套餐 / worker 采集配置
const orgSourceKeys = new Set<string>(
  [
    ...rules.map((r) => r.source),
    ...tokenPlans.map((p) => p.source),
    ...reserved.map((p) => p.source),
    ...worker.filter((w) => w.provider_org === orgKey).map((w) => w.source),
  ].filter((s): s is string => typeof s === 'string' && s.length > 0),
);

// 存活行或历史事件仍引用的来源必须保留
const keepSourceKeys = new Set<string>();
for (const r of seed.pricing_rules) if (!offerKeys.has(r.offer) && typeof r.source === 'string') keepSourceKeys.add(r.source);
for (const p of seed.token_plans ?? []) if (p.provider_org !== orgKey && typeof p.source === 'string') keepSourceKeys.add(p.source);
for (const p of seed.reserved_tpm_plans ?? []) if (p.provider_org !== orgKey && typeof p.source === 'string') keepSourceKeys.add(p.source);
for (const e of events) if (typeof e.source === 'string') keepSourceKeys.add(e.source);

const removedSources = seed.sources.filter((s) => orgSourceKeys.has(s._key) && !keepSourceKeys.has(s._key));
const workerDisabled = worker.filter((w) => w.provider_org === orgKey);

// 3) 机构行处置
const keepOrg = models.length > 0;
const orgNote = `${seed.snapshot_date} 下线销售：报价与套餐已移除，仅保留模型研发记录`;

const list = (items: string[], max = 8): string => {
  const head = items.slice(0, max).join('、');
  return items.length > max ? `${head} 等 ${items.length} 项` : head;
};

console.log(`下线 ${orgKey}（${org.name}，type=${org.type}）${apply ? '【正式执行】' : '【预览，加 --apply 写盘】'}`);
console.log(`  删除报价 ${offers.length} 条：${list(offers.map((o) => o._key))}`);
console.log(`  删除计价规则 ${rules.length} 条：${list(rules.map((r) => r._key))}`);
console.log(`  删除服务属性 ${attrs.length} 组`);
console.log(`  删除 Token Plan ${tokenPlans.length} 档、TPM 预留套餐 ${reserved.length} 档`);
console.log(`  保留模型 ${models.length} 个：${list(models.map((m) => m._key))}`);
console.log('  变更历史 change_events.json 保持不动（引用已删报价的事件在导入时按既定策略丢弃）');
if (keepOrg) {
  console.log(`  名下仍有模型 → 机构记录保留并标记只做研发（type=model_vendor，追加备注「${orgNote}」）`);
} else {
  console.log('  名下无模型 → 删除机构记录');
}
console.log(`  移除来源 ${removedSources.length} 条：${list(removedSources.map((s) => s._key))}`);
console.log(`  worker 采集来源禁用 ${workerDisabled.length} 条：${list(workerDisabled.map((w) => w.source))}`);
if (orgSourceKeys.size === 0) console.log('  （该机构没有登记任何来源）');

if (!apply) {
  console.log('dry-run 不写盘');
  process.exit(0);
}

// —— 写盘 ——
seed.offers = seed.offers.filter((o) => o.provider_org !== orgKey);
seed.pricing_rules = seed.pricing_rules.filter((r) => !offerKeys.has(r.offer));
seed.service_attributes = seed.service_attributes.filter((a) => !offerKeys.has(a.offer));
if (seed.token_plans) seed.token_plans = seed.token_plans.filter((p) => p.provider_org !== orgKey);
if (seed.reserved_tpm_plans) seed.reserved_tpm_plans = seed.reserved_tpm_plans.filter((p) => p.provider_org !== orgKey);
if (!keepOrg) {
  seed.organizations = seed.organizations.filter((o) => o._key !== orgKey);
} else {
  // 保持与 buildSeedFromDb 一致的键序：_key, name, type, official_site?, notes?, parent_group?
  const notes = org.notes == null || org.notes === '' ? orgNote : (org.notes.includes(orgNote) ? org.notes : `${org.notes}\n${orgNote}`);
  const updated: SeedOrg = { _key: org._key, name: org.name, type: 'model_vendor' };
  if (org.official_site) updated.official_site = org.official_site;
  if (notes) updated.notes = notes;
  if (org.parent_group) updated.parent_group = org.parent_group;
  seed.organizations = seed.organizations.map((o) => (o._key === orgKey ? updated : o));
}
const removedSourceKeys = new Set(removedSources.map((s) => s._key));
seed.sources = seed.sources.filter((s) => !removedSourceKeys.has(s._key));
for (const w of worker) {
  if (w.provider_org === orgKey) w.enabled = false;
}

const wroteSeed = writeJsonStable(SEED_PATH, seed);
const wroteWorker = writeJsonStable(WORKER_CONFIG_PATH, worker);
console.log(`已写入：seed.json ${wroteSeed ? '（有变化）' : '（无变化）'}、worker/sources.json ${wroteWorker ? '（有变化）' : '（无变化）'}`);
console.log('后续：npm run pipeline && npm run build 验证通过后提交推送。');
