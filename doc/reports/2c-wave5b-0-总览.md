# 波 5b 总览（WorkBuddy 内容线）

- 分支：`2c-wave5b`（基线 main `fb612a5`）　提交：见分支验证　日期：2026-11-30
- 任务书：计划 v2.1 §7「给 WorkBuddy（波 5b）」4 项全部完成

## 交付一览

| # | 任务 | 结论 |
| --- | --- | --- |
| 1 | **敏感词真词库【P0 红线】** | 220 占位符 → **225 条六类真词**（政治 39 / 辱华历史 32 / 色情 38 / 侮辱 43 / 赌博 33 / 诈骗导流 40），contains 口径抽检全过，集成测试 9/9，runner 加「占位符=0」防回退 |
| 2 | Spine 肢体 30 将全量 | 波 5 已量产合并（5+29 将、420/420 件 100% 良品），本波合并态官方解析器复验 **34/34**（12 槽 / 7 动作），无回归 |
| 3 | 签到合并配套表 | SIGNIN params 加 `authority=SIGNIN_SERVICE` + 镜像表声明 + `cycleDays=7` + 5 条补签/状态文案词条（18970~18974，term 820→825），enabled 保持 0 |
| 4 | 阶段 3 内容规划 | 评审稿 `doc/contracts/wave5b-stage3-content-plan.md`：11~15 章号段/墙位/剧情词条 + 第二批 30 卡（10041~10070）60 技能号段 20401~20460 |

## 门禁

`lab run-all` 18/18 · `check-chat-content` 30/30 · `SettleServiceIntegrationTest` 9/9（隔离库 sanguo_w5b）· `AcceptanceTest` 四墙各 2/2 · Spine 解析器 34/34

## 报告索引

- `doc/reports/2c-wave5b-1-敏感词真词库.md`
- `doc/reports/2c-wave5b-2-签到配套与Spine复验与阶段3规划.md`
- `doc/contracts/wave5b-stage3-content-plan.md`
- 验证日志：`doc/reports/sensitive-word-test-wave5b.txt`、`doc/reports/acceptance-wave5b-wall0~3.txt`、`doc/reports/spine-limb-verify-wave5b.txt`

## 交接

- **Claude**：签到合并按 `wave5-signin-merge-plan.md` 实现适配分支后，把 SIGNIN `enabled` 翻 1；刷公网时词库随 jar+config 同刷。
- **MiniMax/波 6**：AcceptanceTest `wall-index` 扩枚举（新增 ch12-3/ch15-3 两面墙）。
- **用户拍板**：① 11~15 章怪物等级维持 106 还是随第二批卡上调；② 第二批 30 卡阵容分布（规划 §3.2）；③ SIGNIN 31 天窗口 vs 7 天循环的口径。
- **合规复核**：真词库为内容线基线，上线前建议合规团队过一遍政治/历史类收词宽严。
