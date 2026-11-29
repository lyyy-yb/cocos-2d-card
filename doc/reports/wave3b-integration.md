# 波 3b 收口三方集成报告

- 结论：**通过**。MiniMax 暂停额度（本轮起任务转 Claude + WorkBuddy），其 `2a-wave3b` 交付照常验证合入。两线零代码冲突（唯一交集 `version.json` git 自动合并且行数口径全对齐）；合并态 1 个真测试缺陷 + 7 处内容规模断言过时，全部修复；全量 687/687（3 跳过为 Redis 实测守卫）+ CI 门禁 7/7 + lab 14/14 + 契约指纹 25/25 + 客户端 58 绿。
- 日期：2026-11-29
- 分支：主线（`2a-wave3b` → `2c-wave3b` → 合并态修复）

## 1. 合入内容

| 线 | 交付 | 合入提交 |
|---|---|---|
| MiniMax `2a-wave3b`（10 提交 + 3 子工作树） | 商业化领取模板（首充/月卡每日领/成长基金按等级/VIP 权益/限时礼包）；订单回调幂等负向测试 10 例；活动 3 模板落地（签到/累充/兑换）；主线墙口径；DropDef 权重 schema 提单；回调金额校验修复（D-01）+ 游客并发冷启 + 验收基线抖动分析 | `9ac1519` |
| WorkBuddy `2c-wave3b` | 主线 5~10 章 6 章 18 关（墙 603/803/1003 按考阵容口径）；30 卡 60 技能 30 buff 出表；商业化文案词条与活动参数填数；AI 美术 | `7822ad5` |

两线基于 `af019c9`，各自 worktree 干净、自测全绿后才交；`version.json` 是唯一双方都推进的文件，自动合并结果与全部表行数交叉验证一致（person 40 / role 62 / skill 139 / buff 67 / chapter 10 / stage 30 / term 748 / drop 296）。

## 2. 合并态特有问题（两线各自绿、合起来红）

| # | 问题 | 根因 | 处置 |
|---|---|---|---|
| 1 | `PipelineTest.personRoundTripIsByteIdentical` 红：WorkBuddy 新加的 30 行 person（511~540）是紧凑单行排版，老 10 行是展开多行——混合排版表首次出现 | 测试 `assertRoundTrip` 调的是 `JsonTableWriter` 4 参重载，丢掉了 `existing.rowCompact()` 逐行排版标志；真实导出路径 `ExportMain` 一直是 5 参。person 表此前全展开，表级标志恰好蒙对，worktree 3b 没暴露 | 测试改为与 `ExportMain` 同参（带上 `rowCompact()`）——不是放宽断言，反而补上了逐行混排保真的覆盖；修的是测试偏离生产路径这个潜伏缺陷 |
| 2 | 7 处内容规模断言写死波 3b 之前的口径（这些断言本就是"行数变了，同步更新"的变更探测器） | 波 3b 内容扩容的正确结果：武将 10→40（loader）/ 32→62（ContentV1）/ 关卡 12→30（loader + BattleService）/ 技能 79→139（ContentV1 + SkillAssembler）/ buff 37→67（SkillAssembler） | 逐处更新到新口径，语义不变 |

## 3. 契约指纹同步

`lab/contracts` 的 manifest/baseline 冻结在阶段 1 收口（`c89f19f`），波 1~3b 期间契约合法演进（`Cmd.ts` +27 cmd 常量、`auth/error.proto` 新错误码、新增 arena/mail/rank/wave1 四张 proto、`version.json` 三线递进）。按 README"确认合法变更后重新生成"流程：刷新 `proto-snapshot/auth.proto`、`error.proto`，baseline 刷新至合并态 `7822ad5`，manifest 重生成 **21→25 项**，`verify-snapshot` 25/25 一致。

## 4. 门禁终态

- 服务端 `mvn test` 全模块 **687/687**（skipped 3 = RankRedis 实测 `assumeTrue` 守卫，无 Redis 环境按设计跳过）
- `scripts/ci.sh` **7/7**：编译零告警 / 全量测试 / 确定性 / 对拍正向 / 对拍负向 / 配置全表校验 / 版本对齐
- lab `run-all.cjs` **14/14**（含新增 `check-wave3b-mainline`、`check-wave3b-content`）
- 契约 `verify-snapshot` **25/25**
- 客户端 `npm test` **58 绿**（6 跳过为浏览器环境专属用例，1 个文件按设计跳过）
- 配置校验器输出的 BUFF/DEBUFF type 警告为既有非阻断提示（技能效果语义提醒，不是本轮引入）

## 5. 遗留

- MiniMax 额度暂停期间，其排期任务由 Claude 与 WorkBuddy 分担；恢复时间等用户通知。
- 波 3b 新增 30 卡的立绘仍为 `placeholder: true`，AI 美术产出后按资产管线替换（WorkBuddy 线已有出表登记）。

## 6. 协作分工（本阶段起）

| 方 | 负责 |
|---|---|
| Claude | 客户端 + 集成验证（本轮） |
| WorkBuddy | lab + 内容 |
| MiniMax | 暂停，恢复待通知 |
