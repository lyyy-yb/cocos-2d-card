# 2a 波 2 收口（擂台 / WS cmd 迁移 / 真 Redis / 周期接缝 / mail 鉴权）

- 日期：2026-11-29
- 分支：`2a-wave2b`（worktree `E:\youxiworkspace\game-2a-wave2b`，基线 main `33d9b37` = 波 1.5 + 波 2 上半集成态）
- 五件事全部落地；全量回归 **270 条 0 失败**

---

## 一、五项交付总览

| # | 事 | 状态 | 关键数字 | 报告 |
| --- | --- | --- | --- | --- |
| 1 | **擂台收口**（按 WorkBuddy 已出的 `arena.json`） | ✅ | 10/10 用例 | `2a-wave2-1b-擂台收口.md` |
| 2 | **WS cmd 16 个迁移实现** | ✅ | 16 个 cmd **全部 code=0**；未知 cmd 50100 | `2a-wave2-4-WS-cmd迁移.md` |
| 3 | **风险 #7 真 Redis 实测** | ✅ | 3/3 用例（Skipped: 0） | `2a-wave2-7-真Redis实测.md` |
| 4 | **风险 #9 每日任务周期接缝** | ✅ | 13/13 用例 + 红测反证 3/3 失败 | `2a-wave2-6-每日任务周期接缝.md` |
| 5 | **mail 鉴权负向测试** | ✅ | 15/15 用例 | `2a-wave2-5-mail鉴权负向测试.md` |

---

## 二、擂台收口

**内容线的权威表上位**：服务端自造的 jar 内 provisional（`wave2/arena.json`）**已删除**；
现在只读 `shared-config/arena.json`，读不到就**启动即报错**——
用一份过期数据跑起来，比起不来危险得多。

**机器人阶梯重做（本次主要工作）**：表的 `botPowerBase=100000 / botPowerStep=20000 / botCount=20`
是**绝对值**口径，只覆盖 10 万~48 万战力；而中期玩家（41 级 / 373 万战力）在 ±30% 区间里
**一个机器人都匹配不上**。改成：**阶梯形状由表决定、尺度由玩家决定**——
名义倍率 `m_i = 1 + (i − (N−1)/2)·r`，名义战力 = 玩家战力 × 倍率；
玩家超出表的绝对范围也有对手，阶梯是玩家战力的**纯函数**（同一玩家多次刷新稳定）。

实测（玩家 911,701 战力 → 5 个机器人）：`-5/822,601(90.2%)`、`-6/1,005,542(110.3%)`、
`-4/640,786(70.3%)`、`-7/1,191,328(130.7%)`、`-1/488,884(53.6%)`——
**最近一档差 9.8%**（旧口径这里是「一个都匹配不上」），名义与实际偏差 < 0.6%。

**奖励方向确认**（内容线已修正）：胜 9830（coin30/silver1500）> 负 9831（coin5/silver300）✓；
名次档 `[9832, 9833, 9834]`（diamond100/60/30）**递减** ✓，代码口径是「数组第 1 项 = 第 1 名」。

---

## 三、WS cmd 16 个迁移

`protocol/wave1.proto`（新增，16 对 Request/Response）+ `WsCommandRouter` 加 16 个 case。
**16 个全部走到 `code=0` 成功路径**，没有只验到错误码的。

| cmd | 结果 | cmd | 结果 |
| --- | --- | --- | --- |
| 1110 | 副本列表 | 1150 | 20 条成就 |
| 1111 | WIN 3 回合，battleMode=11 | 1151 | achievementId=1 领奖 |
| 1112 | staminaCost=6，attempts=2 | 1160 | canSign=true，makeupAvailable=true |
| 1120 | maxFloor=100，floors 100 条 | 1161 | signDays=1，day=1 |
| 1121 | WIN 2 回合，battleMode=21，层 1→2 | 1162 | 补签 makeup=true，扣 50 |
| 1130 | 3 个 Boss + 排行 | 1170 | 5 档宝箱 |
| 1131 | bossId=3（openDays 匹配），damage=57 计入血条 | 1171 | boxId=1，activity=20 |
| 1140 | 10 条任务，第 5/6 条可领 | 1999 | **50100 ERR_NOT_MIGRATED** |

**幂等实测**：同 rid 第 1、2 次的 rewards 与 balances 逐项相同；换 rid 第 3 次 → 50000；
`daily_task_record` 该任务行数 = 1，`idem_record` 该 rid 只有 1 行。

**遗留**（有意没做）：副本/塔/Boss 的 REST 响应里**没有** `playerPower`/`enemyPower`/`hints`
（那是主线 1060 路径特有的），所以 proto 也没加——**没有的字段补成 0 反而误导客户端**；
要加得先在 `BattleService#challengeWave1` 补齐。

---

## 四、真 Redis 实测（风险 #7 关闭）

服务器 Redis 只绑 127.0.0.1 → 用 `ssh -L 16379:127.0.0.1:6379` 隧道，
**跑在 db15**（db0 是线上热榜库，零写入，实测后两库 `rank:*` 都为空）。

- 写榜落 Redis ✓、读榜 `source=REDIS` ✓、名次与分数 ✓
- `rebuild` 从 MySQL 灌回 Redis ✓（清掉热榜后重建仍能读出来）
- **并列名次口径 Redis 与 MySQL 一致**（1、2、2、4）

**两条安全闸写进测试**：连不上 → **跳过**（不是失败，但「Skipped」= 没验到，不能当绿看）；
**拒绝在 db0 上跑**（断言，不是注释）。

**实测暴露的真问题：热榜只有写进去的人才在榜上。**
写榜点是「战力变化时」，所以上线瞬间老玩家的战力一个都不在 Redis 里，榜会显示成
「只有刚动过的人」——看起来像功能坏了。
**处置：上线清单加一条——部署后按服 rebuild 一次**（`POST /api/rank/rebuild`，cmd 1212）。

---

## 五、每日任务周期接缝（风险 #9 关闭）

**问题**：周期按 05:00 切（内容表「每天 05:00 重置」），但计数窗口按**自然日 00:00** 切 →
两个方向的后果：00:00~05:00 做的事被前后两个周期**各算一次**（活跃度提前够到宝箱档位）；
23:50 做的事在次日 00:00 后**不在窗口里**了，而周期还没关 → 玩家看到「进度 0」的任务。

**方案**：**计数窗口 = 周期窗口**（都按 05:00 切）。
理由：① 内容表写死「每天 05:00 重置」；② 周期改回自然日会与内容表冲突；
③ 只在切换时对齐仍会重复计数。

**红测反证**：把窗口临时改回自然日零点 → **3/3 失败**（分别命中「重复计数」「白丢」「窗口起点」）。

**已知仍不一致**（未改，写在报告里）：
1. **签到仍是自然月 + 自然日「今天」** → 与每日任务 05:00 口径在 00:00~05:00 错开一天。
   **建议内容线短期避免在每日任务里用 `SIGNIN` 条件**（否则「今天签没签」与面板对不上）；
   改签到口径会牵动补签与跨月补签，不适合本轮动。
2. **运营日报若仍按自然日统计会差 5 小时**。
3. `Wave1Time.todayPeriod()`（自然日）仍被副本/塔/Boss 使用，不要动。

---

## 六、mail 鉴权负向测试

15/15 用例通过（MockMvc 走真实 HTTP + 真实异常处理）。鉴权现状口径：

| 场景 | `game.ops-token` | `X-Ops-Token` | 码 | 邮件是否发出 |
| --- | --- | --- | --- | --- |
| 未配置令牌 | 属性不存在 | 任意 / 不带 | **40302** | 否 |
| 配置为空串 | `""` | 任意 | **40302** | 否 |
| 错令牌 | 已配置 | 错值 | **40302** | 否 |
| 缺令牌头 | 已配置 | 不带 | **40302** | 否 |
| 空串令牌 | 已配置 | `""` | **40302** | 否 |
| 正确令牌 | 已配置 | 正确值 | 0 | 是 |
| 越权面 | 已配置 | 正确值 + 普通玩家 | 0 | 是 ← **过渡方案的已知边界** |

- 「未配置」与「配置为空串」**等价**（注入值都是空串）；
- 令牌比较**不能被旁路**（大小写 / 首尾空格 / 中间空格 / 多一个字符全部拒绝；头名大小写按 HTTP 规范不敏感，不是漏洞）；
- **越权面存在**：任何登录玩家带对令牌就能发信（含全服广播）。这是过渡方案的已知边界，
  已用断言把现状钉住，等阶段 3 GM 系统收口。

### 顺带修掉：错误码撞号

`FORBIDDEN` 原本是 **40300**，而 40300 已经是 `FEATURE_LOCKED`（功能未开放）——
客户端分不出「这个功能没开」和「你的令牌不对」，两个引导完全不同。
**已把 `FORBIDDEN` 挪到 40302**（40301 被 `BATTLE_REPORT_FORBIDDEN` 占用），
并在 `protocol/error.proto` 追加 `ERR_FORBIDDEN = 40302`。

---

## 七、本轮新发现 / 待办

| # | 事项 | 归属 | 状态 |
| --- | --- | --- | --- |
| 1 | **上线后必须按服 rebuild 一次**，否则热榜只有「改过战力的人」 | 运维（上线清单） | 🟠 新增 |
| 2 | 机器人阶梯的表口径：`botPowerBase` 是绝对值，与「围绕玩家生成」的实现不一致 | 内容线 | 🟠 待拍板（① 改百分比基准 ② 明确机器人只给新号期用） |
| 3 | 赛季名次档的**切分规则**（按名次等分 N 档？）契约未给 | 内容线 | 🟡 |
| 4 | 签到周期与每日任务 05:00 口径错开 | 内容线（短期别用 SIGNIN 条件） | 🟡 |
| 5 | 运营日报按自然日统计会差 5 小时 | 运营 | 🟡 |
| 6 | 经验副本无 exp / 装备副本 drop 无装备道具 | 内容线 | 🟠（沿用上轮） |
| 7 | `playerPower`/`enemyPower`/`hints` 没进波 1 的 proto（REST 里本来就没有） | MiniMax | 🟡 要加得先补 `challengeWave1` |
| 8 | 客户端改通道选择逻辑（WS 优先 / REST 兜底）不在服务端范围 | Claude | 🟡 |

---

## 八、复现

```powershell
cd E:\youxiworkspace\game-2a-wave2b\serve

# 全量
mvn -B -pl game-server -am test

# 擂台 / WS cmd / mail 鉴权 / 周期接缝
mvn -B test -pl game-server -am -Dtest=ArenaServiceIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false
mvn -B test -pl game-server -am -Dtest=Wave1WsCmdIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false
mvn -B test -pl game-server -am -Dtest=MailOpsTokenAuthIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false
mvn -B test -pl game-server -am -Dtest=DailyTaskAchievementSigninIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false

# 真 Redis（要隧道，见报告 §2）
ssh -N -L 16379:127.0.0.1:6379 root@8.145.55.171
mvn -B test -pl game-server -am -Dtest=RankRedisLiveIntegrationTest `
  -Dsurefire.failIfNoSpecifiedTests=false `
  -Dspring.data.redis.host=127.0.0.1 -Dspring.data.redis.port=16379 `
  -Dspring.data.redis.password=<password> -Dspring.data.redis.database=15
```

> PowerShell 下 `-Dxxx=yyy` **必须带引号**，否则报 `Unknown lifecycle phase`；
> surefire 多测试类分隔符是 **逗号**不是 `+`。