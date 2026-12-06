# 供应商取数指南：共绩算力

- **provider_org**: `org:gongji`
- **source**: `src:gongji-pricing`
- **自动采集状态**: 已启用（`html_table`）
- **最近核验日期**: `2026-12-06`（基于 `data/worker/sources.json` 定时采集配置）

## 数据源总览

| 数据类型 | URL | 抓取方式 | 是否接入 Worker | 备注 |
| --- | --- | --- | --- | --- |
| 模型价格 | https://www.gongjiyun.com/price | HTTP GET（`html_table`） | 是（`src:gongji-pricing`） | 静态 `<th>` 表，定时采集已启用 |
| 模型列表 | — | — | 否 | 待核验建档 |
| Token Plan | — | — | 否 | 待核验建档 |

## 模型价格

- **抓取配置**（`data/worker/sources.json`）：
  - `adapter`: `html_table`
  - `url`: `https://www.gongjiyun.com/price`
  - 列映射 `columns`：
    - `model`: `["模型名称"]`
    - `input_price_micro`: `["输入"]`
    - `output_price_micro`: `["输出"]`
    - `cache_hit_input_micro`: `["输入缓存"]`
- **单位换算**：页面价格单位为 `元/百万 tokens`，由 Worker 自动乘 `1,000,000` 转为整数微单位。

## 模型列表（元数据，不含价格）

- 待核验建档。

## Token Plan / 订阅套餐

- 待核验建档。

## 已知边界与注意事项

- 页面部分模型未公布缓存命中价时，对应字段记为 `null`。
