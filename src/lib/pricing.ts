// 纯函数：有效单价、月成本、能力分、性价比分。所有公式在页面上可见，这里只做可复现的计算。
import type { Offer, PricingRule } from './data';
import { MICRO, fmtPrice } from './format';

export interface Scenario {
  key: string;
  label: string;
  description: string;
  inputWeight: number; // 输入权重（合计 1）
  outputWeight: number; // 输出权重
  cacheRatio: number; // 缓存命中率 0~1
  batchRatio: number; // Batch 占比 0~1
  peakShare: number; // 高峰时段用量占比 0~1
  inputTokensM: number; // 默认月输入（百万 tokens）
  outputTokensM: number; // 默认月输出（百万 tokens）
  requestInputTokens: number; // 单次请求的输入长度（tokens）：阶梯报价按它选档，也是「成本是否可比」的前提之一
  requiresModality?: string; // 场景要求的输入模态（如 'image'），候选只保留支持该模态的模型
}

// requestInputTokens 是估算假设（不是厂商数据）：各场景按典型单次请求的输入长度取值，页面可改
export const SCENARIOS: Scenario[] = [
  { key: 'backend', label: '生产后端', description: '常规服务端调用，提示词中等、输出较短', inputWeight: 0.7, outputWeight: 0.3, cacheRatio: 0.2, batchRatio: 0, peakShare: 0.7, inputTokensM: 100, outputTokensM: 30, requestInputTokens: 8_000 },
  { key: 'agent', label: 'Agent 工具调用', description: '长系统提示 + 多轮工具调用，缓存命中率高', inputWeight: 0.6, outputWeight: 0.4, cacheRatio: 0.4, batchRatio: 0, peakShare: 0.7, inputTokensM: 150, outputTokensM: 40, requestInputTokens: 32_000 },
  { key: 'coding', label: '编程助手', description: '长上下文输入、输出为代码，缓存与输出权重都高', inputWeight: 0.5, outputWeight: 0.5, cacheRatio: 0.6, batchRatio: 0, peakShare: 0.5, inputTokensM: 200, outputTokensM: 60, requestInputTokens: 48_000 },
  { key: 'longcontext', label: '长上下文', description: '超长文档输入，输出极少', inputWeight: 0.85, outputWeight: 0.15, cacheRatio: 0.1, batchRatio: 0, peakShare: 0.5, inputTokensM: 300, outputTokensM: 10, requestInputTokens: 200_000 },
  { key: 'multimodal', label: '多模态理解', description: '图文混合输入（图片已折算为 tokens），输出较短；只比较支持图片输入的模型', inputWeight: 0.8, outputWeight: 0.2, cacheRatio: 0.1, batchRatio: 0, peakShare: 0.7, inputTokensM: 200, outputTokensM: 20, requestInputTokens: 16_000, requiresModality: 'image' },
  { key: 'offline', label: '离线批处理', description: 'Batch 异步任务为主，可接受延迟', inputWeight: 0.5, outputWeight: 0.5, cacheRatio: 0, batchRatio: 0.8, peakShare: 0.5, inputTokensM: 500, outputTokensM: 150, requestInputTokens: 32_000 },
  { key: 'offpeak', label: '闲时批处理', description: '全部安排在闲时时段的 Batch 任务', inputWeight: 0.5, outputWeight: 0.5, cacheRatio: 0, batchRatio: 0.5, peakShare: 0, inputTokensM: 500, outputTokensM: 150, requestInputTokens: 32_000 },
];

export const DEFAULT_SCENARIO = SCENARIOS[0];
export const DEFAULT_W_COST = 0.6;
/** 未指定单次请求输入长度时，阶梯报价不选档（条件不足不估算），不替用户假设 */

export interface UsageInput {
  cacheRatio: number;
  batchRatio: number;
  peakShare: number;
  requestInputTokens?: number; // 单次请求输入长度（tokens）；只有阶梯报价需要
}

export interface EffectiveResult {
  effInputMicro: number | null; // 已折算为 CNY 的有效输入价（微单位）
  effOutputMicro: number | null;
  incompleteParts: string[]; // 缺失或按默认假设处理的价格维度；非空表示这个估算不能与「完整报价」直接比总价
  verifiedParts: string[]; // 本次估算实际用到、且价格已核实的维度；判断「缺口是否影响可比性」时与候选集合对照
  notes: string[];
  usedCache: boolean;
  usedBatch: boolean;
  usedPeak: boolean;
  usedTiered: boolean;
  basis: PricingRule | null;
  rulesUsed: PricingRule[];
}

/** 输入、输出价都已核实且没有任何维度靠默认假设补齐；跨报价比较总价前应先看这个标记 */
export function isPriceComplete(r: EffectiveResult): boolean {
  return r.effInputMicro != null && r.effOutputMicro != null && r.incompleteParts.length === 0;
}

/**
 * 阶梯选档：档位区间按「下界开、上界闭」理解（阿里云 / 百度 / 腾讯的写法都是 32k<输入≤128k、(0, 512k]），
 * 下界为 0 或缺省的档位从 0 起算，上界缺省表示不封顶。未给出单次请求输入长度时不选档。
 */
export function pickTierRule(offer: Offer, requestInputTokens: number | undefined): PricingRule | null {
  const t = requestInputTokens;
  if (t == null || !Number.isFinite(t) || t < 0) return null;
  return offer.pricing_rules.find((r) => r.billing_mode === 'tiered' && (r.tier_min_tokens == null || r.tier_min_tokens === 0 ? t >= 0 : t > r.tier_min_tokens) && (r.tier_max_tokens == null || t <= r.tier_max_tokens)) ?? null;
}

/** 规则价格折算为 CNY 微单位（USD 按 fx_rate_micro 换算） */
export function toCnyMicro(v: number | null, rule: PricingRule): number | null {
  if (v == null) return null;
  if (rule.currency === 'USD') return Math.round(v * (rule.fx_rate_micro / MICRO));
  return v;
}

function ruleNote(rule: PricingRule): string | null {
  return rule.currency === 'USD' ? `原始币种 USD，按 1 USD = ${fmtPrice(rule.fx_rate_micro)} CNY 折算` : null;
}

/**
 * effective_input = input × (1 − cache_ratio) + cache_hit × cache_ratio
 * 峰谷：按 peak_share 加权倍率
 * Batch：与缓存互斥，Batch 部分取 min(effective_input, batch_input)
 */
export function effectivePrices(offer: Offer, inp: UsageInput): EffectiveResult {
  const rules = offer.pricing_rules;
  const onDemand = rules.find((r) => r.billing_mode === 'on_demand') ?? null;
  const peak = rules.find((r) => r.billing_mode === 'peak_offpeak') ?? null;
  const batch = rules.find((r) => r.billing_mode === 'batch') ?? null;
  const cacheRule = rules.find((r) => r.billing_mode === 'cache') ?? null;
  const tiered = rules.find((r) => r.billing_mode === 'tiered') ?? null;
  // 基准价优先级：按量 > 峰谷 > 按单次请求输入长度选出的阶梯档
  const basis = onDemand ?? peak ?? (onDemand == null && peak == null ? pickTierRule(offer, inp.requestInputTokens) : null);
  const empty: EffectiveResult = { effInputMicro: null, effOutputMicro: null, incompleteParts: [], verifiedParts: [], notes: [], usedCache: false, usedBatch: false, usedPeak: false, usedTiered: false, basis, rulesUsed: basis ? [basis] : [] };
  if (!basis) {
    if (tiered) {
      empty.notes.push(
        inp.requestInputTokens == null
          ? '仅有阶梯报价：需给出单次请求输入长度才能选档，暂不估算'
          : `单次请求输入 ${inp.requestInputTokens.toLocaleString('zh-CN')} tokens 不在已记录的阶梯区间内，无法估算`,
      );
    } else {
      empty.notes.push('无按量 / 峰谷 / 阶梯报价，无法估算（订阅套餐需按额度折算，未纳入估算）');
    }
    return empty;
  }
  const notes: string[] = [];
  const incompleteParts: string[] = [];
  const verifiedParts: string[] = [];
  const used = new Set<PricingRule>([basis]);
  // 按计费模式判断：阶梯报价有多档，选中的不一定是第一条阶梯规则
  const usedTiered = basis.billing_mode === 'tiered';
  const cn = ruleNote(basis);
  if (cn) notes.push(cn);
  if (usedTiered) notes.push(`阶梯价：按单次请求输入 ${inp.requestInputTokens!.toLocaleString('zh-CN')} tokens 选档（区间 ${basis.tier_min_tokens ?? 0} ~ ${basis.tier_max_tokens ?? '不限'} tokens）`);
  let inP = toCnyMicro(basis.input_price_micro, basis);
  let outP = toCnyMicro(basis.output_price_micro, basis);
  if (inP == null) incompleteParts.push('输入价');
  else verifiedParts.push('输入价');
  if (outP == null) incompleteParts.push('输出价');
  else verifiedParts.push('输出价');
  let usedCache = false;
  const c = Math.min(Math.max(inp.cacheRatio, 0), 1);
  // 缓存命中与未命中两部分的单价分别保留（D07）：峰谷加权时各自乘各自的闲时价
  let missPrice: number | null = null; // 未命中（含写入加价）部分的输入单价
  let hitPrice: number | null = null; // 缓存命中部分的输入单价；null = 未单独核实
  if (c > 0 && inP == null) {
    incompleteParts.push('缓存命中价');
  } else if (c > 0 && inP != null) {
    const cacheHitRaw = basis.cache_hit_input_micro ?? cacheRule?.cache_hit_input_micro ?? onDemand?.cache_hit_input_micro ?? null;
    const hitRule = basis.cache_hit_input_micro != null ? basis : cacheRule?.cache_hit_input_micro != null ? cacheRule : onDemand;
    const cacheHit = hitRule ? toCnyMicro(cacheHitRaw, hitRule) : null;
    if (cacheHit != null) {
      verifiedParts.push('缓存命中价');
      const plain = inP;
      hitPrice = cacheHit;
      inP = inP * (1 - c) + cacheHit * c;
      usedCache = true;
      if (hitRule && hitRule !== basis) used.add(hitRule);
      // 未命中的部分写缓存也要付款：按 max(写入价, 输入价) 估算；写入价未核实则按输入价（不计额外成本）
      const writeRaw = basis.cache_write_micro ?? cacheRule?.cache_write_micro ?? onDemand?.cache_write_micro ?? null;
      const writeRule = basis.cache_write_micro != null ? basis : cacheRule?.cache_write_micro != null ? cacheRule : onDemand;
      const write = writeRule ? toCnyMicro(writeRaw, writeRule) : null;
      missPrice = write != null && write > plain ? write : plain;
      if (write != null && write > plain) inP = Math.round(inP + (1 - c) * (write - plain));
      else if (write == null) {
        notes.push('缓存写入价未核实，未命中部分按输入价计');
        incompleteParts.push('缓存写入价');
      }
      if (write != null) verifiedParts.push('缓存写入价');
    } else {
      notes.push('缓存命中价未核实，未计入缓存收益');
      incompleteParts.push('缓存命中价');
      missPrice = inP;
    }
  }
  if (missPrice == null && inP != null) missPrice = inP;
  let usedPeak = false;
  const ps = Math.min(Math.max(inp.peakShare, 0), 1);
  if (peak) {
    const pmRaw = peak.peak_multiplier_micro;
    const omRaw = peak.offpeak_multiplier_micro;
    const pm = pmRaw ?? MICRO;
    const om = omRaw ?? MICRO;
    const hasDim = peak.offpeak_input_micro != null || peak.offpeak_output_micro != null || peak.offpeak_cache_hit_micro != null;
    // 缺口按维度记（D07）：闲时价可以是「统一倍率」或「分维度显式单价」，两者都没有的维度才按高峰价兜底
    if (ps > 0) {
      if (pmRaw == null) {
        notes.push('高峰倍率未核实，高峰部分按基准价计');
        incompleteParts.push('高峰倍率');
      } else verifiedParts.push('高峰倍率');
    }
    if (ps < 1) {
      const mark = (known: boolean, label: string) => {
        if (known) verifiedParts.push(label);
        else {
          notes.push(`${label}未核实，闲时的这部分按高峰价计`);
          incompleteParts.push(label);
        }
      };
      if (inP != null) mark(peak.offpeak_input_micro != null || omRaw != null, '闲时输入价');
      if (outP != null) mark(peak.offpeak_output_micro != null || omRaw != null, '闲时输出价');
      if (usedCache && hitPrice != null) mark(peak.offpeak_cache_hit_micro != null || omRaw != null, '闲时缓存命中价');
    }
    const before = [inP, outP];
    if (hasDim) {
      // 分维度闲时价：未命中的输入、命中的输入、输出各自按自己的闲时单价加权（缺的维度退回「基准价 × 闲时倍率」）
      const off = (base: number, explicit: number | null) => (explicit != null ? toCnyMicro(explicit, peak)! : Math.round((base * om) / MICRO));
      if (inP != null && missPrice != null) {
        const hitPart = usedCache && hitPrice != null ? hitPrice : missPrice;
        const peakSide = (missPrice * (1 - c) + hitPart * c) * pm;
        const offSide = off(missPrice, peak.offpeak_input_micro) * (1 - c) + off(hitPart, peak.offpeak_cache_hit_micro) * c;
        inP = Math.round((ps * peakSide) / MICRO + (1 - ps) * offSide);
      }
      if (outP != null) outP = Math.round((ps * outP * pm) / MICRO + (1 - ps) * off(outP, peak.offpeak_output_micro));
    } else {
      // 统一倍率：整体按「高峰占比 × 高峰倍率 + 闲时占比 × 闲时倍率」折算
      const mult = ps * pm + (1 - ps) * om;
      if (mult !== MICRO) {
        if (inP != null) inP = Math.round((inP * mult) / MICRO);
        if (outP != null) outP = Math.round((outP * mult) / MICRO);
      }
    }
    // 峰谷规则只有在确实改变了有效单价时才算「用到」（进入 rulesUsed / 已核实统计）
    if (inP !== before[0] || outP !== before[1]) {
      usedPeak = true;
      used.add(peak);
    }
  }
  let usedBatch = false;
  const b = Math.min(Math.max(inp.batchRatio, 0), 1);
  if (batch && b > 0) {
    const bi = toCnyMicro(batch.batch_input_micro ?? batch.input_price_micro, batch);
    const bo = toCnyMicro(batch.batch_output_micro ?? batch.output_price_micro, batch);
    if (bi != null && inP != null) {
      const batchPart = Math.min(inP, bi);
      if (bi < inP) notes.push(`Batch 与缓存不可叠加：Batch 部分已按 Batch 输入价 ¥${fmtPrice(bi)} 计算`);
      inP = (1 - b) * inP + b * batchPart;
      usedBatch = true;
    }
    if (bo != null && outP != null) {
      outP = (1 - b) * outP + b * Math.min(outP, bo);
      usedBatch = true;
    }
    if (usedBatch) used.add(batch);
    else {
      notes.push('Batch 价格未核实，Batch 部分按按量价计算');
      incompleteParts.push('Batch 价');
    }
    if (usedBatch) verifiedParts.push('Batch 价');
  }
  if (inP == null && outP == null) notes.push('输入 / 输出价未核实，无法估算');
  return { effInputMicro: inP, effOutputMicro: outP, incompleteParts, verifiedParts, notes, usedCache, usedBatch, usedPeak, usedTiered, basis, rulesUsed: [...used] };
}

/** 有效单价（表头默认排序用）：eff_input × w_in + eff_out × w_out，单位 CNY 元 / 百万 tokens */
export function effectiveUnitPrice(offer: Offer, scenario: Scenario = DEFAULT_SCENARIO): number | null {
  const r = effectivePrices(offer, scenario);
  const a = r.effInputMicro == null ? 0 : r.effInputMicro / MICRO;
  const b = r.effOutputMicro == null ? 0 : r.effOutputMicro / MICRO;
  const wa = r.effInputMicro == null ? 0 : scenario.inputWeight;
  const wb = r.effOutputMicro == null ? 0 : scenario.outputWeight;
  if (wa + wb === 0) return null;
  return (a * wa + b * wb) / (wa + wb);
}

export interface CostResult extends EffectiveResult {
  monthlyCost: number | null; // CNY 元
  inputCost: number | null; // 月输入成本（CNY）
  outputCost: number | null; // 月输出成本（CNY）
  /**
   * 在当前比较范围内影响可比性的价格维度：incompleteParts 里「已有其他报价核实过」的那部分。
   * 单条报价看不到比较范围，这里先按「全部缺口」给出；scoreOffers 会按候选集合重新判定。
   */
  blockingParts: string[];
  // monthlyCost 非空，且没有「别的报价已核实、本报价却靠默认假设补齐」的维度
  costComplete: boolean;
  verifiedCount: number;
  lastVerified: string | null;
}

/** 用量必须是有限的非负数；否则不估算（避免 NaN / 负数一路算进总价） */
function isValidUsage(v: number): boolean {
  return Number.isFinite(v) && v >= 0;
}

/** 用量为 0 的那一侧，价格缺失不影响总价：这类缺口不算影响可比性 */
function usedGapParts(parts: string[], inputTokensM: number, outputTokensM: number): string[] {
  return parts.filter((p) => !(INPUT_SIDE_GAPS.includes(p) && inputTokensM === 0) && !(p === '输出价' && outputTokensM === 0) && !(p === '闲时输出价' && outputTokensM === 0));
}

/** 只影响输入侧总价的缺口：月输入为 0 时可以忽略 */
const INPUT_SIDE_GAPS = ['输入价', '缓存命中价', '缓存写入价', '闲时输入价', '闲时缓存命中价'];

/**
 * 月成本 = 有效输入价 × 月输入 + 有效输出价 × 月输出。
 * 某一侧用量大于 0 而该侧价格未知时，总价未知（不能把未知当成 0）；已知的那一侧分项仍返回，供页面展示。
 */
export function monthlyCost(offer: Offer, scenario: Scenario, inputTokensM: number, outputTokensM: number, overrides: Partial<UsageInput> = {}): CostResult {
  const r = effectivePrices(offer, { cacheRatio: scenario.cacheRatio, batchRatio: scenario.batchRatio, peakShare: scenario.peakShare, requestInputTokens: scenario.requestInputTokens, ...overrides });
  if (!isValidUsage(inputTokensM) || !isValidUsage(outputTokensM)) {
    return { ...r, monthlyCost: null, inputCost: null, outputCost: null, blockingParts: r.incompleteParts, costComplete: false, verifiedCount: 0, lastVerified: null, notes: [...r.notes, '月输入 / 月输出用量必须是大于等于 0 的有限数'] };
  }
  const inCost = r.effInputMicro == null ? null : (r.effInputMicro / MICRO) * inputTokensM;
  const outCost = r.effOutputMicro == null ? null : (r.effOutputMicro / MICRO) * outputTokensM;
  // 有用量的那一侧价格未知 → 总价未知（输入 0 tokens 时输入价未知不影响总价）
  const unknown = (inputTokensM > 0 && inCost == null) || (outputTokensM > 0 && outCost == null);
  const monthlyCost = unknown || (inCost == null && outCost == null) ? null : (inCost ?? 0) + (outCost ?? 0);
  // 单条报价看不到比较范围：先按「任何一个用到的维度靠默认假设」判定；scoreOffers 会再按候选集合收窄
  const verified = r.rulesUsed.filter((x) => x.verified_at).map((x) => x.verified_at).sort();
  const blockingParts = usedGapParts(r.incompleteParts, inputTokensM, outputTokensM);
  return { ...r, monthlyCost, inputCost: inCost, outputCost: outCost, blockingParts, costComplete: monthlyCost != null && blockingParts.length === 0, verifiedCount: verified.length, lastVerified: verified.length ? verified[verified.length - 1] : null };
}

// ---------- 能力分 ----------
export interface CapComponent {
  key: 'sla' | 'rate_limit' | 'context' | 'deployment' | 'compliance';
  label: string;
  weight: number;
  desc: string;
}

export const CAP_COMPONENTS: CapComponent[] = [
  { key: 'sla', label: 'SLA', weight: 0.3, desc: '服务可用性承诺（sla_percent_micro）' },
  { key: 'rate_limit', label: '限流', weight: 0.15, desc: '每分钟 Token 上限（rate_limit_tpm）' },
  { key: 'context', label: '上下文窗口', weight: 0.2, desc: '模型上下文长度（context_window）' },
  { key: 'deployment', label: '部署方式', weight: 0.15, desc: 'public_api=1 / hybrid=2 / private=3' },
  { key: 'compliance', label: '合规', weight: 0.2, desc: '审计日志 / 可开票 / 国内直连 三项均值' },
];

export interface CapPart {
  key: string;
  label: string;
  weight: number;
  raw: string;
  pct: number | null; // 0~1
}

export interface CapResult {
  score: number | null; // 0~100
  parts: CapPart[];
  excluded: string[]; // 未计入的分项说明
}

function componentValue(offer: Offer, key: CapComponent['key']): { v: number | null; raw: string } {
  const sa = offer.service_attributes;
  switch (key) {
    case 'sla': {
      const v = sa?.sla_percent_micro ?? null;
      return { v, raw: v == null ? '未核实' : `${(v / MICRO).toFixed(2)}%` };
    }
    case 'rate_limit': {
      const v = sa?.rate_limit_tpm ?? null;
      return { v, raw: v == null ? '未核实' : v.toLocaleString('zh-CN') + ' TPM' };
    }
    case 'context': {
      const v = offer.model.context_window ?? null;
      return { v, raw: v == null ? '未核实' : v.toLocaleString('zh-CN') };
    }
    case 'deployment': {
      const m = { public_api: 1, hybrid: 2, private: 3 } as const;
      const v = m[offer.deployment];
      return { v, raw: offer.deployment };
    }
    case 'compliance': {
      const items = [offer.invoice_support, offer.direct_connect_cn, sa?.audit_log ?? null].filter((x): x is 0 | 1 => x != null);
      const v = items.length ? items.reduce<number>((a, b) => a + b, 0) / items.length : null;
      const on = [offer.invoice_support ? '可开票' : null, offer.direct_connect_cn ? '国内直连' : null, sa?.audit_log ? '审计日志' : null].filter(Boolean) as string[];
      return { v, raw: items.length === 0 ? '未核实' : on.length ? on.join(' / ') : '均未提供' };
    }
  }
}

/** 候选集合内百分位归一化：pct = (≤v 的数量 − 1) / (n − 1)，n = 已核实数量 */
export function percentile(values: (number | null)[]): (number | null)[] {
  const known = values.filter((x): x is number => x != null);
  const n = known.length;
  return values.map((x) => {
    if (x == null || n === 0) return null;
    if (n === 1) return 1;
    const le = known.filter((k) => k <= x).length;
    return (le - 1) / (n - 1);
  });
}

export function capabilityScores(offers: Offer[]): Map<number, CapResult> {
  const out = new Map<number, CapResult>();
  const perComponent = new Map<CapComponent['key'], (number | null)[]>();
  for (const c of CAP_COMPONENTS) perComponent.set(c.key, offers.map((o) => componentValue(o, c.key).v));
  const pcts = new Map<CapComponent['key'], (number | null)[]>();
  for (const c of CAP_COMPONENTS) pcts.set(c.key, percentile(perComponent.get(c.key)!));
  offers.forEach((offer, i) => {
    const parts: CapPart[] = [];
    const excluded: string[] = [];
    let wsum = 0;
    let acc = 0;
    for (const c of CAP_COMPONENTS) {
      const { raw } = componentValue(offer, c.key);
      const pct = pcts.get(c.key)![i];
      parts.push({ key: c.key, label: c.label, weight: c.weight, raw, pct });
      if (pct == null) excluded.push(c.label);
      else {
        wsum += c.weight;
        acc += c.weight * pct;
      }
    }
    out.set(offer.id, { score: wsum === 0 ? null : (acc / wsum) * 100, parts, excluded });
  });
  return out;
}

// ---------- 性价比 ----------
export interface ScoredOffer {
  offer: Offer;
  cost: CostResult;
  cap: CapResult;
  costPct: number | null; // 0~1，越便宜越高
  capPct: number | null; // 0~1，能力分在候选集内的分位
  value: number | null; // 0~100；任一权重 > 0 的分量未知时为 null（不参与性价比排序）
  premium: number | null; // 相对候选集内最低月成本贵出的比例（最低者为 0）
  incompleteReasons: string[]; // value 为 null 的原因（成本未知 / 能力分未知），页面据此解释「为何不排名」
}

/**
 * value_score = (1 / 有效成本) 的百分位 × w_cost + capability_score 百分位 × (1 − w_cost)
 * 只在候选集合内比较，不输出"总冠军"。
 * 权重 > 0 的分量未知时（例如成本算不出来），value 为 null 并排在末尾：缺数据不等于性价比高。
 */
export function scoreOffers(offers: Offer[], scenario: Scenario, inputTokensM: number, outputTokensM: number, wCost: number, overrides: Partial<UsageInput> = {}): ScoredOffer[] {
  const caps = capabilityScores(offers);
  const items = offers.map((offer) => {
    const cost = monthlyCost(offer, scenario, inputTokensM, outputTokensM, overrides);
    const cap = caps.get(offer.id)!;
    return { offer, cost, cap };
  });
  // 价格缺口是否影响可比性是相对的：只有候选集合里另有报价核实过同一维度时，靠默认假设补齐才是劣势。
  // 例如没有任何来源记录缓存写入价时，人人都不记这一项，不该把所有报价都标成「不完整」。
  const verifiedSomewhere = new Set(items.flatMap((x) => x.cost.verifiedParts));
  const scoredItems = items.map((x) => {
    const blockingParts = usedGapParts(x.cost.incompleteParts, inputTokensM, outputTokensM).filter((p) => verifiedSomewhere.has(p));
    return { ...x, cost: { ...x.cost, blockingParts, costComplete: x.cost.monthlyCost != null && blockingParts.length === 0 } };
  });
  const costs = items.map((x) => x.cost.monthlyCost);
  const knownCosts = costs.filter((x): x is number => x != null);
  const n = knownCosts.length;
  const capScores = items.map((x) => x.cap.score);
  const capPcts = percentile(capScores);
  const minCost = knownCosts.length ? Math.min(...knownCosts) : null;
  return scoredItems
    .map((x, i) => {
      let costPct: number | null = null;
      if (x.cost.monthlyCost != null && n > 1) costPct = (knownCosts.filter((k) => k >= x.cost.monthlyCost!) .length - 1) / (n - 1);
      else if (x.cost.monthlyCost != null) costPct = 1;
      const capPct = capPcts[i];
      // 只对已核实的分量加权并重归一化：缺数据不等于差数据（与 capabilityScores 口径一致）
      const partsKnown: Array<[number, number]> = [];
      if (wCost > 0 && costPct != null) partsKnown.push([costPct, wCost]);
      if (wCost < 1 && capPct != null) partsKnown.push([capPct, 1 - wCost]);
      const wKnown = partsKnown.reduce((a, [, w]) => a + w, 0);
      // 权重 > 0 的分量必须全部已知才给总分；w_cost = 0 或 1 时对应分量不参与，也就不作要求
      const incompleteReasons: string[] = [];
      if (wCost > 0 && costPct == null) incompleteReasons.push(x.cost.notes.length ? x.cost.notes.join('；') : '成本无法估算');
      if (wCost < 1 && capPct == null) incompleteReasons.push('能力分无法计算（各分项均未核实）');
      const value = incompleteReasons.length > 0 ? null : wKnown === 0 ? null : (partsKnown.reduce((a, [p, w]) => a + p * w, 0) / wKnown) * 100;
      const premium = x.cost.monthlyCost != null && minCost != null && minCost > 0 ? x.cost.monthlyCost / minCost - 1 : x.cost.monthlyCost != null ? 0 : null;
      return { offer: x.offer, cost: x.cost, cap: x.cap, incompleteReasons, costPct, capPct, value, premium };
    })
    // value 为 null（分量未知）的排在末尾；同为 null 时保持成本可估者优先
    .sort((a, b) => {
      const va = a.value ?? -1;
      const vb = b.value ?? -1;
      if (va !== vb) return vb - va;
      return (a.cost.monthlyCost == null ? 1 : 0) - (b.cost.monthlyCost == null ? 1 : 0);
    });
}

export function fmtMoney(v: number | null | undefined): string {
  if (v == null) return '—';
  if (v >= 10_000) return `¥${(v / 10_000).toFixed(2)} 万`;
  return `¥${v.toLocaleString('zh-CN', { maximumFractionDigits: 0 })}`;
}
