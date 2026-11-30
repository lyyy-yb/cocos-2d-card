# 2c-wave5-0 · 波 5 总览

- 分支：`2c-wave5`（基线 main `9ea5245`，已包含波 4b 合入态）
- 日期：2026-11-30
- 边界：不改 `app/**`、`serve/**`；schema 先于表；报告与资产落在 `doc/**`、`tools/**`、`lab/**`、`shared-config/**`。

## 1. 交付总表

| 项 | 交付 | 结论 |
| --- | --- | --- |
| Spine 四肢分层量产 | 5 将先行 + 30 将全量，每将 12 槽 / 7 动作 | 34 将唯一角色，420 次件检全过，官方 3.8 解析器 34/34 |
| 社交内容 | const 7 键、词条 24 条、guide 提案 2 行、敏感词 220 条 | `check-chat-content` 20/20 |
| 活动 3 模板 | 三模板参数复核，`enabled` 保持 0 | 参数自洽；SIGNIN 31 天窗口 vs 7 档需联调时确认口径 |
| 签到合并方案 | 只出方案，不动表 | 推荐波 1 `SigninService` 为唯一权威，活动页走适配层 |
| lab | 新增 `check-chat-content` | `run-all` 17 → 18，18/18 全绿 |

## 2. 关键结果

### Spine

- 先行 5 将：10001 关羽、10002 张飞、10004 诸葛亮、10007 司马懿、10011；60/60 件合格，13.2 秒。
- 30 将全量：10011~10040 分 3 批，每批 120/120 件合格；批次耗时 25.5 / 25.6 / 25.2 秒。
- 每将骨骼 15~16 根、槽位 12、动作 7（新增 die / cast-win / enter）。
- 官方 `@pixi-spine/runtime-3.8` 解析 34/34 通过，日志 `doc/reports/spine-limb-verify-all.txt`。
- 未装 Spine 编辑器；未改现有 `spine-demo` bundle；新资产在 `doc/assets/spine-limb/`。

### 内容

- `const.json` 65 → 72；`term.json` 792 → 816；`version.json` v21 → v22 / configVersion 0.21.0。
- `guide.json` 保持 6 行；CHAT/FRIEND 两行放 `guide-proposal.json`，待服务端白名单更新后正式导回。
- 敏感词库 10 → 220，政治/色情段为占位 token，广告/诈骗段为可直接使用的中文实词。
- `wave5-term-refs.json` 登记 24 条新词条引用，避免 `noOrphanTerms` 误报。

## 3. 门禁

| 门禁 | 结果 |
| --- | --- |
| `lab run-all` | **18/18**（新增 check-chat-content；check-wave4b-content 的 term 行数断言改为读实际表） |
| `config-loader test` | **85/85**，0 失败 0 错误 |
| `AcceptanceTest` wall 0/1/2/3 | 各 **2/2** 通过，隔离库 `sanguo_w5`，日志 `acceptance-wave5-wall0~3.txt` |
| `ExportMain` | const / term 导回成功，全量校验仅存量技能名警告 |
| Spine 官方解析器 | **34/34** 通过，12 槽 / 7 动作 / region 全命中 |

本地环境说明：新 worktree 缺 node 依赖，`protocol/` 与 `tools/asset-pipeline/spine/verify/` 各跑了一次 `npm ci`；依赖不进提交。

## 4. 已知事项与交接

1. **guide 白名单**：`CHAT`/`FRIEND` 需 Claude 加入 `GuideDef.FEATURES` 与 config-loader feature 白名单，之后内容线才能把提案导回权威表。
2. **敏感词正式词库**：政治/色情段当前为占位，需合规团队提供正式词库后替换并重启服务。
3. **活动 SIGNIN 窗口**：31 天窗口只有 7 档，第 8 天起全部进入补签；需产品确认是否保留长补签窗口或把窗口缩到 7 天。
4. **签到合并**：只出方案；实现时以波 1 `SigninService` 为唯一权威，活动页走适配层，保留每日任务 05:00 `signedSince` 语义。
5. **Spine 运行时接入**：本轮资产层完成；真正挥臂/摆腿需把客户端从 4 槽切到 12 槽骨架，并逐将微调 pivot。

## 5. 证据索引

- `doc/reports/2c-wave5-1-Spine四肢分层量产.md`
- `doc/reports/2c-wave5-2-社交内容扩表.md`
- `doc/reports/2c-wave5-3-活动3模板参数复核.md`
- `doc/contracts/wave5-chat-content-decisions.md`
- `doc/contracts/wave5-signin-merge-plan.md`
- `doc/assets/spine-limb/preview-all-34.png`
- `lab/reports/latest/all.json`
- `lab/reports/latest/check-chat-content.json`
