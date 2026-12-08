# 供应商取数指南：火山方舟

- **provider_org**: `org:volcengine-ark`
- **source**: `src:volcengine-pricing`
- **自动采集状态**: 已启用（`markdown_table`）
- **最近核验日期**: `2026-12-08`（实跑 `npm run collect`：事实 51 条、变更 0 条）

## 数据源总览

| 数据类型 | URL | 抓取方式 | 是否接入 Worker | 备注 |
| --- | --- | --- | --- | --- |
| 模型价格 | https://docs.volcengine.com/docs/zh/ark/model-pricing.md | HTTP GET（`markdown_table`） | 是（`src:volcengine-pricing`） | 限定 `在线推理（常规）` 小节 |
| 模型列表 | — | — | 否 | 待核验建档 |
| Token Plan | — | — | 否 | 待核验建档 |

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

- 待核验建档。

## Token Plan / 订阅套餐

- 待核验建档。

## 已知边界与注意事项

- 仅提取 `在线推理（常规）` 小节的非音频输入/缓存单价；其他小节（如音频、批量或 TPM 保障包）需独立核验。
- 阶梯价模型的后续档位行模型名为空，会被跳过，只取第一档。
- `model_strip` 只剥离前面带空格的后缀；页面上紧贴模型名的后缀（如 `DeepSeek-V4-Pro正式版`、`DeepSeek-V4.1-Flash经济版`）不会被剥离，这些行计入事实数但匹配不到 offer，属于已知未覆盖项。
