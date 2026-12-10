# 词元社

把国内大模型 API（MaaS / Token）供应商的公开价格整理成一张可筛选、可排序、可计算的对比表。每个价格数字都带来源链接与最后核实时间；数据以仓库内的 JSON 文件保存，修改并推送后站点自动更新。

> 非官方项目，价格以供应商官方页面为准，不构成采购建议。本站不做 Token 交易、充值、订单、支付、API 代理转发、Key 托管或余额管理。

## 网站功能

| 页面 | 能做什么 |
| --- | --- |
| 词元市场（`/`、`/compare`） | 跨模型查看全部报价，支持搜索、筛选、排序、人民币 / 美元切换，以及勾选 2–4 条报价进入差异对比。 |
| 模型（`/models`、`/models/…`） | 每个模型只列一次，支持按名称、别名或供应商模型 ID 搜索。模型详情按供应商归拢该模型的报价与计费档位，并标注历史报价状态。本站尚未收录任何报价的模型默认不显示，可用「显示无报价模型」开关查看。 |
| 模型排行（`/model-ranking`） | 查看词元所 7 天静态快照的调用次数与 Token 用量 Top 20、趋势和环比，以及按模型汇总的榜单样本份额。快照数据在 `data/model-ranking.json`，转录自页面源码，不是全市场数据，不自动刷新。 |
| 供应商视图（`/providers`） | 左侧按类型（云厂商、模型厂商、聚合平台、运营商、行业厂商、第三方中转）切换供应商，右侧看该供应商的简介、最低输入价、计费方式、接入条件、「支持的模型 × 计费方式」价格表、服务属性与变更记录。每家供应商有独立页面，可直接分享。 |
| 报价详情（`/offers/…`） | 单个报价的全部信息：按计费方式分组的价格卡，每个数字旁标注核实时间与来源链接；SLA 及口径、限流、部署方式、发票、数据留存；价格变更时间线；纠错入口。第三方中转站会显示「非官方渠道」提示。 |
| 场景计算器（`/calculator`） | 选一个使用场景（生产后端、Agent、编程、长上下文、离线批处理、闲时批处理），填入月输入 / 输出 Token 用量、缓存命中率、Batch 占比、高峰时段占比，估算每个候选报价的月成本；再按能力权重（成本 vs 能力可拖动）得到性价比排序。公式和每个分项都展开可见，可复制链接分享。 |
| 变更日志（`/changes`） | 按时间倒序列出价格变动（字段、旧值 → 新值、检测时间、来源、审核状态），可按供应商 / 模型筛选；同时显示各来源的抓取状态；发现数据有误可在此提交纠错。Token Plan / TPM 预留等供应商级套餐的变动也会记录在这里。 |

几个约定：

- 价格统一折算为「元 / 百万 tokens」展示，美元报价按页面标注的汇率折算。
- 未知信息一律显示「未核实」，不会用 0 或默认值顶替。
- 能力分只在当前候选集合内做分位比较；缺数据的维度不计入，并明确列出「哪些字段未核实、未计入」，不把未知当最差。

## 术语

- **供应商**：`organizations` 里的一条记录，指在本站有记录的主体，按类型分为云厂商、模型厂商、聚合平台、运营商、行业厂商、第三方中转。
- **模型厂商**：研发模型的供应商（`type` 为 `model_vendor`）。每个模型只登记在一家模型厂商名下；云厂商不拥有模型，只售卖模型。
- **厂商模型**：某家供应商售卖某个模型的条目，也就是一条**报价**（`offers`，一家供应商 × 一个模型）。同一个模型可以有多家供应商的报价。
- **模型**：`models` 里的一条记录，只描述模型本身（名称、别名、上下文、模态），与供应商无关。

## 数据从哪里来

所有数据都在 `data/` 目录的 JSON 文件里，仓库即数据库：

| 文件 | 内容 |
| --- | --- |
| `data/seed.json` | 唯一事实源：供应商、模型、报价、价格规则、服务属性、Token Plan 套餐、TPM 预留套餐、来源 |
| `data/history/change_events.json` | 价格变更记录 |
| `data/corrections.json` | 待审核的纠错 |
| `data/worker/sources.json` | 自动采集的源配置（默认全部关闭） |
| `data/worker/state.json` | 自动采集的运行状态 |
| `data/model-ranking.json` | 模型排行页的 7 天静态快照（调用次数 / Token 用量 Top 20），转录自词元所页面 |

修改这些文件并推送到 `main`，站点会自动重建发布。也可以在 GitHub 网页上直接编辑文件提交，效果相同。

## 添加一家新供应商

以添加「某某云」为例，按顺序在 `data/seed.json` 中补齐五类对象。所有对象用 `_key` 互相引用（如 `"org:xxx"`、`"offer:xxx"`、`"model:xxx"`、`"src:xxx"`、`"rule:xxx"`），导入时先插入再回填关联。

### 1. 来源 `sources`

每条价格都必须能指回一个来源：

```json
{
  "_key": "src:xxx-pricing",
  "url": "https://www.xxx.com/pricing",
  "publisher": "某某云",
  "source_type": "official_pricing"
}
```

`source_type` 取值：`official_pricing` 官方定价页 / `official_docs` 官方文档 / `vendor_submitted` 供应商提交 / `manual_review` 人工复核。

### 2. 供应商 `organizations`

```json
{
  "_key": "org:xxx",
  "name": "某某云",
  "type": "cloud",
  "official_site": "https://www.xxx.com",
  "notes": "可选备注",
  "parent_group": "所属集团，可选，如 阿里巴巴"
}
```

`type` 取值：`cloud` 云厂商 / `model_vendor` 模型厂商 / `aggregator` 聚合平台 / `telecom` 运营商 / `vertical` 行业厂商 / `third_party_relay` 第三方中转。

模型只登记在模型厂商（`model_vendor`）名下，云厂商只通过 `offers` 售卖模型。云厂商和它的模型厂商通常是同一集团下的两个主体（阿里云百炼 / 通义千问、火山方舟 / 字节跳动豆包、腾讯云 / 腾讯混元、百度千帆 / 百度文心），用 `parent_group` 表示这种归属，仅用于展示。

### 3. 模型 `models`（如果该模型还没有收录）

```json
{
  "_key": "model:xxx-model-1",
  "canonical_id": "xxx-model-1",
  "display_name": "XXX Model 1",
  "owner_org": "org:xxx",
  "context_window": 128000,
  "aliases": ["XXX-M1"]
}
```

`canonical_id` 全局唯一；`aliases` 用于搜索匹配。

`owner_org` 必填，且必须指向 `type` 为 `model_vendor` 的供应商（模型研发方）；指向云厂商或其他类型的供应商时，`npm run db:import` 会报错并拒绝导入。

### 4. 报价 `offers`（一家供应商 × 一个模型 = 一条报价，即「厂商模型」）

```json
{
  "_key": "offer:xxx-model-1",
  "provider_org": "org:xxx",
  "model": "model:xxx-model-1",
  "provider_model_id": "xxx-model-1",
  "deployment": "public_api",
  "direct_connect_cn": 1,
  "invoice_support": 1,
  "data_retention": "不保存",
  "status": "active"
}
```

- `deployment`：`public_api` 公网 API / `private` 私有化 / `hybrid` 混合。
- `direct_connect_cn`、`invoice_support`：`1` 是、`0` 否。
- `status`：`active` 在售 / `deprecated` 已下线 / `stale` 待复核。

### 5. 价格规则 `pricing_rules`（一条报价可以有多种计费方式，各占一行）

```json
{
  "_key": "rule:xxx-model-1-ondemand",
  "offer": "offer:xxx-model-1",
  "billing_mode": "on_demand",
  "input_price_micro": 8000000,
  "output_price_micro": 28000000,
  "cache_hit_input_micro": 2000000,
  "currency": "CNY",
  "fx_rate_micro": 1000000,
  "source": "src:xxx-pricing",
  "verified_at": "2026-12-04T08:00:00Z",
  "verified_by": "manual"
}
```

写价格时的规则：

- **单位是整数微单位**：1 元 = `1000000`。例如 8 元/百万 tokens 写作 `8000000`，0.5 元写作 `500000`。字段名都以 `_micro` 结尾。
- **币种**：`CNY` 时 `fx_rate_micro` 固定 `1000000`；`USD` 时填「1 美元 = ? 元 × 1000000」，例如按 7.1 折算写 `7100000`。
- **必须字段**：`source` 和 `verified_at`（ISO 8601 UTC，如 `2026-12-04T08:00:00Z`），缺任何一个都会被拒绝导入。
- **`locked`**：人工核实过、不希望被自动采集覆盖的规则写 `"locked": true`。采集时会跳过该类规则（只统计「锁定跳过」条数），解锁后才以锁定前的快照继续比对；不写表示允许自动采集更新。
- **`billing_mode` 取值**：
  - `on_demand` 按量：填输入 / 输出 / 缓存命中价。
  - `tiered` 阶梯：另填 `tier_min_tokens`、`tier_max_tokens`。
  - `peak_offpeak` 峰谷：另填 `peak_multiplier_micro`、`offpeak_multiplier_micro`（1.5 倍 = `1500000`）。
  - `batch` 批量：填 `batch_input_micro`、`batch_output_micro`。
  - `cache` 缓存：单独一行时填缓存相关价格。
- 一次没用到的字段留空（不写或写 `null`），不要填 0。

### 6. Token Plan `token_plans`（可选，订阅制套餐档位，每档一行）

供应商级订阅套餐（固定月费换额度），展示在 [`/tokenplan/`](/tokenplan/)。例如：

```json
{
  "_key": "plan:tencent-general-lite",
  "provider_org": "org:tencent",
  "offer": "offer:xxx-model-1",
  "audience": "personal",
  "series": "个人版 · 通用 Token Plan",
  "series_note": "每个主账号最多同时持有 2 个套餐（每系列 1 档）",
  "name": "体验套餐（Lite）",
  "region": "广州",
  "monthly_fee_micro": 39000000,
  "monthly_points": 780,
  "currency": "CNY",
  "fx_rate_micro": 1000000,
  "source": "src:tencent-personal-plans",
  "verified_at": "2026-12-09T12:22:44Z",
  "verified_by": "auto"
}
```

- `provider_org` 必填；`offer` 可选（套餐能绑定到具体厂商模型时才填）。**月费 `monthly_fee_micro` 与额度（`monthly_tokens` / `monthly_points`）至少填一项**；活动价 `promo_monthly_fee_micro` 须与原价同时出现。
- `audience` 取 `personal` / `enterprise`；同一 `(provider_org, audience, series)` 的行必须共用同一个 `source` 与 `series_note`。
- 百度千帆与腾讯云 TokenHub 的套餐由 `npm run collect` 自动核验（`verified_by: "auto"`），其余供应商人工维护（`manual`）。

### 7. 服务属性 `service_attributes`（可选，每条报价一行）

```json
{
  "offer": "offer:xxx-model-1",
  "sla_percent_micro": 99900000,
  "sla_scope_note": "月度可用性，不含计划内维护",
  "rate_limit_tpm": 1000000,
  "rate_limit_rpm": 6000,
  "private_deployment": 0,
  "audit_log": 1,
  "compliance_notes": "等保三级",
  "source": "src:xxx-sla",
  "verified_at": "2026-12-04T08:00:00Z",
  "verified_by": "manual"
}
```

`99.9%` 写作 `99900000`（百分比 × 1000000）。

### 8. 提交发布

保存 `data/seed.json` 后推送到 `main` 即可，站点会自动重建并发布。如果提交后没有看到变化，去仓库的 Actions 页面查看构建日志，校验错误会逐条列出（如缺来源、`_key` 引用不存在、价格不是整数）。

## 更新价格

**手动更新（推荐）**：直接改 `data/seed.json` 中对应 `pricing_rules` 行的价格字段，并把 `verified_at` 改成核实时间；同时在 `data/history/change_events.json` 补一条记录，变更日志页就会有迹可循：

```json
{
  "offer": "offer:xxx-model-1",
  "rule": "rule:xxx-model-1-ondemand",
  "field_changed": "input_price_micro",
  "old_value": "8000000",
  "new_value": "7500000",
  "detected_at": "2026-12-05T01:00:00Z",
  "source": "src:xxx-pricing"
}
```

已下线的模型把 `offers.status` 改为 `deprecated`，页面不再计入比价；价格存疑但未核实的改为 `stale`。

**下线一家供应商**：用 `npm run retire -- org:xxx` 预览影响面（默认不写盘），确认后加 `--apply` 执行。脚本只删除该供应商的报价、计价规则、服务属性与套餐（Token Plan / TPM 预留），保留模型和变更历史；名下仍有模型的供应商会标记为只做研发，没有的删除机构记录，worker 采集来源改为禁用而非删除。执行后照常 `npm run pipeline && npm run build` 验证再提交。

如果这条价格已经人工核实、不希望被自动采集覆盖，把该规则设为 `"locked": true`（自动采集会跳过它，并在回写时保留 `verified_by: "manual"`）。

**自动抓取（可选）**：如果供应商价格页结构稳定，可在 `data/worker/sources.json` 中为它写一条抓取配置并设为 `enabled: true`（不写 `enabled` 即视为关闭）。自动任务定期抓取公开价格页：只有数值真正变化时才写入变更记录；`locked: true` 的规则只统计、不写入；有内容但解析不出价格的单元格（如「价格面议」）会让整个来源熔断、本次不写任何数据；「免费」「限时免费」按 0 处理，「元/千 tokens」「1K」会换算成「元/百万 tokens」；抓到的条目数骤减时该来源会被标记为异常并停止写入，不会把错误数据带进站点。抓取结果由 `GITHUB_TOKEN` 推送（推送前先 `git pull --rebase`），推送后工作流会显式触发一次部署——`GITHUB_TOKEN` 推送的提交不会触发 `push` 事件的工作流。由于各供应商页面差异大，默认全部关闭，按需启用并逐一核对。

## 纠错

数据有误时，在 `/changes` 页面填写纠错表单，会生成一条待审核记录（可直接复制追加到 `data/corrections.json`，或通过 GitHub Issue 提交）。纠错不会直接改线上数据，由维护者核实后合并。

## 免责声明

- 本站为信息聚合与索引，仅抓取无需登录的公开价格页，保留来源链接。
- 外链只跳转官方文档 / 注册页。
- 第三方中转站单独分类并提示「非官方渠道」，请自行核实资质、SLA、发票与数据留存。
- 价格以供应商官方页面为准，本站展示不作为采购依据。
