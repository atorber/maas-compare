# 供应商取数指南：MiniMax

- **provider_org**: `org:minimax`
- **source**: `src:minimax-pricing`
- **自动采集状态**: 已启用（`html_table`）
- **最近核验日期**: `2026-12-06`（基于 `data/worker/sources.json` 定时采集配置）

## 数据源总览

| 数据类型 | URL | 抓取方式 | 是否接入 Worker | 备注 |
| --- | --- | --- | --- | --- |
| 模型价格 | https://platform.minimaxi.com/document/price | HTTP GET（`html_table`） | 是（`src:minimax-pricing`） | 定时采集已启用 |
| 模型列表 | — | — | 否 | 待核验建档 |
| Token Plan | — | — | 否 | 待核验建档 |

## 模型价格

- **抓取配置**（`data/worker/sources.json`）：
  - `adapter`: `html_table`
  - `url`: `https://platform.minimaxi.com/document/price`
  - 列映射 `columns`：
    - `model`: `["模型"]`
    - `input_price_micro`: `["输入价格"]`
    - `output_price_micro`: `["输出价格"]`
    - `cache_hit_input_micro`: `["缓存读取", "缓存命中"]`
- **单位换算**：页面价格单位为 `元/百万 tokens`，由 Worker 自动乘 `1,000,000` 转为整数微单位。

## 模型列表（元数据，不含价格）

- 待核验建档。

## Token Plan / 订阅套餐

- 待核验建档。

## 已知边界与注意事项

- 详细页面章节边界与非文本模型表隔离规范待进一步人工核验补充。
