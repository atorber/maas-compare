# 供应商取数指南：DeepSeek

- **provider_org**: `org:deepseek`
- **source**: `src:deepseek-pricing`
- **自动采集状态**: 已启用（`html_table`，转置表 `layout: "columns"`）
- **最近核验日期**: `2026-12-06`（基于 `data/worker/sources.json` 定时采集配置）

## 数据源总览

| 数据类型 | URL | 抓取方式 | 是否接入 Worker | 备注 |
| --- | --- | --- | --- | --- |
| 模型价格 | https://api-docs.deepseek.com/zh-cn/quick_start/pricing | HTTP GET（`html_table`） | 是（`src:deepseek-pricing`） | 转置表，取 `高峰` 行 |
| 模型列表 | — | — | 否 | 待核验建档 |
| Token Plan | — | — | 否 | 待核验建档 |

## 模型价格

- **抓取配置**（`data/worker/sources.json`）：
  - `adapter`: `html_table`
  - `url`: `https://api-docs.deepseek.com/zh-cn/quick_start/pricing`
  - `header_rows`: `1`
  - `layout`: `"columns"`（模型在表头、计费指标在行首的转置表）
  - `row_filter`: `"高峰"`（筛选高峰时段价格行作为按量基准）
  - `model_strip`: `"\\(\\d+\\)$"`（剥离模型名末尾脚注编号）
  - 行字段映射 `row_fields`：
    - `input_price_micro`: `["输入（缓存未命中）"]`
    - `output_price_micro`: `["输出"]`
    - `cache_hit_input_micro`: `["输入（缓存命中）"]`
- **单位换算**：页面价格单位为 `元/百万 tokens`，由 Worker 自动乘 `1,000,000` 转为整数微单位。

## 模型列表（元数据，不含价格）

- 待核验建档。

## Token Plan / 订阅套餐

- 待核验建档。

## 已知边界与注意事项

- 仅提取高峰时段基准价；优惠/空闲时段折扣（`peak_offpeak`）需按 `seed.json` 规则单独核对维护。
