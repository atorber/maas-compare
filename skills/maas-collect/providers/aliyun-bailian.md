# 供应商取数指南：阿里云百炼

- **provider_org**: `org:aliyun-bailian`
- **source**: `src:aliyun-pricing`
- **自动采集状态**: 已启用（`html_table`，含阶梯 `tier_column` 与指定多表 `table_indices`）
- **最近核验日期**: `2026-12-06`（基于 `data/worker/sources.json` 定时采集配置）

## 数据源总览

| 数据类型 | URL | 抓取方式 | 是否接入 Worker | 备注 |
| --- | --- | --- | --- | --- |
| 模型价格 | https://help.aliyun.com/zh/model-studio/model-pricing | HTTP GET（`html_table`） | 是（`src:aliyun-pricing`） | 取表 `[0, 8, 79, 87]`，支持阶梯列 |
| 模型列表 | — | — | 否 | 待核验建档 |
| Token Plan | — | — | 否 | 待核验建档 |

## 模型价格

- **抓取配置**（`data/worker/sources.json`）：
  - `adapter`: `html_table`
  - `url`: `https://help.aliyun.com/zh/model-studio/model-pricing`
  - `table_indices`: `[0, 8, 79, 87]`（仅选取通义 Max/Plus、DeepSeek、Kimi 国内价等目标表）
  - `tier_column`: `["单次请求的输入 Token"]`（解析输入长度阶梯，匹配 `billing_mode: "tiered"` + `tier_min_tokens`）
  - `model_strip`: `" .*$"`（去除模型 ID 后附加说明）
  - `skip_rows_where`: `{ "column": "模型 ID", "contains": "模型 ID" }`（跳过重复表头行）
  - 列映射 `columns`：
    - `model`: `["模型 ID", "模型名称"]`
    - `input_price_micro`: `["输入单价"]`
    - `output_price_micro`: `["输出单价"]`
- **单位换算**：页面价格单位为 `元/百万 tokens`，由 Worker 自动乘 `1,000,000` 转为整数微单位。

## 模型列表（元数据，不含价格）

- 待核验建档。

## Token Plan / 订阅套餐

- 待核验建档。

## 已知边界与注意事项

- 依赖 `table_indices: [0, 8, 79, 87]` 定位表格，若百炼文档页增删前置表格会导致表号偏移、触发熔断或匹配异常，需重新核对表号。
- 阶梯报价需按 `tier_min_tokens` 分档匹配，不可覆盖同 offer 下不同档位。
