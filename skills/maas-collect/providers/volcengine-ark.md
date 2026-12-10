# 供应商取数指南：火山方舟

- **provider_org**: `org:volcengine-ark`
- **source**: `src:volcengine-pricing`
- **自动采集状态**: 价格已启用（`markdown_table`）；模型列表、Agent Plan 个人版/企业版仅人工核验，不接入 Worker
- **最近核验日期**: `2026-12-09`（价格基于 `2026-12-08` 实跑 collect：事实 51 条、变更 0 条；模型列表与 Agent Plan 按本页实测）

## 数据源总览

| 数据类型 | URL | 抓取方式 | 是否接入 Worker | 备注 |
| --- | --- | --- | --- | --- |
| 模型价格 | https://docs.volcengine.com/docs/zh/ark/model-pricing.md | HTTP GET（`markdown_table`） | 是（`src:volcengine-pricing`） | 限定 `在线推理（常规）` 小节 |
| 模型列表 | https://docs.volcengine.com/docs/ark/model-list?lang=zh | HTTP GET（`.md` 变体 `/docs/zh/ark/model-list.md`，解析 markdown 表格） | 否（`src:volcengine-model-catalog`，仅人工核验） | 14 个能力分类、18 张表、35 个去重模型 ID；含上下文与 RPM/TPM 限流，不提供价格 |
| Agent Plan 个人版 | https://docs.volcengine.com/docs/ark/agent-plan-personal-plan-overview?lang=zh | HTTP GET（`.md` 变体 `/docs/zh/ark/agent-plan-personal-plan-overview.md`，解析 markdown 表格） | 否（`src:volcengine-agent-plan-personal`，仅人工核验） | 4 档套餐 40/200/500/1000 元/月、AFP 额度、支持模型与 Harness、超额后付费 |
| Agent Plan 企业版 | https://docs.volcengine.com/docs/ark/agent-plan-enterprise-plan-overview?lang=zh | HTTP GET（`.md` 变体 `/docs/zh/ark/agent-plan-enterprise-plan-overview.md`，解析 markdown 表格） | 否（`src:volcengine-agent-plan-enterprise`，仅人工核验） | 4 档席位 120/600/1500/3000 元/月、AFP 额度、席位管理、不支持升降配 |

## 模型价格

- **抓取配置**（`data/worker/sources.json`）：
  - `adapter`: `markdown_table`
  - `url`: `https://docs.volcengine.com/docs/zh/ark/model-pricing.md`
  - `section`: `"在线推理（常规）"`（按 Markdown 小节过滤，避免混入其他计费模式）
  - `model_strip`: `"\\s+(正式版|经济版|极速版|优先版)$"`（剥离版本后缀）
  - 列映射 `columns`：
    - `model`: `["模型名称"]`
    - `input_price_micro`: `["输入(非音频)", "输入非音频"]`
    - `output_price_micro`: `["输出"]`
    - `cache_hit_input_micro`: `["缓存命中(非音频)", "缓存命中非音频"]`
- **单位换算**：页面价格单位为 `元/百万 tokens`，由 Worker 自动乘 `1,000,000` 转为整数微单位。
- **表头匹配**：`.md` 接口会把表头单元格里的换行渲染成 `<br>`（如 `输入<br>非音频<br>元/M token`），Worker 清洗后按「去空白、小写、包含」匹配，所以每个价格列同时保留带括号与不带括号的别名。两个别名都不要删。
- **正常产出**：`在线推理（常规）` 小节 17 个模型 × 3 列 = 51 条事实。明显低于 51（例如只剩 17 条）通常说明表头文案又变了，先核对表头再决定是否调整别名。

## 模型列表（元数据，不含价格）

火山文档站是 Next.js/RSC 站：用户给的 `?lang=zh` HTML 页约 1.6MB、正文表格在客户端脚本里，但**同构的 `.md` 变体可直接得到干净 Markdown**。注意本站的 `.md` 路径规则与阿里云不同：

- **正确**：`https://docs.volcengine.com/docs/zh/ark/model-list.md`（路径中含 `/zh/`，无 `?lang`），HTTP 200、约 50KB、18 张 Markdown 表格。
- **错误**：`https://docs.volcengine.com/docs/ark/model-list.md?lang=zh`（470KB 脚本外壳，表格数 0）。

抓取前检查 [robots.txt](https://docs.volcengine.com/robots.txt)：`User-agent: *` → `Allow: /`，`Disallow: /api/` 与 `/docs/__reader/`；`Content-Signal: ai-train=no`（只做统计与展示，不要用于训练）。若 `.md` 返回脚本外壳或 404，先按上面规则改路径，不要去 HTML 里硬解析 RSC 数据块。

1. **按能力分类**：`#` 一级标题划分 14 个类别（模型推荐 / 文本生成 / 视觉理解 / 音频理解 / 决策评估 beta / GUI 任务处理 / 工具调用 / 上下文缓存 / 结构化输出 beta / 视频生成 / 图片生成 / 音频生成 / 3D 生成 / 向量化）。每个类别下通常分「推荐模型」与「更多模型」两张表，实测共 18 张表、35 个去重模型 ID。
2. **解析表格**：表头常见两种：`|模型 ID (Model ID) |能力支持 |长度限制（token） |限流 |` 和 `|**模型 ID（Model ID）** |函数调用 |知识库 |MCP |… |`。模型 ID 是链接文本，如 `[doubao-seed-2-1-pro-260915](...)`，链接含 `model/detail?Id=` 或 `?name=` 两种参数；**取链接文字而非 URL 末段**（`?Id=doubao-seed-2-1-pro` 与显示的带日期 ID 不同）。同一模型会在多个能力分类重复出现，按 ID 去重、能力标签合并。
3. **字段清洗**：单元格里用 `<br><br>` 分段，解析时按该标记拆成多项；「长度限制」列含 `上下文窗口: 1024K`、`最大输入`、`最大回答`、`最大思维链`，「限流」列含 `最大 RPM`、`最大 TPM`、`最大并发`。`\-` 表示未知，记 `null`；`即将下线` / `[LTS]` 标签要保留在备注里，不要把即将下线模型当作主推模型。
4. **只核元数据，不写价格**：本页只给模型 ID、能力、上下文与限流，不含价格；上下文长度与 RPM/TPM 是运营限额，可作服务属性参考，但不要写进 `_micro` 价格字段。本页不接入 Worker 价格源（`src:volcengine-model-catalog` 保持 `enabled: false` 或不建配置）。
5. **结构异常熔断**：若表格数量骤降、一级标题消失、模型 ID 无法解析，先人工核对；同一模型在某分类偶发缺席不等于下线。

## Token Plan / 订阅套餐

火山方舟的订阅套餐叫 **Agent Plan**，分个人版与企业版。两页与模型列表页同构：用户给的 `?lang=zh` HTML 是脚本外壳，**必须取 `/docs/zh/ark/<name>.md` 变体**（个人版约 8.9KB、企业版约 9.0KB，2026-12-09 实测 HTTP 200）。同样遵守 robots.txt 的 `ai-train=no`。定价表是标准 Markdown 管道表格，可直接按 `|` 拆列。

### 个人版（agent-plan-personal-plan-overview）

- **取数**：`https://docs.volcengine.com/docs/zh/ark/agent-plan-personal-plan-overview.md`，章节「套餐权益」。采用 AFP 积分抵扣模式。
- **4 档套餐**（表格「价格」/「月额度（AFP）」行）：Small 40 元/月、20,000 AFP；Medium 200 元/月、100,000 AFP；Large 500 元/月、250,000 AFP；Max 1000 元/月、500,000 AFP。Small/Medium 仅供轻量体验、不支持视频生成，建议 Large/Max。
- **限量规则**：日额度统一是套餐月额度的一半；图片/视频/语音/Harness 没有 5 小时与周额度限制，只受日额度与月额度限制。
- **超额后付费**：可开启，额度用尽后自动切换后付费（无需改 Base URL/API Key/模型名）；未开启则等下一周期恢复额度，不消耗资源包或余额。这是套餐的附加字段，不要并入套餐价。
- **限时抵扣折扣**：活动覆盖 Auto、minimax-m4、glm-5.4、deepseek-v4.1-flash、deepseek-v4.1-flash-economy、kimi-k2.8-preview、kimi-k3.1-pro，具体以活动页为准，抓取时单独记 `promo`。
- **支持模型与 Harness**：章节「支持模型及 Harness」按套餐档位列矩阵，不同档位支持的模型/Harness 不同，这是与个人版价格配套的能力约束，建档时一并记录。
- **订阅规则**：单次下单 ≤12 个月、存量+新购 ≤24 个月；支持自动续费（连续包月）；**仅支持升配、不支持降配**（升配补差价公式 `(新价-原价)/30*剩余天数`）；可退订未生效续费订单。

### 企业版（agent-plan-enterprise-plan-overview）

- **取数**：`https://docs.volcengine.com/docs/zh/ark/agent-plan-enterprise-plan-overview.md`，章节「套餐权益」。同样 AFP 积分抵扣。
- **4 档席位**（表格「价格」/「月额度（AFP）」行）：Team Small 120 元/月、40,000 AFP；Team Medium 600 元/月、200,000 AFP；Team Large 1500 元/月、500,000 AFP；Team Max 3000 元/月、1,000,000 AFP。Small/Medium 不支持视频生成。
- **席位制**：席位=基本使用单元，一席对应一种套餐，一个席位一个订阅月最多 3 次换绑；套餐到期后 API Key 失效、重新生效后恢复。企业版额度按席位独立计量。
- **限量与超额后付费**：与个人版相同（日额度=月额度一半、图片/视频/语音/Harness 无 5h/周限额、可开启超额后付费）。
- **订阅规则**：单席位单次购买 ≤12 个月、存量+新购 ≤24 个月；支持自动续费；**不支持升配也不支持降配**（与个人版不同，注意区分）；不支持无理由退订，仅可退订未生效续费订单。

### 建档与熔断约束

- 这两页是**订阅套餐（AFP 积分制）**，不是按 Token 计价的单价表；入库写入 `data/seed.json` 的 `token_plans`（`_key` 用 `plan:` 前缀，关联 `provider_org` 与可选 `offer`，月费 `monthly_fee_micro`、额度 `monthly_points` / `monthly_tokens`；`billing_mode: subscription` 已废弃），不要把 AFP 额度当作 `_micro` 价格字段，也不要用 0 或猜测值填充。
- 只做人工核验、不启用为 Worker 价格源（`src:volcengine-agent-plan-personal` / `src:volcengine-agent-plan-enterprise` 保持 `enabled: false` 或不建配置）。每条报价带 `source` + `verified_at` + `verified_by: manual`。
- 个人版按账号、企业版按席位，两者是不同的 offer，不要合并比较；限时折扣、即将下线模型、额度规则都带时效性，以页面最新内容为准；若表格列错位、档位缺失、价格骤变，先人工核对再更新。

## 已知边界与注意事项

- 仅提取 `在线推理（常规）` 小节的非音频输入/缓存单价；其他小节（如音频、批量或 TPM 保障包）需独立核验。
- 阶梯价模型的后续档位行模型名为空，会被跳过，只取第一档。
- `model_strip` 只剥离前面带空格的后缀；页面上紧贴模型名的后缀（如 `DeepSeek-V4-Pro正式版`、`DeepSeek-V4.1-Flash经济版`）不会被剥离，这些行计入事实数但匹配不到 offer，属于已知未覆盖项。
