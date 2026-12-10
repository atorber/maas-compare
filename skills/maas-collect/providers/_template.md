# 供应商取数指南：<供应商名称>

- **provider_org**: `org:<slug>`
- **source**: `src:<pricing-source>`
- **自动采集状态**: 未接入 / 已启用（`<adapter>`）
- **最近核验日期**: `YYYY-MM-DD`

## 数据源总览

| 数据类型 | URL | 抓取方式 | 是否接入 Worker | 备注 |
| --- | --- | --- | --- | --- |
| 模型价格 | `<url>` | HTTP GET / `html_table` / `markdown_table` / `embedded_json` | 否 / 是（`src:...`） | |
| 模型列表 | `<url>` | HTTP GET（仅元数据） | 否（不可作价格源） | |
| Token Plan | `<url>` | 独立订阅口径 | 否 | |

## 模型价格

- 核验页面校验（HTTP 状态、`<h1>`、`robots.txt`）。
- 章节 / 表格定位规则与表头映射（不得硬编码全页表号，明确地域、计费模式与单位换算）。
- 特殊行处理（峰谷、阶梯、合并单元格、活动价与原价区分、`null` 规则）。

## 模型列表（元数据，不含价格）

- `provider_model_id` 对应列、多 ID 拆分、能力/上下文/流控字段读取规范。

## Token Plan / 订阅套餐

- 档位结构、月费、积分/Token 池口径与非按量单价隔离约束。

## 已知边界与注意事项

- 熔断风险、页面结构易变点、尚未被现有 Worker 覆盖的字段。
