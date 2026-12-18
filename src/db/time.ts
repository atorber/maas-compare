/**
 * 价格生效时间窗的统一判定。
 *
 * 之前的实现直接用字符串比较（`valid_to > now`）：
 *   * 只看 valid_to，未来才生效的价格（valid_from=2099）被当成当前价；
 *   * 精度不一致时比较结果出错——valid_to='2026-12-12T10:00:00Z' 与 now='2026-12-12T10:00:00.500Z'
 *     字符串比较认为「未到期」，而按时间实际已经过期。
 *
 * 这里统一解析成毫秒时间戳再比较，边界为「含下界、不含上界」。
 */

/** ISO 8601 → 毫秒时间戳；空值 / 非法值返回 null（调用方决定非法值如何处理）。 */
export function parseInstant(value: string | null | undefined): number | null {
  if (value == null) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * 规则在 now 时刻是否生效：valid_from ≤ now < valid_to，缺失的边界表示不设限。
 * 解析不出来的边界一律视为「不生效」——宁可少展示一条价格，也不要把来历不明的时间当成长期有效。
 */
export function isRuleInEffect(validFrom: string | null | undefined, validTo: string | null | undefined, nowMs: number): boolean {
  if (validFrom != null) {
    const from = parseInstant(validFrom);
    if (from == null || from > nowMs) return false;
  }
  if (validTo != null) {
    const to = parseInstant(validTo);
    if (to == null || to <= nowMs) return false;
  }
  return true;
}