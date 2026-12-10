# 供应商取数指南：阿里云百炼

- **provider_org**: `org:aliyun-bailian`
- **source**: `src:aliyun-pricing`
- **自动采集状态**: 价格已启用（`html_table`，含阶梯 `tier_column` 与指定多表 `table_indices`）；模型列表、Token Plan 仅人工核验，不接入 Worker
- **最近核验日期**: `2026-12-09`（价格基于 `data/worker/sources.json` 定时采集；模型列表与 Token Plan 按本页实测）

## 数据源总览

| 数据类型 | URL | 抓取方式 | 是否接入 Worker | 备注 |
| --- | --- | --- | --- | --- |
| 模型价格 | https://help.aliyun.com/zh/model-studio/model-pricing | HTTP GET（`html_table`） | 是（`src:aliyun-pricing`） | 取表 `[0, 8, 79, 87]`，支持阶梯列 |
| 模型列表 | https://docs.bailian.console.aliyun.com/zh/model-studio/models | HTTP GET（`.md` 版本，解析 `<Card>`） | 否（`src:aliyun-model-catalog`，仅人工核验） | 仅核对在售模型 ID、别名、所属模态分组；不提供价格 |
| Token Plan 个人版 | https://docs.bailian.console.aliyun.com/zh/model-studio/token-plan-personal-overview | HTTP GET（`.md` 版本，解析内联 `<table>`） | 否（`src:aliyun-token-plan-personal`，仅人工核验） | 4 档套餐定价与 Credits、新用户限时价、用量包、夜间折扣、支持模型 |
| Token Plan 团队版 | https://docs.bailian.console.aliyun.com/zh/model-studio/token-plan-team-overview | HTTP GET（`.md` 版本，解析内联 `<table>`） | 否（`src:aliyun-token-plan-team`，仅人工核验） | 3 档坐席定价与 Credits、共享用量包、夜间折扣、支持模型 |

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
4. **别名与重复模型**：同一模型会以模型厂商的名称和带供应商前缀的形式各出现一次（如 `kimi/kimi-k3.1-pro` 与 `kimi-k3.1-pro`、`glm-5.4` 与 `ZHIPU/GLM-5.4`），它们指向不同详情链接，是不同接入点，**不要合并**；按 `title` 原文入库，把它们作为同一 canonical model 的别名另行登记。大小写不同的 `title` 也分别保留。
5. **只核元数据，不写价格**：本页只给出模型 ID、别名与所属模态分组；上下文长度、RPM/TPM 限额、计费方式需点进各模型的详情页或「查询模型限流」页核对。缺项和 `-` 记 `null`，不要用 0 或猜测值；本页不要启用为 Worker 价格源（`src:aliyun-model-catalog` 保持 `enabled: false` 或不建配置）。
6. **结构异常熔断**：若 `<Card>` 数量较上次骤降、分组标题消失、或 `title`/`href` 无法解析，先人工核对，不据此判定模型下线；同一 ID 偶发缺席不等于撤档。

## Token Plan / 订阅套餐

与模型列表页同构的 Next.js/RSC 文档站：HTML 正文 3.5MB、有 `<table>` 但那是客户端脚本外壳，**正文表格同样只在 `.md` 版本里**。个人版 `.md` 约 13.7KB、团队版约 15.3KB（2026-12-09 实测均 HTTP 200）。先检查 [robots.txt](https://docs.bailian.console.aliyun.com/robots.txt)（当前 `User-agent: *` 无 Disallow）；抓取时**必须取 `.md` 后缀版本**，不要去解析 HTML 里的 RSC 脚本块。

两页的定价表是**内联原始 HTML `<table>`**（`<colgroup>` + `<thead>` + `<tbody>`），不是 Markdown 管道表格。解析前先把 `<p>`、`</td>`、`</tr>`、`</th>` 替换为分隔符，`<br/>` 换为 `/`，再剥掉其余标签并 `HtmlDecode`，最后压缩空白。表头列是需要保留的关键字段（套餐名/坐席类型、价格、额度、适用场景），逐 `<tr><td>` 对齐取值。

### 个人版（token-plan-personal-overview）

- **取数**：`https://docs.bailian.console.aliyun.com/zh/model-studio/token-plan-personal-overview.md`，章节「套餐档位与定价」（`#tppo-h-pricing`）。只支持华北2（北京）地域。
- **4 档套餐**（表中「定价」行 + 「每月限额」行 + 「并发 Agent」行）：Lite 39 元/月（新用户限时 19.5）、20,000 Credits、1–2 并发；Essential 79 元/月（新用户限时 39.5）、45,000 Credits、2–3 并发；Standard 139 元/月、80,000 Credits、3–4 并发；Pro 312 元/月、200,000 Credits、6–8 并发。（2026-12-09 实测；Pro 曾有降价通知，以页面最新价为准。）
- **新用户限时价**：有效期至 2027-01-01 00:00:00（UTC+8），仅同一用户下全部账号均未购买过个人版时享受；价格标注"以实际页面为准"，抓取时单独记 `promo` 字段，不要覆盖目录价。
- **用量包**：100 元/个/月，每包 20,000 Credits，需先订阅套餐后购买，最多同时持有 5 个，有效期 1 个月、到期作废不退款。这是套餐外的补充额度，作为**独立报价行**建档，不要并入套餐。
- **限时夜间折扣**：每晚 22:00–次日 08:00，qwen3.8-max/flash 享 4 折，deepseek-v4-pro-0813 / v4-flash-0731 / v4.1-flash / v4.1-flash-1017 享 5 折；`decision-model-preview` 限时免费（不消耗 Credits）、`decision-model` 正常消耗。折扣活动可能调整，以页面最新内容为准。
- **支持模型**：章节「支持的模型」按 Tab 分组（千问 / 万相 / DeepSeek / 智谱 AI / HappyHorse / HappyWan / 领域模型），每 Tab 一张内联 `<table>`，列「模型 ID（Model ID）」「模型能力」。`qwen4-max-preview` 已下线，请求路由至 qwen4-max，不要作为独立在售模型入库。
- **订阅规则**：个人版支持包月/包季/包年，暂不支持退订与降配；到期后 API Key 失效、重新购买后恢复。

### 团队版（token-plan-team-overview）

- **取数**：`https://docs.bailian.console.aliyun.com/zh/model-studio/token-plan-team-overview.md`，章节「套餐与定价」→「Token Plan 团队版」（`#tpt01-h-seat-plans`）。同样仅华北2（北京），主账号与 RAM 账号均可订阅，按月购买或连续包月。
- **3 档坐席**（内联 `<table>`，列「坐席类型/价格/额度/适用场景」）：标准坐席 ¥150/坐席/月、25,000 Credits；高级坐席 ¥550/坐席/月、100,000 Credits；尊享坐席 ¥1,298/坐席/月、250,000 Credits。席位=最小订阅单位，一席绑定一成员一 API Key，不可共享、额度不跨席共享。
- **共享用量包**：¥5,000/个、625,000 Credits/个，跨坐席弹性抵扣，有效期 1 个月到期清零，可设单成员上限。作为独立报价行建档。
- **夜间五折**：每晚 22:00–次日 08:00，deepseek-v4-pro-0813 / v4-flash-0731 / v4.1-flash / v4.1-flash-1017 的 Credits 消耗 5 折（注意团队版只有 5 折、无个人版的千问 4 折）。
- **支持模型**：章节「支持的模型」按 Tab 分组（千问 / 万相 / DeepSeek / 月之暗面 / 智谱 AI / MiniMax / HappyHorse / HappyWan / 领域模型），比个人版多 Kimi、MiniMax 等；模型 ID 与能力列同个人版。
- **订阅规则**：可按坐席加购/升级/退订（已有用量消耗的坐席不可退）、续费与自动续费；不支持降配；团队版与个人版可同时持有、各自独立计费。

### 建档与熔断约束

- 这两页只是**订阅套餐（Credits 制）**，不是按 Token 计价的单价表；入库写入 `data/seed.json` 的 `token_plans`（`_key` 用 `plan:` 前缀，关联 `provider_org` 与可选 `offer`，月费 `monthly_fee_micro`、额度 `monthly_points` / `monthly_tokens`；`billing_mode: subscription` 已废弃），不要把 Credits 额度当作 `_micro` 价格字段，也不要用 0 或猜测值填充。
- 只做人工核验、不启用为 Worker 价格源（`src:aliyun-token-plan-personal` / `src:aliyun-token-plan-team` 保持 `enabled: false` 或不建配置）。每条报价带 `source` + `verified_at` + `verified_by: manual`。
- 促销价、夜间折扣、已下线模型、额度调整通知都带时效性：抓取日期与页面生效日期分开记录，价格以页面为准；若表格列错位、档位缺失、价格骤变，先人工核对再更新，不据此自动判定套餐下线。
- 团队版坐席价是"每坐席每月"，个人版是"每账号每月"，两者是不同的 offer，不要合并比较。

## 已知边界与注意事项

- 依赖 `table_indices: [0, 8, 79, 87]` 定位表格，若百炼文档页增删前置表格会导致表号偏移、触发熔断或匹配异常，需重新核对表号。
- 阶梯报价需按 `tier_min_tokens` 分档匹配，不可覆盖同 offer 下不同档位。
