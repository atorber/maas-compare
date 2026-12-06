---
name: maas-collect
description: 核验 MaaS 厂商官方定价与 Token Plan 数据源，沉淀可复用的取数方法；按需更新 maas-compare 仓库的 data/ 数据（seed.json 价格、变更历史、Worker 状态）。当用户要求核验新来源、更新厂商数据、抓取最新价格或跑采集时使用。
---

# MaaS 厂商数据采集（maas-compare）

把厂商官方定价页的最新价格抓回来，走数据库管线写回仓库数据文件。**只读公开定价页，遵守 robots.txt；绝不写入未经核实的猜测值**。

## 前置知识：数据流

```
data/worker/sources.json   ← 每个来源的抓取配置（url、表头别名、enabled 开关）
data/seed.json             ← 唯一事实源：机构 / 模型 / 报价 / 计价规则
scripts/collect.ts         ← 采集入口：读配置 → 抓取 → 提取 → 熔断 → 幂等写 → 回写三个 JSON
SQLite(构建期)             ← reset → migrate → import → export → check
```

价格一律用整数微单位存储：**1 元 = 1,000,000**（input_price_micro 等 `_micro` 字段）；未核实的字段必须是 `null`，禁止 0 填充。

## 操作步骤

1. **确认工作目录和任务范围**：在 `maas-compare` 仓库根目录操作。若用户只要求核验新来源并优化技能，实测抓取、记录方法即可，不跑会回写数据的 `collect`，不改采集配置或部署。含中文的源文件用编辑工具保留 UTF-8，不用 PowerShell 字符串替换。

2. **看来源配置**：读 `data/worker/sources.json`。每个来源的 `enabled` 默认是 `false`——上线前需要先核对表头别名再启用。来源配置里的 `source` 必须对应 seed.json 中已存在的 `src:*` 条目，`provider_org` 对应 `org:*`。

3. **手动抓取参考数据**（更新配置或核实价格时）：
   - 用 `web_fetch` 或 `pwsh Invoke-WebRequest` 抓厂商定价页（如 `https://open.bigmodel.cn/pricing`、`https://api-docs.deepseek.com/zh-cn/quick_start/pricing`）；
   - 从页面 HTML 表格里读出：模型名、输入价、输出价、缓存命中价（单位：元 / 百万 tokens）；
   - 换算微单位：`8 元 → 8000000`。
   - 若页面是 JS 渲染的（curl 拿不到表格），标记该来源 `render: true`（Worker 会尝试 Playwright，本机没装时会报错提示）。

4. **更新 sources.json**：核对了某厂商真实表头后，把 `columns` 里的别名改准、`enabled` 设 `true`。json 适配器（如 SiliconFlow `/v1/models`）用 `list_path` + `fields` 点路径 + `unit_scale`。

5. **跑采集**：`npm run collect`（= `tsx scripts/collect.ts`）。输出逐来源 ✓/✗ 状态、事实数、变更明细（`offer_seed_key.field: old → new`）。熔断规则：事实数 < `min_facts`（默认 6，可按源调）或骤降超过 `shrink_tolerance`（默认 0.7）→ 该来源标 `stale`、**不写任何数据**。

6. **回写结果**：collect 自动回写 `data/seed.json`（价格 + `verified_at` + `verified_by: "auto"`）、`data/history/change_events.json`（价格变更事件，`review_status: "auto_detected"`）、`data/worker/state.json`（抓取状态）。内容不变就不写（无空 diff）。

7. **手动修正价格**（跳过自动抓取时）：直接编辑 `data/seed.json` 里对应 `rule:*` 的 `input_price_micro` / `output_price_micro` / `cache_hit_input_micro`，同时更新 `verified_at` 为当前 UTC 时间（如 `2026-12-05T08:00:00Z`）。**禁止用 pwsh 改**（中文损坏风险），用 edit 工具。

8. **验证并上线**：`npm run pipeline` → `npm run typecheck` → `npm run build` → `git add data scripts src` → `git commit` → `git push origin main`。GitHub Actions 自动部署（deploy.yml），2–3 分钟后线上生效（https://atorber.github.io/maas-compare/）。

9. **定时采集**：`.github/workflows/collect.yml` 已配置每天 01:00 / 13:00 UTC 自动跑 `npm run collect` 并提交数据变更（触发重新部署）。手动跑就是第 5 步。

## 已验证的厂商取数方法

### 百度千帆 Token Plan（个人版 / 企业版）

2026-12-06 实测：[个人版](https://cloud.baidu.com/doc/qianfan/s/Dmrabu8b6)和[企业版](https://cloud.baidu.com/doc/qianfan/s/ymq8wwch2)均用普通 HTTP GET 返回 200，定价表直接包含在初始 HTML 中；无需登录、浏览器渲染或 API Key。[robots.txt](https://cloud.baidu.com/robots.txt) 本次未禁止这两个文档路径，每次抓取前重新确认。

1. 检查 HTTP 状态及正文 `<h1>` 是否为目标版本。按标题 `id` 定位下表所列章节，**只在该标题至下一个同级或更高级标题之间取表**；同时校验完整表头、档位键唯一、数据行列数一致（处理合并单元格后）。不要选页面第一张表或硬编码全页表号：定价正文之前就有首购、续费、赠送和分时活动表。章节或表头找不到、重复或结构改变时，停止写入并人工复核。

   | 版本 | 标题 `id` | 预期表头（按列） |
   | --- | --- | --- |
   | 个人版 | `套餐定价` | `套餐类型`、`月度Token额度（单位：Tokens）`、`月度积分额度（单位：个）`、`价格（元/月）` |
   | 企业版 | `席位定价` | `席位类型`、`月度额度（单位：积分）`、`原价（元/月）`、`活动价（元/月）`、`适用场景` |
   | 企业版 | `共享积分包定价` | `类型`、`规格`、`额度（积分）`、`原价（元/月）` |

2. 个人版按表格采集各档月费、Token 额度与积分额度；两种额度是不同计费模式，不能相加或视为同时发放。换算 `万` / `亿` 为整数 Token，`——` 为 `null`。实测主表有 5 档，即使「套餐说明」当时只列 4 档；例如 Mini 为 `9.9 元/月`、`1000万 Token`、`1400 积分`，Standard 为 `100 元/月`、Token 额度 `null`、`22000 积分`。不要用 `4.9 元` 的 Mini 特惠覆盖月费。
3. 企业版按席位保留原价、活动价、基础积分及赠送积分，分别记录；如轻享版 `198 / 149 元/月`、`20,000 + 赠送5,000`，不能把活动价当长期价，或把赠送算入基础额度。共享积分包另列，不当作席位费；表头在 `<td>` 中，`类型`列有 `rowspan="3"`，先展平再按`规格`区分三档。去掉数字中的千位逗号，金额以 `Decimal` 等十进制算法乘 `1,000,000` 转整数微单位，积分和 Token 保持各自原始单位。
4. 本次取到 **5 个个人档位、4 个企业席位档位、3 个共享积分包**，仅作为本次结构核验的参考，不是永久行数。若后续需入库，按版本独立保存来源 URL 和实际核验的 UTC 时间。固定订阅月费使用订阅口径（`billing_mode: "subscription"`、`plan_monthly_fee_micro`），不能写入模型的 `input_price_micro` 等按量单价；积分抵扣示例也不等于固定换算率。现有 `collect` 不自动更新月费、积分/Token 额度或共享积分包；仅验证过独立只读取数，不能直接把这两个页面作为模型价格源启用。

### 百度千帆模型列表（模型元数据，不含价格）

[官方模型列表](https://cloud.baidu.com/doc/qianfan/s/rmh4stp0j)实测普通 HTTP GET 返回 200，模型表直接在初始 HTML 中，不需要 API Key 或浏览器渲染；抓取前重新确认 `robots.txt`。

1. 在正文定位 `<h1 class="post__title">模型列表</h1>`，按 `<h3 id>` 区分 `文本生成`、`视觉理解`、`深度思考`、`ocr`、`图像生成`、`视频生成`、`文本向量`、`重排序`；有 `<h4 id>` 时一并保留系列。只解析这些章节内的表，按表头映射，不按全页表号或固定列号取值。
2. 归一化表头空白后，要求存在唯一的 `模型名称` 和 `model参数 接入点ID` 列，且数据行列数与表头一致。以 `model参数 接入点ID` 作为千帆的 `provider_model_id`，不要用展示名代替；`版本`列并非每张表都有。按表头分别读取上下文、最大输入/输出、思维链长度和默认流控；仅对明确的 Token 数值做 `k` / `M` 换算，区间（如 `[1,393216]`）和默认值分开保留。RPM、TPM 分开读，缺项和 `-` 记为 `null`，不把字符数、并发数或向量维度当成 Token 上限。
3. 实测 11 张表、41 行，按接入点 ID 去重后有 **35 个**。同一个 ID 可以同时出现在「文本生成」和「深度思考」（如 `deepseek-v4.1-flash`），合并 ID 时保留两个类别和各自的属性；同一展示名下的不同 ID（如 `deepseek-v4.1-flash` 与 `deepseek-v4.1-flash-1017`）不要合并。若表头或行结构变动，先人工核对；不要仅凭单次未见某 ID 就标记退役。
4. 此页只用于核对接入点 ID、能力和规格，不提供按量报价，也不证明某模型可用于 Token Plan。报价和套餐覆盖范围分别核对对应文档；不要把本页启用为 Worker 价格源。

### 百度千帆模型价格（定时采集）

[官方模型服务计费](https://cloud.baidu.com/doc/qianfan/s/wmh4sv6ya)实测普通 HTTP GET 返回 200。以正文标题「模型服务计费」校验页面，限定在「模型价格」下的「文本生成」「视觉理解」「深度思考」及各自的「按量后付费」表，不混入微调、工具或算力价格。

- 先按 HTML 行组还原 `rowspan`，不得让不完整的合并单元格跨到下一个模型。用「版本名称」对照模型列表的「版本」或接入点 ID，只做明确的格式清理（如末尾多余的 `）`），不按同系列名称串价。同一版本在多个类别出现时，只合并已核实一致的报价。
- 用「子项」区分输入、输出、缓存命中及峰谷或输入区间，用「在线推理」取在线价；`元/千tokens` 先乘 1000 转成 `元/百万 tokens`，再乘 1,000,000 转成整数微单位。活动价与原价并列时取原价作为长期比价基准；没有明确对应价格的字段留空。按页、按张、按次的报价不进入 Token 单价。
- 实测 DeepSeek 部分版本缺少空闲输入价，不能只根据空闲输出价推导统一折扣；峰价可入库，空闲输出价备注。标注期限已过或无法确认仍有效的缓存报价不写为现价。区间有歧义的档位不要猜。
- `qianfan_pricing` 已加入现有 Worker 定时流程。仅更新已匹配到现有千帆规则的在线刊例价；章节缺失、同版本报价冲突或匹配事实不足时整源不写入。新增模型、流控、空闲时段细则和 Token Plan 不随该任务更新，仍需独立核验。个人套餐、企业席位和共享积分包单独保存在 `data/qianfan-token-plans.json`，不挂到任一模型或混入比价单价；该快照尚未接入站点页面。

## 关键约束

- **每个数字必须有来源**：`pricing_rules.source` 指向 `src:*`，`verified_at` 必填；缺一不入库。
- **幂等**：重复跑 collect 不产生重复变更事件（source_facts 快照对比，首次观测是基线不记变更）。
- **NULL 是合法值**：页面写"--"或"暂不支持"时存 null，前端显示"未核实"，不沿用旧值。
- **变更事件只在 old ≠ new 且 old 非 null 时记录**。
- 采集失败只影响该来源（标 stale），不阻塞其他来源；全部失败才 exit 1。
- 种子数据大部分是**搭建期初始快照**（仅七牛/腾讯 GLM-5.4 与 Token5U 中转站价格是真实核对过的），用户看到"未核实"是正常展示，不是 bug。

## 常用命令速查

```
npm run collect          # 抓取 + 更新 data/（本 skill 的核心动作）
npm run pipeline          # 重建 SQLite + 导入 + 导出 data/export/ + 查询计划检查
npm run test:worker      # Worker 单测（9 项，含熔断/幂等/NULL 逻辑）
npm run db:backup        # VACUUM INTO 备份
```

## 适配新厂商

在 `data/seed.json` 加 `org:*` + `offer:*` + `rule:*`（带 `source` 和 `verified_at`），在 `data/worker/sources.json` 加对应抓取配置。价格微单位换算：`元 × 1,000,000`；"3 折" = 倍率 300000；"99.9%" SLA = 99900000。
