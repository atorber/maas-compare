import type { SeedChangeEvent } from '../src/db/seed';

/**
 * 变更事件的身份，供两处去重使用：
 *   * git 推导事件之间 —— eventIdentity（精确）；
 *   * 人工记录与 git 推导事件之间 —— eventMergeKey（按天合并同一次变动）。
 *
 * 归属主体取「最具体的那一个键」：
 *   * 报价级事件 → offer；
 *   * 套餐 / 预留套餐事件 → token_plan / reserved_plan（_key 全局唯一，附带的 offer / 供应商只是范围说明）；
 *   * 供应商级事件 → provider_org。
 * provider_org 只在没有更具体主体时才参与：人工记录的报价级事件会顺带写 provider_org，而 git 推导的同一事件不带，
 * 若两者都计入身份，同一事件会在「人工 vs 推导」之间被判成不同事件。
 */

/**
 * 精确身份 = 主体 + 规则 + 字段 + 旧值 + 新值 + 精确到秒的发生时间。
 *
 * 用于 git 推导事件之间的去重。旧实现只按「日期」去重，会把同一天里两条不同的事件吞掉（REVIEW F10：
 * 腾讯通用与 Hy 系列四组同名档位的新增，23 条变 19 条）；只按「字段 + 新值」去重，则会吞掉同日反复调价。
 */
export function eventIdentity(e: SeedChangeEvent): string {
  return [eventSubject(e), e.rule ?? '', e.field_changed, e.old_value ?? '', e.new_value ?? '', e.detected_at].join('|');
}

/**
 * 合并键 = 主体 + 规则 + 字段 + 旧值 + 新值 + 发生日期（不含时分秒）。
 *
 * 用于「人工记录 vs git 推导」的合并：同一主体在同一字段上、同一天、同一组旧值 → 新值，
 * 视为同一次变动的两种记录（人工/采集器写入 history 文件的那条，与 seed.json 提交推导出的那条）。
 *   * 不带旧值 → 同一天里「A→B」和「C→B」会被合并，丢掉一条；
 *   * 带精确时间 → 采集器记录的检测时间与提交时间相差几秒到几分钟，同一次调价会在日志里出现两次。
 * 同一天内的反复调价（A→B、B→A、A→B）旧值不同，不会被这个键合并。
 */
export function eventMergeKey(e: SeedChangeEvent): string {
  return [eventSubject(e), e.rule ?? '', e.field_changed, e.old_value ?? '', e.new_value ?? '', e.detected_at.slice(0, 10)].join('|');
}

function eventSubject(e: SeedChangeEvent): string {
  return e.offer ?? e.token_plan ?? e.reserved_plan ?? e.provider_org ?? '';
}
