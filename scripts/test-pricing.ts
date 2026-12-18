import assert from 'node:assert/strict';
import type { BillingMode, Offer, PricingRule, SourceRef } from '../src/lib/data';
import { DEFAULT_SCENARIO, effectivePrices, monthlyCost, pickTierRule, scoreOffers } from '../src/lib/pricing';

/**
 * 定价引擎的行为测试（纯函数，不读库、不联网）：
 *   - 缓存命中价按 0~1 的比例折算（F01：比例曾被缩小 100 倍）；
 *   - 阶梯报价按单次请求输入长度选档，区间下界开、上界闭；
 *   - 价格缺口是否影响可比性取决于候选集合：人人都不记录的价格项不算「不完整」；
 *   - 成本未知的报价不排名、不参与「最低」比较（F04）；
 *   - 用量非法时不估算（F19），只缺一侧价格时总价未知但保留已知分项（F08）。
 */

const source: SourceRef = { id: 1, seed_key: 'src:test', url: 'https://example.test/pricing', publisher: 'test', source_type: 'official_pricing', captured_at: '2026-01-01T00:00:00Z', fetch_status: 'ok' };
let seq = 0;

const rule = (seed_key: string, billing_mode: BillingMode, over: Partial<PricingRule> = {}): PricingRule => ({
  id: ++seq,
  seed_key,
  billing_mode,
  unit: 'per_1m_tokens',
  tier_min_tokens: null,
  tier_max_tokens: null,
  input_price_micro: null,
  output_price_micro: null,
  cache_hit_input_micro: null,
  cache_write_micro: null,
  batch_input_micro: null,
  batch_output_micro: null,
  peak_multiplier_micro: null,
  offpeak_multiplier_micro: null,
  offpeak_input_micro: null,
  offpeak_output_micro: null,
  offpeak_cache_hit_micro: null,
  free_quota_desc: null,
  currency: 'CNY',
  fx_rate_micro: 1_000_000,
  verified_at: '2026-01-01T00:00:00Z',
  verified_by: 'auto',
  valid_from: null,
  valid_to: null,
  locked: false,
  source,
  ...over,
});

/** 按量报价：输入 ¥in / 百万 tokens、输出 ¥out / 百万 tokens，可选缓存命中 / 写入价（单位：元 / 百万 tokens） */
const onDemand = (key: string, input: number | null, output: number | null, cache: { hit?: number; write?: number } = {}) =>
  rule(`${key}-ondemand`, 'on_demand', {
    input_price_micro: input == null ? null : input * 1_000_000,
    output_price_micro: output == null ? null : output * 1_000_000,
    cache_hit_input_micro: cache.hit == null ? null : cache.hit * 1_000_000,
    cache_write_micro: cache.write == null ? null : cache.write * 1_000_000,
  });

const offer = (key: string, pricing_rules: PricingRule[]): Offer => ({
  id: ++seq,
  slug: key,
  seed_key: key,
  provider_model_id: null,
  deployment: 'public_api',
  direct_connect_cn: null,
  invoice_support: null,
  data_retention: null,
  status: 'active',
  provider: { id: 1, seed_key: 'org:test', name: '测试云', type: 'cloud', official_site: null, notes: null, parent_group: null },
  model: { id: 1, seed_key: key, canonical_id: key, display_name: key, context_window: 128_000, modalities: ['text'], aliases: [], owner_org_id: 1 },
  pricing_rules,
  service_attributes: null,
});

const score = (offers: Offer[], over: Partial<Parameters<typeof scoreOffers>[5]> = {}) => scoreOffers(offers, DEFAULT_SCENARIO, 100, 30, 0.6, over);
const byKey = (offers: Offer[], key: string) => score(offers).find((s) => s.offer.seed_key === key)!;

// ---------- F01：缓存命中率按比例折算 ----------
{
  const o = offer('cache', [onDemand('cache', 1, 2, { hit: 0.1 })]);
  const r = effectivePrices(o, DEFAULT_SCENARIO);
  // 有效输入价 = 1 × (1 − 20%) + 0.1 × 20% = 0.82 元 / 百万 tokens
  assert.equal(r.effInputMicro, 820_000);
  assert.equal(r.effOutputMicro, 2_000_000);
  assert.equal(r.usedCache, true);
  console.log('✓ F01 缓存命中率 20% 按比例折算（0.82 元 / 百万 tokens）');
}

// ---------- 阶梯报价选档 ----------
{
  const tiers = [
    rule('tier-1', 'tiered', { tier_min_tokens: 0, tier_max_tokens: 32_000, input_price_micro: 4_000_000, output_price_micro: 8_000_000 }),
    rule('tier-2', 'tiered', { tier_min_tokens: 32_000, tier_max_tokens: 128_000, input_price_micro: 2_000_000, output_price_micro: 4_000_000 }),
    rule('tier-3', 'tiered', { tier_min_tokens: 128_000, tier_max_tokens: null, input_price_micro: 1_000_000, output_price_micro: 2_000_000 }),
  ];
  const o = offer('tiered', tiers);
  assert.equal(pickTierRule(o, 8_000)?.seed_key, 'tier-1');
  assert.equal(pickTierRule(o, 0)?.seed_key, 'tier-1');
  // 上界闭、下界开：正好 32,000 落在第一档，32,001 落在第二档
  assert.equal(pickTierRule(o, 32_000)?.seed_key, 'tier-1');
  assert.equal(pickTierRule(o, 32_001)?.seed_key, 'tier-2');
  assert.equal(pickTierRule(o, 1_000_000)?.seed_key, 'tier-3');
  assert.equal(pickTierRule(o, undefined), null);
  assert.equal(pickTierRule(o, -1), null);

  // 月成本 = 2 × 100 + 4 × 30 = 320 元（第二档）
  const second = monthlyCost(o, DEFAULT_SCENARIO, 100, 30, { requestInputTokens: 40_000 });
  assert.equal(second.monthlyCost, 320);
  assert.equal(second.usedTiered, true);
  // 不给单次请求输入长度就不估算，并说明原因
  const none = monthlyCost(o, DEFAULT_SCENARIO, 100, 30, { requestInputTokens: undefined });
  assert.equal(none.monthlyCost, null);
  assert.ok(none.notes.some((n) => n.includes('需给出单次请求输入长度')));
  // 长度落在所有档位之外（本例不会发生，上界不封顶）或用量非法时同样不估算
  const badUsage = monthlyCost(o, DEFAULT_SCENARIO, Number.NaN, 30, { requestInputTokens: 40_000 });
  assert.equal(badUsage.monthlyCost, null);
  assert.ok(badUsage.notes.some((n) => n.includes('用量必须是大于等于 0 的有限数')));
  console.log('✓ 阶梯报价按单次请求输入长度选档（下界开、上界闭），缺长度或用量非法时不估算');
}

// ---------- 价格缺口是否影响可比性，取决于候选集合 ----------
{
  const a = offer('a', [onDemand('a', 1, 2, { hit: 0.1 })]); // 记了命中价，没记写入价
  const b = offer('b', [onDemand('b', 2, 4, { hit: 0.2, write: 1.5 })]); // 命中价、写入价都记了
  const c = offer('c', [onDemand('c', 1.5, 3)]); // 缓存价格都没记

  // 候选里没人记录缓存写入价：a 不该因此被标成「不完整」；c 缺命中价，而 a 记了，所以 c 不完整
  const aOnly = byKey([a, c], 'a');
  assert.deepEqual(aOnly.cost.incompleteParts, ['缓存写入价']);
  assert.deepEqual(aOnly.cost.blockingParts, []);
  assert.equal(aOnly.cost.costComplete, true);
  const cOnly = byKey([a, c], 'c');
  assert.deepEqual(cOnly.cost.blockingParts, ['缓存命中价']);
  assert.equal(cOnly.cost.costComplete, false);

  // 一旦有报价记录了写入价，a 的缺口就开始影响可比性
  const aAll = byKey([a, b, c], 'a');
  assert.deepEqual(aAll.cost.blockingParts, ['缓存写入价']);
  assert.equal(aAll.cost.costComplete, false);
  assert.equal(byKey([a, b, c], 'b').cost.costComplete, true);

  // 候选里只有 c 自己：没有别的报价核实过命中价，它就是完整的
  assert.equal(byKey([c], 'c').cost.costComplete, true);

  // 单条报价（不经过候选集合）按「任何用到的缺口」判定
  assert.equal(monthlyCost(a, DEFAULT_SCENARIO, 100, 30).costComplete, false);

  // 用量为 0 的那一侧缺价格不影响总价：只缺输出价、月输出为 0 时仍是完整估算
  // 缓存命中价与另一条报价保持一致，只让「输出价缺失 + 月输出为 0」这一个条件变化
  const inputOnly = offer('input-only', [onDemand('input-only', 1, null, { hit: 0.1 })]);
  const zeroOut = scoreOffers([inputOnly, a], DEFAULT_SCENARIO, 100, 0, 0.6).find((s) => s.offer.seed_key === 'input-only')!;
  // 月输出为 0：总价只含输入部分，0.82 元 / 百万 tokens × 100 = 82 元
  assert.equal(zeroOut.cost.monthlyCost, 82);
  assert.deepEqual(zeroOut.cost.blockingParts, []);
  assert.equal(zeroOut.cost.costComplete, true);
  console.log('✓ 价格缺口只在候选集合里另有报价核实过同一项时才算「不完整」');
}

// ---------- F04：成本未知的报价不排名、不参与「最低」 ----------
{
  const cheap = offer('cheap', [onDemand('cheap', 1, 2)]);
  const mid = offer('mid', [onDemand('mid', 2, 4)]);
  const pricey = offer('pricey', [onDemand('pricey', 4, 8)]);
  const unknown = offer('unknown', []);
  const result = score([cheap, unknown, mid, pricey]);
  const keys = result.map((s) => s.offer.seed_key);
  assert.deepEqual(keys, ['cheap', 'mid', 'pricey', 'unknown']);
  const u = result.find((s) => s.offer.seed_key === 'unknown')!;
  assert.equal(u.value, null);
  assert.equal(u.premium, null);
  assert.equal(u.costPct, null);
  assert.ok(u.incompleteReasons.length > 0);
  // 成本分位只在已知成本之间计算：最低者 100 分位、溢价 0
  const [first, second, third] = result;
  assert.equal(first.costPct, 1);
  assert.equal(first.premium, 0);
  assert.equal(second.costPct, 0.5);
  assert.equal(third.costPct, 0);
  assert.equal(third.premium, 3);

  // 权重为 0 的分量不作要求：只看成本时能力分缺失也能排名，只看能力时成本缺失也能排名
  const costOnly = scoreOffers([cheap, unknown], DEFAULT_SCENARIO, 100, 30, 1).find((s) => s.offer.seed_key === 'cheap')!;
  assert.notEqual(costOnly.value, null);
  const withAttrs: Offer = { ...cheap, service_attributes: { sla_percent_micro: 99_900_000, sla_scope_note: null, rate_limit_tpm: 1_000_000, rate_limit_rpm: null, p95_latency_ms: null, private_deployment: 0, audit_log: 1, compliance_notes: null, verified_at: '2026-01-01T00:00:00Z', verified_by: 'auto', source: null } };
  const capOnly = scoreOffers([withAttrs, unknown], DEFAULT_SCENARIO, 100, 30, 0).find((s) => s.offer.seed_key === 'unknown')!;
  assert.notEqual(capOnly.value, null);
  console.log('✓ F04 成本未知的报价排在末尾、不参与「最低」比较；权重为 0 的分量不作要求');
}

// ---------- F08 / F19：只缺一侧价格与用量边界 ----------
{
  // 只有输入价：月输出 > 0 时总价未知，但已知的输入分项照常返回
  const partial = offer('partial', [onDemand('partial', 1, null)]);
  const r = monthlyCost(partial, DEFAULT_SCENARIO, 100, 30);
  assert.equal(r.monthlyCost, null);
  assert.equal(r.inputCost, 100);
  assert.equal(r.outputCost, null);
  // 月输出为 0 时总价已知
  assert.equal(monthlyCost(partial, DEFAULT_SCENARIO, 100, 0).monthlyCost, 100);

  const full = offer('full', [onDemand('full', 1, 2)]);
  assert.equal(monthlyCost(full, DEFAULT_SCENARIO, -1, 30).monthlyCost, null);
  assert.equal(monthlyCost(full, DEFAULT_SCENARIO, 100, Number.POSITIVE_INFINITY).monthlyCost, null);
  // 月输入、月输出都是 0：总价为 0，而不是「无法估算」
  assert.equal(monthlyCost(full, DEFAULT_SCENARIO, 0, 0).monthlyCost, 0);
  console.log('✓ F08 / F19 只缺一侧价格时总价未知但保留已知分项；负数、Infinity 用量不估算');
}

// ---------- 峰谷倍率缺失 ----------
{
  const priced = { input_price_micro: 1_000_000, output_price_micro: 2_000_000, cache_hit_input_micro: 100_000, cache_write_micro: 1_000_000 };
  const missing = offer('peak-missing', [rule('peak-missing', 'peak_offpeak', { ...priced, peak_multiplier_micro: 3_000_000 })]);
  const full = offer('peak-full', [rule('peak-full', 'peak_offpeak', { ...priced, peak_multiplier_micro: 3_000_000, offpeak_multiplier_micro: 1_000_000 })]);
  // 高峰 70%、闲时 30%：倍率 = 0.7 × 3 + 0.3 × 1 = 2.4；缓存后的输入价 0.82 元再乘倍率 = 1.968 元
  const f = effectivePrices(full, DEFAULT_SCENARIO);
  assert.equal(f.effInputMicro, 1_968_000);
  assert.equal(f.effOutputMicro, 4_800_000);
  assert.equal(f.usedPeak, true);
  // 缺口按维度记：missing 只填了高峰倍率，闲时的输入 / 输出 / 缓存命中价都没有来源
  assert.deepEqual(effectivePrices(missing, DEFAULT_SCENARIO).incompleteParts, ['闲时输入价', '闲时输出价', '闲时缓存命中价']);
  assert.equal(byKey([missing], 'peak-missing').cost.costComplete, true);
  assert.equal(byKey([missing, full], 'peak-missing').cost.costComplete, false);
  console.log('✓ 峰谷倍率缺失时按 1× 兜底并按维度记缺口；只有别的报价核实了同一维度才算「不完整」');
}

// ---------- D07：只核到闲时某一维度的单价 ----------
{
  // 百度千帆式报价：高峰输入 2 元、输出 8 元，只核到闲时输出 4 元（闲时输入价未知）
  const base = { input_price_micro: 2_000_000, output_price_micro: 8_000_000, cache_hit_input_micro: 40_000, offpeak_output_micro: 4_000_000 };
  const baidu = offer('baidu', [rule('baidu', 'peak_offpeak', base)]);
  const idleScenario = { ...DEFAULT_SCENARIO, peakShare: 0, cacheRatio: 0 };
  // 0 输入、30M 输出、全闲时：30 × 4 = 120 元（此前没有倍率只能按 1× 兜底，算成 240 元）
  const idle = monthlyCost(baidu, idleScenario, 0, 30);
  assert.equal(idle.monthlyCost, 120);
  assert.ok(idle.verifiedParts.includes('闲时输出价'));
  assert.deepEqual(idle.incompleteParts, ['闲时输入价']);
  assert.equal(idle.usedPeak, true);
  // 月输入为 0 时，闲时输入价缺口不影响总价：估算是完整的
  assert.deepEqual(idle.blockingParts, []);
  assert.equal(idle.costComplete, true);
  // 高峰 70% / 闲时 30%：输出价 = 0.7 × 8 + 0.3 × 4 = 6.8 元；闲时输入价缺来源，按高峰价 2 元
  const mixed = effectivePrices(baidu, { ...DEFAULT_SCENARIO, cacheRatio: 0 });
  assert.equal(mixed.effOutputMicro, 6_800_000);
  assert.equal(mixed.effInputMicro, 2_000_000);
  // 全高峰时闲时价不起作用：输出价仍是 8 元，峰谷规则也不算「用到」
  const allPeak = effectivePrices(baidu, { ...DEFAULT_SCENARIO, peakShare: 1, cacheRatio: 0 });
  assert.equal(allPeak.effOutputMicro, 8_000_000);
  assert.equal(allPeak.usedPeak, false);
  // 分维度闲时缓存命中价：全闲时下命中 20% 按 0.02 元、未命中 80% 按闲时输入价（缺来源 → 高峰 2 元）= 1.604 元
  const withHit = offer('baidu-hit', [rule('baidu-hit', 'peak_offpeak', { ...base, offpeak_cache_hit_micro: 20_000 })]);
  const hitScenario = { ...DEFAULT_SCENARIO, peakShare: 0 }; // 缓存命中率仍为默认 20%
  const hit = effectivePrices(withHit, hitScenario);
  assert.equal(hit.effInputMicro, 1_604_000);
  // 缓存写入价这条规则本来就没记（与峰谷无关），这里只断言闲时相关维度
  assert.deepEqual(hit.incompleteParts.filter((p) => p.startsWith('闲时')), ['闲时输入价']);
  assert.ok(hit.verifiedParts.includes('闲时缓存命中价'));
  // 没有闲时命中价时，命中部分的闲时价同样记缺口
  assert.deepEqual(effectivePrices(baidu, hitScenario).incompleteParts.filter((p) => p.startsWith('闲时')), ['闲时输入价', '闲时缓存命中价']);
  console.log('✓ D07 闲时价可按维度单独核实：只知闲时输出价时也能算对，缺的维度显式记缺口');
}

console.log('定价测试全部通过');
