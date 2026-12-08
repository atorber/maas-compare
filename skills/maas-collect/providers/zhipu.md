# 供应商取数指南：智谱 BigModel

- **provider_org**: `org:zhipu`
- **source**: `src:zhipu-pricing`
- **自动采集状态**: 已启用（`html_table`）
- **最近核验日期**: `2026-12-08`（实测抓取定价页，并用仓库内 `extractFacts` 对保存的页面做只读解析核验）

## 数据源总览

| 数据类型 | URL | 抓取方式 | 是否接入 Worker | 备注 |
| --- | --- | --- | --- | --- |
| 模型价格 | https://docs.bigmodel.cn/cn/guide/start/pricing | HTTP GET（`html_table`，服务端直出 HTML） | 是（`src:zhipu-pricing`） | 定时采集已启用；覆盖按 Token 计价的 5 张表 |
| Batch 价格 | 同上（「计费常见问题」） | 人工读取 | 否 | 页面口径为标准调用价的 5 折，`batch` 规则人工维护 |
| 模型列表 | 同上「上下文」「输入模态」列；https://docs.bigmodel.cn/cn/guide/start/model-overview | HTTP GET（仅元数据） | 否（不可作价格源） | 定价页只提供上下文长度与输入模态 |
| Token Plan / 订阅套餐 | — | — | 否 | 定价页无套餐口径，待另行核验建档 |

## 页面校验

- HTTP 200；`<title>` 为「API 定价 - 智谱AI开放文档」，正文 `<h1>` 为「API 定价」。
- 正文表格直接写在返回的 HTML 中（全页 14 个 `<table>`，无 `__NEXT_DATA__` 等前端注水标记），**不需要** `render: true`。
- `robots.txt`（https://docs.bigmodel.cn/robots.txt）：`User-agent: *` 仅禁止 `/cdn-cgi/` 与 `/_next/`，定价页路径允许抓取。
- 页面章节自上而下：`计费基本概念` → `最新模型` → `模型推理`（`文本模型` / `视觉理解` / `多模态生成` / `语音模型` / `向量模型` / `其他模型`）→ `搜索工具服务` → `知识库服务`（`功能计费` / `容量扩容`）→ `计费常见问题`。

## 模型价格

### 表格定位

按章节定位，不依赖全页表号。页面只有 5 张表是按 Token 计价，表头完全相同（「最新模型」多一列「输入模态」）：

| 章节 | 数据行 | 内容 | Worker 处理 |
| --- | --- | --- | --- |
| 最新模型 | 4 | GLM-5.4、GLM-5.3、GLM-5.3-Flash、GLM-5.3-FlashX | 解析 |
| 模型推理 › 文本模型（前一张） | 8 | GLM-5.3-FlashX-Legal、GLM-5.2、GLM-5.1、GLM-5-Turbo、GLM-5 | 解析 |
| 模型推理 › 文本模型（后一张） | 19 | GLM-4.7 至 GLM-Z1-Flash（历史模型） | 解析 |
| 模型推理 › 视觉理解（前一张） | 3 | GLM-OCR、GLM-5V-Turbo | 解析 |
| 模型推理 › 视觉理解（后一张） | 11 | GLM-4.6V 至 GLM-4.1V-Thinking-Flash | 解析 |
| 多模态生成（2 张） | — | 图像 / 视频生成，按次计价（元/次） | 表头不含价格别名，自动跳过 |
| 语音模型（2 张） | — | 元/万字符、元/次、元/分钟；ASR 为元/百万 Tokens | 同上，跳过 |
| 向量模型、其他模型 | — | 只有「单价」一列 | 同上，跳过 |
| 搜索工具服务、知识库服务（3 张） | — | 元/次、元/页、元/GB/小时 | 无「模型名称」列或无价格别名，跳过 |

合计 45 个数据行 × 3 个价格字段 = **135 条事实**（34 个模型）。若 `npm run collect` 输出的事实数明显偏离 135，先对照本表检查页面是否改版。

### 表头映射

`data/worker/sources.json` 中 `src:zhipu-pricing` 的配置：

| 字段 | 别名（`columns`） | 页面实际表头 |
| --- | --- | --- |
| `model` | `模型名称` | 模型名称 |
| `input_price_micro` | `输入单价` | 输入单价（元/百万 Tokens） |
| `output_price_micro` | `输出单价` | 输出单价（元/百万 Tokens） |
| `cache_hit_input_micro` | `缓存命中` | 缓存命中（元/百万 Tokens） |

别名按「去空白后包含」匹配。未映射的列：`上下文`（上下文长度或阶梯条件）、`缓存存储（元/百万 Tokens/小时）`（当前为限时免费）、`输入模态`（仅「最新模型」表有）。

### 单位与特殊单元格

- 页面除特别说明外统一按 `元/百万 Tokens` 展示，Worker 自动乘 `1,000,000`（`8` → `8000000`，`0.57` → `570000`）。
- 「免费」记为 `0`（如 GLM-4.7-Flash、GLM-4-Flash-250414、GLM-4.6V-Flash）。
- 「不支持」记为 `null`，前端显示「未核实」（如 GLM-4-AirX、GLM-Z1-Air 的缓存命中价）。
- 「限时免费」目前只出现在未映射的「缓存存储」列，不产生事实。它结尾也是「免费」，如果以后出现在已映射的价格列，Worker 会记为 `0`；这是阶段性促销价，需人工复核后再决定是否保留。
- 单元格有内容却解析不出数字时，整个来源熔断、不写入任何数据。本次核验解析失败数为 0。

### 同一模型多行（阶梯价）

- 页面把阶梯条件写在「上下文」列，同一模型占多行：
  - 按输入长度分两档：GLM-5.1、GLM-5-Turbo、GLM-5、GLM-5V-Turbo（「输入长度 [0, 32K)」与「输入长度 ≥32K」）。
  - 按输入与输出长度分三档：GLM-4.7、GLM-4.5-Air（如「输入 [0, 32K)，输出 ≥0.2K」）。
  - 按输入长度分档：GLM-4.6V、GLM-4.6V-FlashX、GLM-4.5V。
- 当前配置未设置 `tier_column`，每行事实都不带阶梯范围。入库时按「模型 + 字段 + 计费模式」去重，**第一行（最低档）生效**：GLM-5.1 取 `6000000 / 24000000`，GLM-4.7 取 `2000000 / 8000000`。
- 要完整采集阶梯价，需先在 `data/seed.json` 为对应报价建立 `billing_mode: "tiered"` 的规则，再评估为来源增加 `tier_column: ["上下文"]`。「输入 [0, 32K)，输出 [0, 0.2K)」这类二维条件现有阶梯解析无法表达，不要直接启用。

### 模型匹配与入库范围

- 事实按「模型名称」原文转小写后，精确匹配 `offers.provider_model_id`；只更新 `status` 为 `active` 的报价下 `billing_mode` 为 `on_demand` 的规则。
- 页面列出但 `data/seed.json` 未建报价的模型（如 GLM-5.3、GLM-5.3-FlashX、GLM-5.2）只计入事实数，不写价格。新增报价时 `provider_model_id` 必须与页面「模型名称」逐字一致。
- `offer:zhipu-glm54-flash`（`glm-5.4-flash`）已标记为 `deprecated`，页面也不再列出该模型，不会被更新。
- `2026-12-08` 实测页面价格与现有规则一致：

| 页面模型 | 输入（元/百万 Tokens） | 输出 | 缓存命中 | 对应规则 |
| --- | --- | --- | --- | --- |
| GLM-5.4 | 8 | 28 | 2 | `rule:zhipu-glm54-ondemand` |
| GLM-5.3-Flash | 0.8 | 2.8 | 0.23 | `rule:zhipu-glm53flash-ondemand` |

### Batch 口径

- 按 Token 计价的 5 张表不含 Batch 列。页面「计费常见问题」写明：支持 Batch API 的模型按对应标准调用价格的 **5 折**计费，支持范围见 https://docs.bigmodel.cn/cn/guide/tools/batch 。
- `rule:zhipu-glm54-batch`（`4000000 / 14000000`）即按此口径人工维护，`verified_by` 为 `manual`。本来源不会自动刷新 `batch` 规则。

## 模型列表（元数据，不含价格）

- 「上下文」列取值有 `1M`、`200K`、`128K`、`32K`、`8K`、`4K`，`—` 表示页面未给出。写成「输入长度 […]」的是阶梯条件，不是上下文长度，需到模型详情页确认。
- 「输入模态」列只有「最新模型」表提供，取值如「图片、视频、文件、文本」「文本」。
- 页面保留历史模型价格，**有价格不代表模型仍可调用**。是否在售、能力与限流以官方模型概览（https://docs.bigmodel.cn/cn/guide/start/model-overview ）及各模型详情页为准，核验后再建档。

## Token Plan / 订阅套餐

- 本定价页不含订阅套餐口径：全文没有「套餐」「资源包」「订阅」「Plan」等字样，也没有月费或 Token 包价格。
- 待核验建档。找到官方套餐页后，参照 [providers/baidu-qianfan.md](baidu-qianfan.md) 单独建档；月费与额度属于订阅口径，不得写入 `input_price_micro` 等按量字段。

## 已知边界与注意事项

- 页面同时展示在售模型与历史模型的价格，采集前先确认报价状态，避免为已下线模型新建报价。
- 缓存存储「限时免费」是阶段性政策，页面尚未公布免费期结束后的价格；该列未映射，其变化不影响现有采集。
- 只要表头别名不变，章节拆分调整不影响解析。表头改名（如「输入单价」改为「输入价格」）时，事实数会低于 `min_facts`（当前为 4），来源被标记为 `stale`；此时先更新本文件，再同步修改 `data/worker/sources.json` 的别名。
- `data/seed.json` 中 `src:zhipu-pricing` 的 `url` 仍是控制台定价页 `https://open.bigmodel.cn/pricing`，与 Worker 实际抓取的文档页不同。如需在站点来源链接中展示文档页，可同步修改该字段。
- 只读核验方法（不连数据库、不改 `data/`）：把定价页 HTML 保存到本地，读取 `data/worker/sources.json` 中该来源的配置，调用 `src/db/worker.ts` 的 `extractFacts(cfg, html)`，应得到 `facts = 135`、解析失败数为 0。
