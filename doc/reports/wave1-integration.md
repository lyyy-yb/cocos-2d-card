# 波 1 三方集成报告

- 结论：**通过**。三方交付零代码冲突合入；两处集成问题（配置契约撞车、403 墙临界态）均已定位并修复；全量 505 测试绿。main = `6ace15d`。
- 日期：2026-11-29
- 集成分支：`integration/wave1`（合入 `2a-v2-review` → `2a-wave1` → `2c-wave1` → 对齐修复 `460f4d3`）

## 1. 合入内容

| 线 | 交付 | 验证 |
|---|---|---|
| MiniMax `2a-v2-review` | 第二轮部署复核（sha256 同源）+ 阵容修复 REST 复现 + 数值终态独立复验 | **与 Claude 2c-3-retry 逐位一致**（50.0%/50.4%/-0.4pp/10.40%）——数值终态双人确认 |
| MiniMax `2a-wave1` | 副本 3 种 / 试炼塔 100 层 / 世界 Boss / 每日任务·成就·签到 服务端，共用骨架（一份战报装配、配置双层、Asia/Shanghai 周期），9 张表 V15~V17，3 个真实战报 fixtures | 五个新测试类 32 条绿；fixtures checksum 16/16 |
| WorkBuddy `2c-wave1` | 词条缺口收尾（mock 占位 id 修正 + 词条覆盖常驻校验）、波 1 内容表 7 张（dungeon/tower/world-boss/achievement/daily-task/signin + 124 词条 + 136 drop 行）、验收机器人扩展、UI/出图工具吸收 | 内容表校验 OK；lab 7/7 |

## 2. 集成发现与处置

### 2.1 配置契约撞车（两线并行各写一套 schema）
- **现象**：合并后 Spring 上下文启动失败——`AchievementService` 读到内容线 `achievement.json` 但找不到 `type` 字段。全量 80+ Errors。
- **根因**：服务端 provisional 用 `{modes:[...]}`/`rewards:[{key,count}]`/`name`/modeId 2~6/`worldboss`；内容线用 `{rows:[...]}`/`dropId`/`nameTerm`/modeId 11~31/`world-boss`。双方没以对方字段为准。
- **裁决**：以内容线权威表为准（Excel 导表 + 词条 + dropId 正规链路），服务端读取器适配。由 subagent 执行：7 Def + 6 Service + `Wave1Mode` + `Wave1Config` + 新增 `Wave1Progress`（cond→进度映射）+ `BattleService.Wave1Enemy`（显式 hp/atk/def 覆盖）+ 5 测试类断言。报告 `2a-wave1-config-alignment.md`。
- **教训**：并行开发前必须先冻结**配置 schema**（字段名/容器/文件名/modeId），不是只冻结 proto。

### 2.2 403 第二道墙临界态
- **现象**：AcceptanceTest `403 6 号首战赢 2~4 个`随机翻面（判据 ≤1）。MiniMax 昨日复验 6/6 失败是运气。
- **根因**：def_const 20000→6000 后 403 从"考阵容"变"考数值"，三法术阵容 38 级刚好打一半；断言阈值在临界态下是"假红制造机"（同 1a-4 对尾部延迟的结论）。
- **处置**：403 敌人 38→**40** 级。两次 AcceptanceTest 全绿：35~42 级开打、35~43 级过墙、输 0~9 次、1.4~3.1 天；第一道墙 203 不受影响。全量 505/505（`secondWallNeedsMagic` 不再翻面）。

### 2.3 其它
- `[词条100]` 是 mock 占位非真实缺口（WorkBuddy 实测纠正了计划描述），已修 + 加常驻校验 `check-term-coverage.cjs`。
- 本机 MySQL root 空密码可用 → 本地服务端路线通（之前误判不可用）。

## 3. 门禁终态
服务端 **505/505** / 客户端 58 / lab **7/7**（新增 wave1-balance）/ 资产 7 / UI 校验 / 波 1 内容表 / 词条覆盖 412 条——全绿。

## 4. 对齐遗留（已写进 2a-wave1-config-alignment §八，转下一轮）
1. 塔 91~100 层 10 个 enemyRoles 九宫格截前 9（内容线确认是否故意）
2. 君主模板 90001~90003 被当敌人（camp=ANY 按 DEMON 计）
3. 副本 `unlockLevel` 只下发不拦截；无 exp 字段；装备副本不发装备
4. 世界 Boss `openDays` 不拦截、`rankDropIds` 不结算、全服共享血条未实现
5. 每日任务"当日累计"实为终身累计（无按天计数表）
6. 签到补签/活跃度宝箱/七日未接；`term-wave1.json` 未被 ConfigLoader 合并（词条覆盖校验单独读它）
7. 副本扫荡未做（MiniMax 建议下一波）

## 5. 新接口（REST only，未分配 WS cmd）
`/api/dungeon/{list,challenge}`、`/api/tower/{info,challenge}`、`/api/worldboss/{list,challenge}`、`/api/daily-task/{list,claim}`、`/api/achievement/{list,claim}`、`/api/signin/{state,claim}`——客户端走 REST fallback 可直接接；WS cmd 随波 2 契约冻结一起分配。
