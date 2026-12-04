---
name: maas-collect
description: 抓取 MaaS 厂商官方定价页最新数据并更新 maas-compare 仓库的 data/ 数据（seed.json 价格、变更历史、Worker 状态），用于国内大模型 API 比价站。当用户要求"更新厂商数据 / 抓取最新价格 / 刷新比价数据 / 跑采集"时使用。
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

1. **确认工作目录**：`C:\Users\tyutl\.dsh\im\maas-compare`（Windows，pwsh 可用；含中文的源文件只用 edit/write 工具改，不要用 pwsh 字符串替换——历史上曾把 UTF-8 中文写成 GBK 乱码）。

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
