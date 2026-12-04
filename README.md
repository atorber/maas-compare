# 国内 MaaS / Token 供应商比价

只读的国内大模型 API（MaaS / Token）供应商**信息聚合与性价比对比**工具。每个价格数字都带来源链接与最后核实时间；价格以仓库内的 JSON 文件保存，推送代码即更新站点。

> 非官方项目，价格以厂商官方页面为准，不构成采购建议。本项目不做 Token 交易、充值、订单、支付、API 代理转发、Key 托管或余额管理。

## 功能

| 页面 | 内容 |
| --- | --- |
| `/compare` | 全市场比价表：按模型、供应商类型、国内直连、可开票、部署方式、计费模式筛选，币种切换，列排序（默认按有效单价），勾选 2–4 条报价只看差异字段 |
| `/offers/[id]` | 报价详情：按计费维度分组的价格卡（每个数字带核实时间与来源）、服务属性（SLA 及口径、限流、部署、发票、数据留存）、价格变更时间线、纠错入口 |
| `/providers`、`/providers/[slug]` | 供应商视图：左侧按类型切换供应商，右侧展示供应商信息、最低输入价、计费方式、接入条件，「支持的模型 × 计费方式」价格表、服务属性、来源与核实、变更记录；每家供应商一页静态页，便于分享 |
| `/calculator` | 场景性价比计算器：按场景预设与用量估算月成本，能力分 + 性价比分，权重可拖动实时重算，公式与各分项全部可见 |
| `/changes` | 价格变更日志（倒序、可筛选）、各来源抓取状态、匿名纠错表单 |

## 技术栈

- Next.js（App Router，`output: 'export'` 纯静态导出）+ TypeScript + Tailwind CSS 4
- SQLite（better-sqlite3）仅作为**构建期引擎**：校验、索引、查询计划检查、变更检测都在 SQLite 中完成，再导出为静态 JSON
- 运行时没有服务器、没有数据库：站点可托管在 GitHub Pages 或任意静态托管

## 数据流

```
data/seed.json（唯一事实源）      data/history/change_events.json   data/corrections.json   data/worker/state.json
              │                                   │                           │                        │
              └───────────────► importSeed ──► SQLite ──► buildStaticExport ──► data/export/*.json（gitignored）
                                                                                 │
                                                               Next.js 构建期 import ──► out/（静态站点）
```

- 价格一律以**整数微单位**存储（1 元 = 1,000,000，字段名以 `_micro` 结尾），避免浮点误差；展示时再换算为"元 / 百万 tokens"。
- 未知字段一律 `null`（页面显示"未核实"），不用 0 或默认值填充。
- 同一报价的按量 / 阶梯 / 峰谷 / Batch / 缓存 / 订阅是**多行** `pricing_rules`，不是多列。
- 历史价格不堆行，由 `price_change_events` 追溯。

`data/seed.json` 的形状：

```json
{
  "snapshot_date": "2026-12-03",
  "sources": [{ "_key": "src:qiniu-pricing", "url": "https://www.qiniu.com/prices", "publisher": "七牛云", "source_type": "official_pricing", "min_facts": 3 }],
  "organizations": [{ "_key": "org:qiniu", "name": "七牛云", "type": "aggregator", "official_site": "https://www.qiniu.com" }],
  "models": [{ "_key": "model:glm-5.4", "canonical_id": "glm-5.4", "display_name": "GLM-5.4", "owner_org": "org:zhipu", "aliases": ["GLM 5.4"] }],
  "offers": [{ "_key": "offer:qiniu-glm54", "provider_org": "org:qiniu", "model": "model:glm-5.4", "provider_model_id": "glm-5.4", "deployment": "public_api", "direct_connect_cn": 1, "invoice_support": 1, "status": "active" }],
  "pricing_rules": [{
    "_key": "rule:qiniu-glm54-ondemand", "offer": "offer:qiniu-glm54", "billing_mode": "on_demand",
    "input_price_micro": 8000000, "output_price_micro": 28000000, "cache_hit_input_micro": 2000000,
    "currency": "CNY", "fx_rate_micro": 1000000,
    "source": "src:qiniu-pricing", "verified_at": "2026-12-03T08:00:00Z", "verified_by": "manual"
  }],
  "service_attributes": [{ "offer": "offer:aliyun-glm54", "sla_percent_micro": 99900000, "sla_scope_note": "…", "source": "src:aliyun-sla" }]
}
```

- 每个对象用 `_key` 临时键互相引用（如 `"offer:qiniu-glm54"`），导入时先插入拿到自增 ID 再回填外键。
- `pricing_rules` 每条**必须**带 `source` 与 `verified_at`，缺失会被拒绝导入。
- `billing_mode` 取值：`on_demand` 按量 / `tiered` 阶梯（配 `tier_min_tokens`、`tier_max_tokens`）/ `peak_offpeak` 峰谷（配 `peak_multiplier_micro`、`offpeak_multiplier_micro`，1.5 倍 = `1500000`）/ `batch` / `cache` / `subscription`（套餐说明写在 `free_quota_desc`）。
- `fx_rate_micro` = 1 单位报价币种兑换的 CNY × 1e6（CNY 固定 `1000000`）。

## 快速开始

要求 Node.js ≥ 22（开发环境为 Node 24）。

```bash
npm install
# 若 npm 提示 install scripts 未批准（better-sqlite3 / esbuild 需要编译或下载二进制）：
npm install-scripts approve better-sqlite3 esbuild   # 或 npm rebuild better-sqlite3
npm run pipeline      # reset → migrate → import → export → 查询计划检查
npm run dev           # http://localhost:3000
```

`npm run dev` / `npm run build` 都会先执行 `pipeline`，所以只需维护 `data/*.json`。

### 常用命令

| 命令 | 作用 |
| --- | --- |
| `npm run db:reset` | 删除 `data/db.sqlite*` 并以 PRAGMA（foreign_keys / WAL / NORMAL / busy_timeout）重建 |
| `npm run db:migrate` | 执行 `src/db/migrations/NNN_*.sql` 中版本高于 `PRAGMA user_version` 的脚本；迁移前自动 `VACUUM INTO` 备份到 `backups/`；失败回滚当前步骤，不做自动降级 |
| `npm run db:import` | 校验并导入 `data/seed.json` + 历史 + 纠错 + Worker 状态（单事务） |
| `npm run db:export` | 导出 `data/export/*.json` 供前端构建期 import |
| `npm run db:check` | `EXPLAIN QUERY PLAN` 检查主查询走索引、不出现全表扫描 |
| `npm run db:backup` | `VACUUM INTO backups/backup-<时间>.sqlite`（不要直接 `cp` 正在写入的 WAL 数据库） |
| `npm run collect` | 运行价格采集 Worker（见下文） |
| `npm run test:worker` | Worker 行为测试（mock 抓取，不访问网络） |
| `npm run typecheck` | TypeScript 严格检查 |
| `npm run build` / `npm run preview` | 静态导出到 `out/`；本地预览 `npx serve out` |

手动备份：`sqlite3 data/db.sqlite ".backup backups/backup.sqlite"`。

### 新增 / 修改数据

1. 编辑 `data/seed.json`（新增供应商、模型、报价或直接改价格）。
2. `npm run pipeline`——校验失败会列出全部问题（缺来源、缺核实时间、`_key` 引用不存在、微单位不是整数等）。
3. 提交并推送，GitHub Actions 自动重建并发布。

### 价格变更记录

价格历史不写在 `seed.json`，而在 `data/history/change_events.json`：

```json
{ "offer": "offer:qiniu-glm54", "rule": "rule:qiniu-glm54-ondemand", "field_changed": "input_price_micro",
  "old_value": "8000000", "new_value": "7500000", "detected_at": "2026-12-05T01:00:00Z", "source": "src:qiniu-pricing" }
```

手动改价时同时补一条记录，`/changes` 页面即可追溯。

### 纠错

站点没有后端，`/changes` 页面的纠错表单会生成一条 `SeedCorrection` JSON，可复制后追加到 `data/corrections.json`（或通过 GitHub Issue 提交）。纠错不会直接改动线上数据，由维护者审核后合并到 `seed.json`。

## 价格采集 Worker

`data/worker/sources.json` 描述每个来源如何抓取（`html_table` 解析价格表，`json` 调用公开接口），`data/worker/state.json` 保存每个来源的上次事实数与抓取状态。Worker 在 GitHub Actions 中定时运行（`.github/workflows/collect.yml`，每天 UTC 01:00 / 13:00），流程：

1. 抓取公开价格页（遵守 `robots.txt`，仅抓无需登录的页面；HTTP 非 200 直接判定失败）。
2. 结构化提取事实（模型 → 字段 → 微单位值）。
3. 熔断：事实数低于 `min_facts`，或低于上次 × `shrink_tolerance`（默认 0.7），判定页面改版，来源标记 `stale`，**不写入任何数据**。
4. 事务内幂等写快照，只有数值真正变化且旧值非空时才写 `price_change_events`（`auto_detected`）；新值为空时写入空值，不沿用旧价格。
5. 把结果回写 `data/seed.json`、`data/history/change_events.json`、`data/worker/state.json` 并提交，触发重新部署。

```json
{ "source": "src:zhipu-pricing", "provider_org": "org:zhipu", "adapter": "html_table", "enabled": false,
  "columns": { "model": ["模型", "模型名称"], "input_price_micro": ["输入价格", "输入"], "output_price_micro": ["输出价格", "输出"], "cache_hit_input_micro": ["缓存命中"] } }
```

- `min_facts`、`shrink_tolerance` 按来源配置在 `seed.json` 的 `sources[]` 中。
- 需要浏览器渲染的页面可设 `"render": true`（需安装 `playwright` 与 Chromium）。
- 每个来源独立运行、独立失败；所有启用来源都失败时工作流以非零退出码结束，便于发现配置或网络问题。

## 部署（GitHub Actions → GitHub Pages）

1. 在 GitHub 新建仓库并推送本目录：
   ```bash
   git init && git add -A && git commit -m "init"
   git remote add origin git@github.com:<user>/<repo>.git
   git branch -M main && git push -u origin main
   ```
2. 仓库 Settings → Pages → Source 选择 **GitHub Actions**。
3. 推送到 `main` 后 `deploy.yml` 自动执行：`npm ci` → 类型检查 → Worker 测试 → `npm run build` → 发布到 `https://<user>.github.io/<repo>/`。
   - 站点 basePath 由 `NEXT_PUBLIC_BASE_PATH=/<仓库名>` 自动设置；若仓库名为 `<user>.github.io`（用户站点），改为空字符串。
4. 可选：设置仓库变量 / Secret `NEXT_PUBLIC_REPO=<user>/<repo>`，纠错表单会提供"提交 GitHub Issue"按钮。

## 目录结构

```
data/
  seed.json                 唯一事实源（供应商、模型、报价、价格、服务属性、来源）
  history/change_events.json 价格变更记录
  corrections.json          纠错（待审核）
  worker/sources.json       Worker 来源配置
  worker/state.json         Worker 运行状态
src/db/
  migrations/001_init.sql   表结构与索引（PRAGMA user_version = 1）
  seed.ts                   导入校验与事务写入
  queries.ts                比价 / 模型搜索 / 变更时间线查询
  worker.ts                 抓取 → 提取 → 熔断 → 幂等写入
  export.ts                 SQLite → JSON（seed / history / 静态导出）
src/lib/                    前端数据访问、格式化、性价比公式
src/components/             比价表、报价详情、计算器、变更日志
scripts/                    reset / migrate / import / export / backup / check / collect / test
.github/workflows/          deploy.yml（Pages）、collect.yml（定时采集）
```

## 合规说明

- 仅抓取无需登录的公开价格页，遵守 `robots.txt`，保留来源链接；本项目定位为信息聚合与索引。
- 外链只跳转官方文档 / 注册页，并标注"前往官方"。
- 第三方中转站单独分类并显示"非官方渠道"提示，请自行核实资质、SLA、发票与数据留存。
- 页面免责声明：非官方，价格以厂商页面为准，不构成采购建议。
