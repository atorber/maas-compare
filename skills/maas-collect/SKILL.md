---
name: maas-collect
description: 统一调度并路由各 MaaS 供应商子文档（providers/*.md），核验官方定价、模型列表与 Token Plan 数据源，按需运行采集并更新 maas-compare 仓库 data/ 数据（seed.json、变更历史、Worker 状态）。当用户要求核验新来源、更新供应商数据、抓取最新价格或跑采集时使用。
---

# MaaS 供应商数据采集（总控与路由）

把供应商官方定价页的最新价格抓回来，走数据库管线写回仓库数据文件。**只读公开定价页，遵守 robots.txt；绝不写入未经核实的猜测值**。

## 前置知识：数据流

```
skills/maas-collect/providers/*.md  ← 各供应商取数规范（页面校验、表头、地域与口径边界）
data/worker/sources.json            ← 每个来源的抓取配置（url、表头别名、enabled 开关）
data/seed.json                      ← 唯一事实源：机构 / 模型 / 报价 / 计价规则
scripts/collect.ts                  ← 采集入口：读配置 → 抓取 → 提取 → 熔断 → 回写价格及套餐快照
SQLite(构建期)                      ← reset → migrate → import → export → check
```

价格一律用整数微单位存储：**1 元 = 1,000,000**（`input_price_micro` 等 `_micro` 字段）；未核实的字段必须是 `null`，禁止 `0` 填充。

## 供应商路由与调度

### 调度流程

1. **识别任务类型**：
   - **仅核验来源并完善技能**：实测目标页面抓取、沉淀或更新对应 `providers/<slug>.md` 即可，不运行会回写数据的 `collect`，不改 `data/` 或 `src/`。
   - **单供应商核验 / 定向更新**：定位到目标供应商子文档，严格按该子文档的页面校验、表头映射与口径边界实测取数；涉及人工改写 `data/seed.json` 时同步更新 `verified_at` 为当前 UTC 时间。
   - **全量定时 / 批量采集**：按 `data/worker/sources.json` 中 `enabled: true` 的来源运行采集；若某来源失败或变更，再按对应子文档排查。
2. **先读子文档再取数**：执行任何供应商抓取或核验前，**必须先读取下表对应的 `providers/<slug>.md`**。涉及多家供应商时按子文档逐家独立处理，互不混用口径（如地域、峰谷、按千/按百万 tokens、订阅积分池）。
3. **未建档供应商处理**：若目标供应商不在下表（如 `org:moonshot`、`org:stepfun`、`org:china-mobile`、`org:china-telecom`、`org:token5u` 等），先复制 [providers/_template.md](providers/_template.md) 实测核验并新建 `providers/<slug>.md`，再补充到下方路由表。

### 供应商路由表

| 供应商 | `provider_org` | 主价格源 (`source`) | 适配器 / 状态 | 已核验范围 | 子文档 |
| --- | --- | --- | --- | --- | --- |
| 百度千帆 | `org:baidu-qianfan` | `src:baidu-model-pricing` | `qianfan_pricing` / 已启用 | 模型价格、模型列表、Token Plan（个人/企业） | [providers/baidu-qianfan.md](providers/baidu-qianfan.md) |
| 腾讯 TokenHub | `org:tencent` | `src:tencent-pricing` | `tencent_pricing` / 已启用 | 模型价格（广州按量含峰谷/阶梯/多 ID）、模型列表、Token Plan（个人/企业） | [providers/tencent-tokenhub.md](providers/tencent-tokenhub.md) |
| 阿里云百炼 | `org:aliyun-bailian` | `src:aliyun-pricing` | `html_table`（含 `tier_column`） / 已启用 | 模型价格（Worker 配置已核验）、模型列表（`.md` 版 `<Card>` 人工核验）、Token Plan 个人版/团队版（`.md` 版内联 `<table>`，均人工核验、非价格源） | [providers/aliyun-bailian.md](providers/aliyun-bailian.md) |
| DeepSeek | `org:deepseek` | `src:deepseek-pricing` | `html_table`（转置表） / 已启用 | 模型价格（Worker 配置已核验） | [providers/deepseek.md](providers/deepseek.md) |
| 火山方舟 | `org:volcengine-ark` | `src:volcengine-pricing` | `markdown_table` / 已启用 | 模型价格（Worker 配置已核验）、模型列表（`/docs/zh/ark/*.md` 人工核验）、Agent Plan 个人版/企业版（`.md` 版 markdown 表格，均人工核验、非价格源） | [providers/volcengine-ark.md](providers/volcengine-ark.md) |
| 智谱 BigModel | `org:zhipu` | `src:zhipu-pricing` | `html_table` / 已启用 | 模型价格（按 Token 计价表、阶梯行取最低档）、Batch 口径（人工维护）；定价页无 Token Plan | [providers/zhipu.md](providers/zhipu.md) |
| MiniMax | `org:minimax` | `src:minimax-pricing` | `html_table` / 已启用 | 模型价格（Worker 配置已核验） | [providers/minimax.md](providers/minimax.md) |
| 硅基流动 SiliconFlow | `org:siliconflow` | `src:siliconflow-pricing` | `embedded_json` / 已启用 | 模型价格（Worker 配置已核验） | [providers/siliconflow.md](providers/siliconflow.md) |

> 通用模板：[providers/_template.md](providers/_template.md)

## 通用操作步骤

1. **确认工作目录和范围**：在 `maas-compare` 仓库根目录操作。含中文的源文件只用支持 UTF-8 的编辑工具修改，不用 PowerShell 字符串替换。
2. **核对来源配置**：读 `data/worker/sources.json`。每个来源默认不启用；启用前须先按对应 `providers/<slug>.md` 核对 URL、表头别名与口径，`source` 必须对应 `data/seed.json` 中已存在的 `src:*`，`provider_org` 对应 `org:*`。
3. **手动抓取核验**：用 `fetch` / HTTP GET 检查目标页面（JS 渲染页需标记 `render: true` 并使用 Playwright），从表格读取模型名、输入价、输出价、缓存命中价并按微单位（`元 × 1,000,000`）换算；如实测结构变化，先更新对应 `providers/<slug>.md`。
4. **更新 `sources.json`**：核准某供应商表头或 JSON 路径（`list_path` + `fields` / `spec_fields`）后，再调整 `data/worker/sources.json` 并设 `enabled: true`。
5. **重建 SQLite 并跑采集**：跑采集前先按需同步本地库（`npm run db:reset && npm run db:migrate && npm run db:import`），再运行 `npm run collect`（= `tsx scripts/collect.ts`）。输出逐来源 `✓`/`✗` 状态、事实数、变更明细（`offer_seed_key.field: old → new`）。熔断规则：事实数 < `min_facts`（默认 6，可按源调）或骤降超过 `shrink_tolerance`（默认 0.7）→ 该来源标 `stale`、**不写任何数据**。
6. **回写结果**：`collect` 自动回写 `data/seed.json`（价格 + `verified_at`；`verified_by` 仅在值确实变化时才改为 `"auto"`）、`data/history/change_events.json`（`review_status: "auto_detected"`）、`data/worker/state.json`。启用百度千帆或腾讯 TokenHub 价格源时，还会分别独立把 Token Plan 档位 upsert 进 `data/seed.json` 的 `token_plans`（关联供应商与可选 offer），供 `/tokenplan/` 展示。即使套餐金额和额度未变，成功核验也会更新对应系列的 `verified_at`。
7. **手动修正价格**（跳过自动抓取时）：直接编辑 `data/seed.json` 中对应 `rule:*` 的 `input_price_micro` / `output_price_micro` / `cache_hit_input_micro`，同时更新 `verified_at` 为当前 UTC 时间（如 `2026-12-07T00:00:00Z`）。
8. **下线供应商**：`npm run retire -- org:xxx` 先预览（默认不写盘），确认后加 `--apply`。只删该供应商的报价、计价规则、服务属性与套餐，保留模型与变更历史；名下仍有模型的标记为只做研发（`type=model_vendor` + 备注），没有的删除机构记录；worker 来源禁用而非删除。执行后跑完整验证再提交。
9. **验证并上线**：`npm run pipeline` → `npm run test:worker` → `npm run typecheck` → `npm run build` → `git add` → `git commit` → `git push origin main`。GitHub Actions 自动部署（`deploy.yml`），2–3 分钟后线上生效（https://atorber.github.io/maas-compare/）。
10. **定时采集**：`.github/workflows/collect.yml` 已配置每天 01:00 / 13:00 UTC 自动重建 SQLite 并跑 `npm run collect`，有变更时自动提交并触发部署。提交前先 `git fetch`：若远端已前进（期间有人改了数据），会重置到最新提交并**基于最新数据重新采集**，避免 rebase 冲突或覆盖人工改动。GitHub 的 schedule 常有延迟，实际执行时间可能晚于整点。
11. **采集不覆盖人工核实标记**：抓取值与库里一致时只刷新 `verified_at`，保留原 `verified_by`；值真的变了才改成 `auto` 并记变更事件。要彻底免于覆盖，把该规则设为 `locked: true`。

## 关键约束

- **每个数字必须有来源**：`pricing_rules.source` 指向 `src:*`，`verified_at` 必填；缺一不入库。
- **幂等**：重复跑 `collect` 不产生重复变更事件（`source_facts` 快照对比，首次观测是基线不记变更）。
- **NULL 是合法值**：页面写 `"--"`、`"-" ` 或 `"暂不支持"` 时存 `null`，前端显示 `"未核实"`，不沿用旧值。
- **变更事件只在 `old ≠ new` 且 `old` 非 `null` 时记录**。
- **单源独立失败**：单个来源失败只标 `stale`，不阻塞其他来源；全部启用来源均失败才 exit 1。
- **供应商级变更也进日志**：Token Plan / TPM 预留套餐关联供应商（`provider_org`），其档位变动以 `provider_org_id` 记入 `price_change_events`（迁移 008 起 `offer_id` 可空）。
- **订阅 / 非按量口径隔离**：Token Plan 月费、积分包与预留 TPM 套餐不能写入按量单价（`input_price_micro` 等）；模型列表元数据页不能启用为价格源。
- 种子数据未核实条目在前端显示 `"未核实"` 属正常设计，不要用默认值或 `0` 覆盖。

## 常用命令速查

```bash
npm run collect          # 抓取 + 更新 data/（本 skill 的核心动作）
npm run pipeline         # 重建 SQLite + 导入 + 导出 data/export/ + 查询计划检查
npm run test:worker      # Worker 单测（含熔断/幂等/NULL/阶梯逻辑）
npm run typecheck        # TypeScript 类型检查
npm run build            # pipeline + Next.js 静态构建
npm run db:backup        # VACUUM INTO 备份
npm run retire -- org:xxx --apply  # 下线供应商（默认仅预览）
```

## 适配新供应商

1. 复制 [providers/_template.md](providers/_template.md) 新建 `providers/<slug>.md`，实测 `robots.txt`、页面校验标题与表格结构后写入该子文档。
2. 在本文件「供应商路由表」新增一行，链接到 `providers/<slug>.md`。
3. 如需接入数据库与自动采集，再在 `data/seed.json` 添加 `org:*` + `offer:*` + `rule:*`（带 `source` 和 `verified_at`），并在 `data/worker/sources.json` 添加对应抓取配置。价格微单位换算：`元 × 1,000,000`；`"3 折"` = 倍率 `300000`；`"99.9%"` SLA = `99900000`。
