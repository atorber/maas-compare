# 供应商取数指南：硅基流动 SiliconFlow

- **provider_org**: `org:siliconflow`
- **source**: `src:siliconflow-pricing`
- **自动采集状态**: 已启用（`embedded_json`）
- **最近核验日期**: `2026-12-06`（基于 `data/worker/sources.json` 定时采集配置）

## 数据源总览

| 数据类型 | URL | 抓取方式 | 是否接入 Worker | 备注 |
| --- | --- | --- | --- | --- |
| 模型价格 | https://www.siliconflow.cn/pricing | HTTP GET（`embedded_json`） | 是（`src:siliconflow-pricing`） | 过滤 `subType === "chat"` |
| 模型列表 | — | — | 否 | 待核验建档 |
| Token Plan | — | — | 否 | 待核验建档 |

## 模型价格

- **抓取配置**（`data/worker/sources.json`）：
  - `adapter`: `embedded_json`
  - `url`: `https://www.siliconflow.cn/pricing`
  - `list_path`: `"data.models"`
  - `where`: `{ "field": "subType", "equals": "chat" }`（仅保留对话类模型）
  - `fields`: `{ "model": "modelName" }`
  - `spec_fields`: `{ "prompt": "input_price_micro", "completion": "output_price_micro" }`
- **单位换算**：由 Worker 从内嵌 JSON 规格字段读取并转换为整数微单位（`元/百万 tokens × 1,000,000`）。

## 模型列表（元数据，不含价格）

- 待核验建档。

## Token Plan / 订阅套餐

- 待核验建档。

## 已知边界与注意事项

- 仅提取 `subType` 为 `chat` 的条目，未覆盖缓存命中单价与非对话模型。
