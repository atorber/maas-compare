// 供应商视图的数据聚合层：纯函数，服务端（generateStaticParams）与客户端（切换供应商）共用。
import { CHANGES, OFFERS, ORGANIZATIONS, type BillingMode, type ChangeEvent, type Organization, type Offer, type OrgType, type ServiceAttrs, type SourceRef } from './data';
import { ORG_TYPE_ORDER } from './format';
import { BILLING_MODES } from './billing';
import { MICRO } from './money';

export { BILLING_MODES };

export function providerSlug(org: Pick<Organization, 'seed_key'>): string {
  return org.seed_key.replace(/^org:/, '');
}

export interface ProviderInfo {
  slug: string;
  org: Organization;
  /** 该供应商下 status='active' 的全部报价，按模型名排序 */
  offers: Offer[];
  /** 跨报价出现过的计费方式（按 BILLING_MODES 顺序） */
  billingModes: BillingMode[];
  /** 按量（on_demand，缺省取第一条有输入价的规则）最低输入价，单位 micro CNY */
  minInputMicro: number | null;
  minInputOffer: Offer | null;
  /** 去重后的服务属性（不同报价可能各自带一条） */
  services: ServiceAttrs[];
  /** 报价引用的来源（按 url 去重） */
  sources: SourceRef[];
  /** 全部报价中最新的核实时间（页面展示「最后核实」，取最新而非最旧，REVIEW 4.8） */
  latestVerifiedAt: string | null;
  changes: ChangeEvent[];
}

function toCny(v: number | null, rule: Offer['pricing_rules'][number]): number | null {
  if (v == null) return null;
  return rule.currency === 'USD' ? Math.round(v * (rule.fx_rate_micro / MICRO)) : v;
}

export function buildProviderInfo(org: Organization): ProviderInfo {
  const offers = OFFERS.filter((o) => o.provider.seed_key === org.seed_key && o.status === 'active').sort((a, b) => a.model.display_name.localeCompare(b.model.display_name, 'zh-CN'));
  const modeSet = new Set<BillingMode>();
  for (const o of offers) for (const r of o.pricing_rules) modeSet.add(r.billing_mode);
  const billingModes = BILLING_MODES.filter((m) => modeSet.has(m));

  let minInputMicro: number | null = null;
  let minInputOffer: Offer | null = null;
  for (const o of offers) {
    const rule = o.pricing_rules.find((r) => r.billing_mode === 'on_demand') ?? o.pricing_rules.find((r) => r.input_price_micro != null);
    const v = rule ? toCny(rule.input_price_micro, rule) : null;
    if (v != null && (minInputMicro == null || v < minInputMicro)) {
      minInputMicro = v;
      minInputOffer = o;
    }
  }

  const services: ServiceAttrs[] = [];
  for (const o of offers) if (o.service_attributes && !services.some((s) => JSON.stringify(s) === JSON.stringify(o.service_attributes))) services.push(o.service_attributes);

  const sources: SourceRef[] = [];
  for (const o of offers) for (const r of o.pricing_rules) if (!sources.some((s) => s.url === r.source.url)) sources.push(r.source);

  const verified = offers.flatMap((o) => o.pricing_rules.map((r) => r.verified_at)).sort();
  const changes = CHANGES.filter((c) => offers.some((o) => o.id === c.offer_id)).sort((a, b) => b.detected_at.localeCompare(a.detected_at));

  return { slug: providerSlug(org), org, offers, billingModes, minInputMicro, minInputOffer, services, sources, latestVerifiedAt: verified.at(-1) ?? null, changes };
}

/** 全部供应商（含没有任何在售报价的），按类型顺序、再按名称排序 */
export function listProviders(): ProviderInfo[] {
  return ORGANIZATIONS.map(buildProviderInfo).sort((a, b) => {
    const t = ORG_TYPE_ORDER.indexOf(a.org.type as OrgType) - ORG_TYPE_ORDER.indexOf(b.org.type as OrgType);
    return t !== 0 ? t : a.org.name.localeCompare(b.org.name, 'zh-CN');
  });
}

export function getProvider(slug: string): ProviderInfo | undefined {
  const org = ORGANIZATIONS.find((o) => providerSlug(o) === slug);
  return org ? buildProviderInfo(org) : undefined;
}

/** 某计费方式下的价格摘要："输入 / 输出"（元/百万 tokens，CNY）；无价格时返回 null */
export function modePrice(offer: Offer, mode: BillingMode): { text: string; title: string } | null {
  // 同一计费方式可能有多条规则（阶梯 / 分时段 / 多渠道）：取输入价最低的一条展示，
  // 并注明「多档」，避免像以前那样只显示 find() 命中的第一条（REVIEW 4.8）
  const rules = offer.pricing_rules.filter((r) => r.billing_mode === mode);
  if (rules.length === 0) return null;
  const rule = rules.reduce((best, r) => {
    const bv = toCny(best.input_price_micro, best) ?? Infinity;
    const rv = toCny(r.input_price_micro, r) ?? Infinity;
    return rv < bv ? r : best;
  });
  const tiered = rules.length > 1;
  const parts: string[] = [];
  const inV = toCny(rule.input_price_micro, rule);
  const outV = toCny(rule.output_price_micro, rule);
  if (inV != null) parts.push(`${trim(inV / MICRO)}`);
  if (outV != null) parts.push(`${trim(outV / MICRO)}`);
  const title: string[] = [];
  if (rule.cache_hit_input_micro != null) title.push(`缓存命中 ${trim(toCny(rule.cache_hit_input_micro, rule)! / MICRO)}`);
  const batchIn = rule.batch_input_micro ?? (mode === 'batch' ? rule.input_price_micro : null);
  const batchOut = rule.batch_output_micro ?? (mode === 'batch' ? rule.output_price_micro : null);
  if (batchIn != null) title.push(`Batch 输入 ${trim(toCny(batchIn, rule)! / MICRO)}`);
  if (batchOut != null) title.push(`Batch 输出 ${trim(toCny(batchOut, rule)! / MICRO)}`);
  if (rule.peak_multiplier_micro != null) title.push(`高峰 ${trim(rule.peak_multiplier_micro / MICRO)}×`);
  if (rule.offpeak_multiplier_micro != null) title.push(`闲时 ${trim(rule.offpeak_multiplier_micro / MICRO)}×`);
  if (rule.free_quota_desc) title.push(rule.free_quota_desc);
  if (tiered) title.push(`共 ${rules.length} 档，此处为最低档`);
  const text = parts.length ? `${parts.join(' / ')}${tiered ? ' 起' : ''}` : rule.free_quota_desc ?? '—';
  return { text, title: title.join('；') };
}

function trim(v: number): string {
  return v.toFixed(4).replace(/\.?0+$/, (m) => (m.includes('.') ? '' : m));
}
