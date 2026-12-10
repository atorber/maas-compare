# 供应商取数指南：腾讯 TokenHub

- **provider_org**: `org:tencent`
- **source**: `src:tencent-pricing`（模型价格，已启用 `tencent_pricing`）
- **自动采集状态**: 已启用 `src:tencent-pricing`（采集广州地域语言模型按量主表，含峰谷/阶梯/多调用 ID）及 Token Plan 自动刷新（`scripts/tencent-token-plans.ts` → upsert `data/seed.json` 的 `token_plans`）；模型列表仅作元数据核对，不接入 `collect`
- **最近核验日期**: `2026-12-07`

## 数据源总览

| 数据类型 | URL | 抓取方式 | 是否接入 Worker | 备注 |
| --- | --- | --- | --- | --- |
| 模型价格 | https://cloud.tencent.com/document/product/1823/130055 | HTTP GET（`tencent_pricing`） | 是（`src:tencent-pricing`） | 仅取广州地域 `按 Token 计费（后付费）` 首张表；无 `<th>` |
| 模型列表 | https://cloud.tencent.com/document/product/1823/130051 | HTTP GET（HTML 表） | 否（不可作价格源） | 7 张表，核对 `model（调用参数）` 与规格 |
| Token Plan 个人版 | https://cloud.tencent.com/document/product/1823/130060 | HTTP GET（HTML 表） | 是（`scripts/tencent-token-plans.ts`） | 通用 / Hy 双系列各 4 档，upsert `data/seed.json` 的 `token_plans` |
| Token Plan 企业版概述 | https://cloud.tencent.com/document/product/1823/131172 | HTTP GET（入口页） | 否 | 不含价格，须跟踪下方两篇子文档 |
| Token Plan 企业版专业套餐 | https://cloud.tencent.com/document/product/1823/130659 | HTTP GET（HTML 表） | 是（`scripts/tencent-token-plans.ts`） | 月度积分池，最低 5 万积分 / 500 元/月 |
| Token Plan 企业版轻享套餐 | https://cloud.tencent.com/document/product/1823/131173 | HTTP GET（HTML 表） | 是（`scripts/tencent-token-plans.ts`） | 月度 Token 池（仅 `auto`），分地域定价 |

## Token Plan（个人版 / 企业版）

2026-12-07 实测：[个人版套餐概览](https://cloud.tencent.com/document/product/1823/130060)与[企业版概述](https://cloud.tencent.com/document/product/1823/131172)（及其链接的[企业版专业套餐](https://cloud.tencent.com/document/product/1823/130659)、[企业版轻享套餐](https://cloud.tencent.com/document/product/1823/131173)）均通过普通 HTTP GET 返回 200，表格直接在初始 HTML 中（全页无 `<th>`，首行为 `<td>` 表头），无需登录、API Key 或浏览器渲染；[robots.txt](https://cloud.tencent.com/robots.txt) 本次未禁止上述 `/document/product/1823/*` 路径，每次抓取前重新确认。

1. **个人版（`130060`）**：以 `<h1>Token Plan 个人版套餐概览</h1>` 校验页面；标题 `id` 为随机 UUID，须按标题文本逐级定位，不要取页面首张表（首张表为「套餐对比速览」，末尾还有支持工具、有效期与配额表）。页面含**两个独立系列**，各自下设 `H3: 套餐详情`（表头：`套餐`、`用量限制`、`价格`、`适用场景`）与 `H3: 可用模型`：
   - `H2: 通用 Token Plan 套餐`（实测 4 档）：体验套餐（Lite）`39 元/月` / `780 积分`、基础套餐（Standard）`99 元/月` / `1980 积分`、进阶套餐（Pro）`299 元/月` / `5980 积分`、专业套餐（Max）`599 元/月` / `11980 积分`；可用模型表含 22 项（含 `Auto` / `tc-code-latest`、部分多 ID 单元格与下线日期说明）。
   - `H2: Hy Token Plan 套餐`（实测 4 档）：体验套餐（Lite）`28 元/月` / `560 积分`、基础套餐（Standard）`78 元/月` / `1560 积分`、进阶套餐（Pro）`238 元/月` / `4760 积分`、专业套餐（Max）`468 元/月` / `9360 积分`；可用模型表仅含 4 个混元模型。
   - 注意：两个系列档位名相同但价格、积分和模型池不同，必须带系列名区分；不要把适用场景里的“约 70 轮 / 约 200 轮问答”当作固定额度。
2. **企业版（`131172` → `130659` / `131173`）**：`131172`（`<h1>Token Plan 企业版概述</h1>`）仅含产品优势与两类产品对比，**不含价格**，必须跟进其链接的两篇子文档取数：
   - [企业版专业套餐](https://cloud.tencent.com/document/product/1823/130659)（`<h1>Token Plan 企业版专业套餐</h1>`）：在 `H2: 套餐详情` → `H3: 套餐规格与定价`（表头：`层级`、`说明`）取起步规格与刊例价——按月自定义购买积分池，单次最低 `5 万积分`，刊例价 `500 元/月`。同页 `可用模型` 与 `积分抵扣价` 均含 `广州` / `新加坡` 双地域 Tab 表（积分抵扣价为两行表头，含 `rowspan="2"` 与 `<td rowspan="0" colspan="0">` 占位，且 DeepSeek 分 `空闲时段` / `高峰时段`），国内口径仅取广州表；下方 `H2: 限时优惠活动` 表的优惠抵扣价不能覆盖常规抵扣价。
   - [企业版轻享套餐](https://cloud.tencent.com/document/product/1823/131173)（`<h1>Token Plan 企业版轻享套餐</h1>`）：在 `H2: 套餐详情`（表头：`配置项`、`说明`）取起步规格与刊例价——按月自定义购买 Token 池，单次最低 `5,000 万 tokens`，仅支持 `Auto 智能路由模型`（`auto`）；`刊例价` 单元格内按地域分行给出 **广州 `100 元/月`**、**新加坡 `130 元/月`**，须拆分地域，不得混用。
3. **口径与入库边界**：固定订阅月费属于订阅口径，金额以十进制乘 `1,000,000` 转整数微单位，积分与 Token 池保持各自原始单位，**不能写入模型的 `input_price_micro` 等按量单价**；个人版与企业版积分抵扣规则不同，也不能将积分折算为统一 Token 单价。上述页面由 `scripts/tencent-token-plans.ts` 独立采集并 upsert 进 `data/seed.json` 的 `token_plans`（供 `/tokenplan/` 展示），**不能启用为 Worker 按量价格源**。

## 模型列表（模型元数据，不含价格）

2026-12-06 实测：[官方模型列表](https://cloud.tencent.com/document/product/1823/130051)普通 HTTP GET 返回 200，全部 7 张表直接在初始 HTML 中，无需登录、API Key 或浏览器渲染；[robots.txt](https://cloud.tencent.com/robots.txt) 本次未禁止 `/document/product/1823/130051` 与 `/document/product/1823/130055`，每次抓取前重新确认。

1. **页面校验与章节定位**：以正文 `<h1>模型列表</h1>` 校验页面；全页表格**无 `<th>`**，首行均为 `<td>` 表头。标题 `id` 多为随机 UUID，应按标题文本区分章节，不依赖 `id` 或全页表号：
   - `语言模型`（实测 37 行）：`模型名称`、`model（调用参数）`、`能力支持`、`上下文窗口（Token）`、`最大输入（Token）`、`最大输出（Token）`；
   - `视觉模型` 下 `图像生成`（21 行）、`视频生成`（50 行）、`3D 生成`（35 行）：`模型名称`、`model（调用参数）`、`模型介绍`、`任务类型`、`默认并发数`；
   - `语音模型`（21 行）：首列为带 `rowspan` 的 `模型类型`（续行含 `rowspan="0" colspan="0"` 占位 `<td>`），其余列为 `模型名称`、`model（调用参数）`、`模型介绍`、`默认并发数`；
   - `多模态理解模型`（4 行）：`模型名称`、`model（调用参数）`、`模型介绍`、`上下文窗口（Token）`、`最大输入（Token）`、`最大输出（Token）`；
   - `向量模型`（4 行）：`模型名称`、`model（调用参数）`、`模型介绍`、`输出维度`、`上下文窗口（Token）`。
2. **字段解析与边界**：
   - 以 `model（调用参数）` 作为腾讯云 `provider_model_id`，不用展示名代替。语言模型表中部分单元格以空白并列多个调用 ID（如 `hy-mt3-pro hy-mt2-pro`、`deepseek-v4-pro-202606 deepseek/deepseek-v4-pro-0813 deepseek/deepseek-v4-pro`），需按空白拆分并区分主 ID 与别名，不能整串拼接。
   - 展示名可能含下线提示（如 `Hy4 preview（2026-12-07下线）`），需单独记录状态而非直接丢弃；缺失值 `-` 记为 `null`（如 `MiniMax-M3` 最大输出为 `-`）。`k` / `M` 换算为整数 Token，不把 `输出维度` 或 `默认并发数` 当作 Token 上限。
   - 本页仅用于核对接入点 ID、能力与窗口规格，不含价格，**不能作为 Worker 价格源启用**。

## 模型价格

2026-12-06 实测：[官方模型价格](https://cloud.tencent.com/document/product/1823/130055)普通 HTTP GET 返回 200，全页共 33 张表（同样无 `<th>`，首行为 `<td>` 表头），以 `<h1>模型价格</h1>` 校验页面；抓取前重新确认 `robots.txt`。

- **主表定位与地域 Tab 区分**：在 `在线推理场景` → `语言模型` → `按 Token 计费（后付费）` 下紧邻两张结构相同的 9 列表，分别对应页面顶部 `广州` / `新加坡` 地域 Tab（实测各 46 行，模型集合不同，如新加坡表不含 `Hy-Role`）。国内比价站**只取广州地域表（首张表，`table_index: 0`）**，不得混入新加坡表。预期表头（归一化空白后）：`模型名称`、`model（调用参数）`、`条件（token）`、`峰谷计费`、`推理输入（元/百万 tokens）`、`推理输出（元/百万 tokens）`、`缓存命中（元/百万 tokens）`、`缓存写入-5min（元/百万 tokens）`、`缓存写入-1h（元/百万 tokens）`。
- **合并单元格、峰谷与阶梯**：
  - 合并行在续行使用空的 `<td rowspan="0" colspan="0">` 占位，解析时向下继承 `模型名称` 与 `model（调用参数）`（`model_carry: true`），严禁跨模型串价。
  - DeepSeek 模型厂商直供及部分托管模型分 `空闲时段` / `高峰时段` 两行（如 `deepseek-v4-pro-0813` 空闲 4.5/13.5/0.15、高峰 9/27/0.3）；按量比价基准取 `高峰时段`，跳过 `空闲时段` 行，峰谷折扣另记 `peak_offpeak` 规则。
  - 价格单位已为 `元/百万 tokens`，直接乘 `1,000,000` 转整数微单位，`-` 记 `null`。部分模型存在输入长度阶梯（如 `MiniMax-M3` 的 `输入长度（0, 512k]` 与 `输入长度 512k+`）及 `缓存写入-5min` / `缓存写入-1h`（如 Kimi K3.1 Pro 等），以及同单元格多调用 ID。
- **非按量表隔离与 Worker 现状**：
  - 同页的 `TPM 预留（预付费）`（`元/kTPM/月`）、`模型单元（预付费）`、`AICC 模型服务`、`批量推理场景`（同样有双地域 Tab 且无 `model` 列）、`多模态理解模型`（4 行，无 `model` 列）、`向量模型`（含文本/图片/视频子项，无 `model` 列）以及按张/按秒/按积分/按千次计费的视觉、语音、联网搜索与多媒体工具表，均不得混入语言模型按量单价。
  - `data/worker/sources.json` 已启用 `src:tencent-pricing`（`tencent_pricing` 适配器），自动采集广州地域语言模型按量主表，支持 `on_demand`、`peak_offpeak`（跳过 `空闲时段`，保留 `高峰时段`）、`tiered`（如 `MiniMax-M3` `输入长度（0, 512k]` / `输入长度 512k+`）以及空白分隔的多调用 ID 单元格；5min / 1h 双缓存写入字段及多模态理解/向量/批量/TPM 预留条目仍不混入按量单价。

## 已知边界与注意事项

- 腾讯云文档全页表格均无 `<th>`，按量主表通过 `tencent_pricing` 按章节定位提取广州首张表。
- 地域 Tab 在 HTML 中并列输出两张表，国内口径固定只取广州（首张表）。
- 5min / 1h 双 TTL 缓存写入价与非按量表不纳入 `pricing_rules` 按量采集；Token Plan 个人版与企业版通过 `scripts/tencent-token-plans.ts` 独立刷新 `data/seed.json` 的 `token_plans`。
