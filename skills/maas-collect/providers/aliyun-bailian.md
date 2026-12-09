# 供应商取数指南：阿里云百炼

- **provider_org**: `org:aliyun-bailian`
- **source**: `src:aliyun-pricing`
- **自动采集状态**: 价格已启用（`html_table`，含阶梯 `tier_column` 与指定多表 `table_indices`）；模型列表仅人工核验，不接入 Worker
- **最近核验日期**: `2026-12-09`（价格基于 `data/worker/sources.json` 定时采集；模型列表按本页实测）

## 数据源总览

| 数据类型 | URL | 抓取方式 | 是否接入 Worker | 备注 |
| --- | --- | --- | --- | --- |
| 模型价格 | https://help.aliyun.com/zh/model-studio/model-pricing | HTTP GET（`html_table`） | 是（`src:aliyun-pricing`） | 取表 `[0, 8, 79, 87]`，支持阶梯列 |
| 模型列表 | https://docs.bailian.console.aliyun.com/zh/model-studio/models | HTTP GET（`.md` 版本，解析 `<Card>`） | 否（`src:aliyun-model-catalog`，仅人工核验） | 仅核对在售模型 ID、别名、所属模态分组；不提供价格 |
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

[官方「选择模型」页](https://docs.bailian.console.aliyun.com/zh/model-studio/models) 是 Next.js/RSC 文档站：HTML 正文没有 `<table>`（模型信息在客户端脚本里），但同路径加 `.md` 后缀可直接得到干净的 Markdown **（2026-12-09 实测 HTTP 200）**。抓取前仍先检查 [robots.txt](https://docs.bailian.console.aliyun.com/robots.txt)（当前 `User-agent: *` 无 Disallow）。若 `.md` 返回 404 或正文只剩脚本/样式，则改用 Playwright 渲染原页，不要去 HTML 里硬解析 RSC 数据块。

1. **取 `.md` 版本**：`https://docs.bailian.console.aliyun.com/zh/model-studio/models.md`，正文是纯文本 + `<CardGroup>` / `<Card>` 组件，没有表格。前 100 多行是站点注入的 AI 助手脚本/样式，跳过从 `\# 选择模型` 标题之后的正文。
2. **按模态分组取标题**：`##` 为大类（文本 / 视觉 / 语音 / 向量 / 全模态 / 查看所有模型），`###` 为子类（文本生成、视觉理解、决策模型、图像与视频生成、3D 模型生成、世界模型、语音识别、语音合成、音频理解、音频打标、音频生成、语音转语音、向量与重排序）。实测 6 个大类、13 个子类、48 个 `<Card>`（43 个不同 `title`）。「查看所有模型」只是前往控制台模型广场的链接，不作为模型条目。
3. **逐 `<Card>` 解析**：形如 `<Card title="qwen3.7-plus" icon="…" href="…">性能、速度与成本均衡</Card>`。`title` 是展示名，也通常是 API 调用用的 `provider_model_id`（如 `qwen4-max`、`deepseek-v4-pro-0813`、`glm-5.4`）；标签内一行短描述是能力备注，不写进价格或上下文字段。`href` 两种形态都要保留：站内文档相对路径（如 `/zh/model-studio/qwen4-max`）和控制台模型广场详情链接（如 `https://bailian.console.aliyun.com/cn-beijing/model/market/detail/qwen3.7-plus`，含 `%2F` 编码的斜杠）。解析 `href` 末段时先 `decodeURIComponent` 再与 `title` 对照。
4. **别名与重复模型**：同一模型会以原厂名和带供应商前缀的形式各出现一次（如 `kimi/kimi-k3.1-pro` 与 `kimi-k3.1-pro`、`glm-5.4` 与 `ZHIPU/GLM-5.4`），它们指向不同详情链接，是不同接入点，**不要合并**；按 `title` 原文入库，把它们作为同一 canonical model 的别名另行登记。大小写不同的 `title` 也分别保留。
5. **只核元数据，不写价格**：本页只给出模型 ID、别名与所属模态分组；上下文长度、RPM/TPM 限额、计费方式需点进各模型的详情页或「查询模型限流」页核对。缺项和 `-` 记 `null`，不要用 0 或猜测值；本页不要启用为 Worker 价格源（`src:aliyun-model-catalog` 保持 `enabled: false` 或不建配置）。
6. **结构异常熔断**：若 `<Card>` 数量较上次骤降、分组标题消失、或 `title`/`href` 无法解析，先人工核对，不据此判定模型下线；同一 ID 偶发缺席不等于撤档。

## Token Plan / 订阅套餐

- 待核验建档。

## 已知边界与注意事项

- 依赖 `table_indices: [0, 8, 79, 87]` 定位表格，若百炼文档页增删前置表格会导致表号偏移、触发熔断或匹配异常，需重新核对表号。
- 阶梯报价需按 `tier_min_tokens` 分档匹配，不可覆盖同 offer 下不同档位。
