# 2a-wave2-1b · 擂台（arena）按内容线权威表收口

- 日期：2026-11-29
- 分支：`2a-wave2b`（基线 main `33d9b37`）
- 范围：`serve/game-server/src/main/java/com/game/wave2/arena/**`、`serve/game-server/src/main/resources/wave2/arena.json`（删除）、`serve/game-server/src/test/java/com/game/biz/ArenaServiceIntegrationTest.java`、本报告
- 状态：实现已收口，集成测试 10/10 绿（实测行见 §6）

## 0. 本次校验结论

1. **jar 内 provisional 表已删**：擂台配置只剩内容线的 `shared-config/arena.json` 一份真相，读不到就**启动即报错**。
2. **机器人阶梯改成「玩家锚定 + 表参数定形」**：中期玩家（实测 91.2 万战力）现在拿到 5 个围绕自己战力的机器人，最近的一档只差 **9.8%**；旧口径（绝对档位 10 万 ~ 48 万）下 ±30% 区间里一个都匹配不上。
3. **奖励方向确认无误**：胜 9830（coin30/silver1500）> 负 9831（coin5/silver300）；赛季名次档「**数组第 1 项 = 第 1 名**」（9832 → 9833 → 9834 逐档递减）。
4. **机器人阵容是真怪物**：80001~80005（DEMON，icon=mob_8000x），不是君主模板 9000x。
5. **对内容线的诉求**：表的 `botPowerBase` 是**绝对值**口径，与「围绕玩家生成」的实现**不一致**，请内容线拍板（§7）。

## 1. 起点：一个必须先说清的事实

**本工作目录 `game-2a-wave2b` 原本没有 arena 实现。**

基线 main `33d9b37` 只带了契约（`doc/contracts/wave2-arena-mail-rank.md`）、迁移（`V19__wave2_arena_mail.sql`）和内容线的权威表（`shared-config/arena.json`），
**没有 `com/game/wave2/arena/**`、没有 `wave2/arena.json`、没有 `ArenaServiceIntegrationTest`**。
arena 的实现落在另一个分支上：`2a-wave2`（commit `62f15fb`「2a-wave2: 擂台落地 + 修正两处档位方向 + 运营开关默认关」），而那个分支的树上**没有** `shared-config/arena.json`（权威表是内容线在 main 上落的）。

也就是说：**实现与权威表当时分在两个分支上**，谁也没跑在「实现 + 权威表」齐备的树上。

本次收口的处置：

1. 把 `2a-wave2` 的 arena 实现（5 个源文件）搬进本分支作为**收口底座**；
2. 在本分支上就地收口（删 provisional、改机器人口径、奖励方向、测试）。

**给集成方的提醒**：本分支的 `wave2/arena/**` 与 `2a-wave2` 的同名文件是 **add/add** 关系，合并时以**本分支为准**（本分支是收口后的版本）；
另外本分支没有 `protocol/arena.proto`、没有 `wave1/Wave1Mode.java` 的 41、也没有 `ws/WsCmd` 的 1200~1205（都不在本次范围内），如果集成方需要协议号段，请从 `2a-wave2` 那侧合。

## 2. 删掉 jar 内的 provisional 表

**处置**：

| 动作 | 位置 |
| --- | --- |
| 删除 | `serve/game-server/src/main/resources/wave2/arena.json`（jar 内副本，**两个 worktree 都已删**：本分支 + `game-2a-wave2`） |
| 改读法 | `ArenaConfig.java`：**只读** `shared-config/arena.json` |

**为什么**：内容线已经出了权威表，服务端 jar 里再留一份 provisional 就是**两份真相**。两份表一旦对不上，「服务端现在跑的是哪一份」就没人说得清——而过期的那份恰好是会出错的那份（机器人阶梯过期 ⇒ 中期玩家匹配不到对手）。**宁可起不来，也不能带着一份过期数据开打。**

**新的读取口径**（`ArenaConfig.java`）：

- 配置在**构造函数里就加载**（不是第一次用时懒加载）：表读不到、表坏了、行不对，都在服务起来之前炸，而不是等第一个玩家点开擂台才发现；
- 缺文件时报错文案：**「缺少 shared-config/arena.json（擂台配置归内容线）：<绝对路径>（jar 内已不再打包 provisional 副本；擂台配置只有内容线这一份真相）」**；
- 行不对时报错：「shared-config/arena.json 里一行配置都没有」/「……里没有 id=1 的配置行」。

> 注：波 1 的 `Wave1Config` 仍保留 jar 内 provisional 兜底（`wave1/*.json`）。**本次只收口 arena**——波 1 的表在不在同一轮收口范围内，请集成方另拍板（见 §8）。

## 3. 机器人阶梯：新口径（本次的主要工作）

### 3.1 老口径为什么不管用

权威表：`botPowerBase=100000`、`botPowerStep=20000`、`botCount=20` → 一条**绝对档位**阶梯，只覆盖 **10 万 ~ 48 万**战力。

而实测：验收机器人到第二道墙时 **41 级 / 373 万战力**，主线玩家随便过 100 万。
→ **中期玩家在 ±30% 区间里一个机器人都匹配不上**，只能打 1 级新号的机器人（那条阶梯 48 万就封顶）。

根因：阶梯的**锚点是表里的绝对值**，不是玩家。玩家越强，机器人离他越远。

### 3.2 新口径：玩家锚定 + 表参数定形

表的三个字段不再当绝对档位，而是当**形状参数**：

| 表字段 | 新口径里的角色 | 表值 |
| --- | --- | --- |
| `botPowerStep / botPowerBase` | **档间相对步长 r**（相邻两档的名义战力差 = 玩家战力的 20%） | 0.2 |
| `botCount` | **档数**（阶梯一共多少档） | 20 |
| 玩家现算战力 P | **锚点**（阶梯的尺度） | — |

- 第 i 档的**名义倍率** `m_i = 1 + (i − (N−1)/2) · r`，名义战力 = `P × m_i`；
- 名义倍率 ≤ 0 的档丢弃（不存在负战力的机器人），丢弃后**档号连续重排**；
- 实际战力 = 反解一个等级算出来的现值（匹配用实际战力，不是名义值）。

于是：**阶梯的形状只由表决定（与玩家无关），尺度由玩家战力决定**。
表值下的形状是 `0.1 / 0.3 / 0.5 / 0.7 / 0.9 / 1.1 / 1.3 / … / 2.9`（15 档），
所以**每个玩家**面前都有 0.7P、0.9P、1.1P、1.3P 这几档——**最近的一档必落在 ±30% 区间内**。

**四条硬要求逐条对上**：

| 要求 | 做法 |
| --- | --- |
| 围绕当前玩家战力生成 | 阶梯以 P 为中心铺开（见上） |
| 玩家战力超出表的绝对范围也要有对手 | 阶梯随 P 缩放，**没有绝对上限**；P=0（还没布阵）时退回表的绝对档位口径（`botPowerBase + 档 × botPowerStep`）当兜底，不让「没布阵」变成「没有对手」 |
| 同一玩家多次刷新稳定 | 阶梯是 P 的**纯函数**（无随机、无时间因子），缓存键就是 P；玩家战力变了（升级/换阵）阶梯跟着走——这是想要的行为 |
| 机器人 id 仍用负数 | `-(档号+1)` 不变；`arena_battle.defender_id` 仍记 **0** |

**发布规则**（没改）：先给实际战力落在 ±`matchRangePct`% 区间内的档，不够再按战力差补最近的档，补到至少 `MIN_BOT_OPPONENTS` 个（真人占满列表时不再塞机器人）。

### 3.3 实测（同一玩家一次刷新）

玩家战力 **911,701**（测试玩家：1 张武将卡 + 君主位，卡 40 级）：

| 机器人 id | 档号 | 名义倍率 | 实际战力 | 相对玩家 | 解出的等级 |
| --- | --- | --- | --- | --- | --- |
| -5 | 4 | 0.9 | 822,601 | 90.2% | 35 |
| -6 | 5 | 1.1 | 1,005,542 | 110.3% | 48 |
| -4 | 3 | 0.7 | 640,786 | 70.3% | 20 |
| -7 | 6 | 1.3 | 1,191,328 | 130.7% | 60 |
| -1 | 0 | 0.1 | 488,884 | 53.6% | 1 |

- **最近的一档差 9.8%**（822,601 vs 911,701）→ 落在 ±30% 内 ✓（旧口径下这里是「一个都匹配不上」）；
- 名义倍率与实际战力偏差 **< 0.6%**（等级反解足够准）；
- 榜尾那一档（-1，0.1P 名义 → 1 级，53.6%）是为了凑够 `MIN_BOT_OPPONENTS` 补的最近档——它比玩家弱得多，正是「1 级新号机器人」那一档，**只出现在榜尾**。

## 4. 奖励方向：确认

内容线已修正，服务端口径与之相符：

| 项 | 值 | 服务端口径 | 结论 |
| --- | --- | --- | --- |
| 胜者档 | `winDropId=9830`（coin30/silver1500） | 胜 → 发胜者档 | ✅ |
| 安慰档 | `loseDropId=9831`（coin5/silver300） | 负 → 发安慰档 | ✅ **胜 > 负**（打输不会比打赢拿得多） |
| 赛季名次档 | `seasonRewardDropIds=[9832,9833,9834]`（diamond100/60/30 + coin200/120/60，**递减**） | **数组第 1 项 = 第 1 名**（`ArenaSeasonService`：`tier = (rank−1)×档数/人数`，取 `drops.get(tier)`） | ✅ 1st→9832、2nd→9833、3rd→9834 |

测试里写死的旧 id（9801/9802、9810~9812）已全部改成新 id，断言方向同步改（1st 拿 9832、2nd 拿 9833、3rd 拿 9834）。

## 5. 机器人阵容：确认

机器人队伍取 `role.json` 里**按 id 升序的前 5 个 MONSTER**（`SharedConfig` 的 Map 是按 id 升序填的 `LinkedHashMap`，遍历顺序稳定）→ **80001~80005**，DEMON 阵营，icon `mob_8000x`。

**不是君主模板 9000x**（90001~90004 是 `roleType=LORD`，`isMonster()` 为 false，取不到）。
实测战报里的敌方单位：`cardId=80001/80002/80003/80004/80005`，`isLord=false`，`camp=DEMON` ✓（用例 `botLineupUsesRealMonstersNotLordTemplates` 断言 `role.isMonster()` 且 `cardId < 90000`）。

> 内容线已把 91~100 层的「君主模板当敌人」换成真怪物（8000x）——服务端这侧取的是 `role.json` 的怪物池，本来就不吃君主模板，这里只是确认。

## 6. 测试实测结果

跑法：

```
cd E:\youxiworkspace\game-2a-wave2b\serve
mvn -B test -pl game-server -am -Dtest=ArenaServiceIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false
```

**结果行**：

```
[INFO] Tests run: 10, Failures: 0, Errors: 0, Skipped: 0, Time elapsed: 11.04 s -- in com.game.biz.ArenaServiceIntegrationTest
[INFO] BUILD SUCCESS      （reactor: sanguo-server / sim-core / config-loader / protocol / game-server 全 SUCCESS，总 42.849 s）
```

10 条用例（新增 4 条标 ★）：

| 用例 | 覆盖 | 耗时 |
| --- | --- | --- |
| ★ `configComesFromContentLineAuthority` | 读的是权威表：modeId=41、winDropId=9830、loseDropId=9831、名次档 [9832,9833,9834]、botCount=20、seasonDays=7、dailyCount=5、matchRangePct=30；方向（胜>负、名次档递减）；**jar 内不再有 `wave2/arena.json`** | 0.02s |
| ★ `midGamePlayerGetsBotsAroundHisPower` | 中期玩家（91.2 万战力）拿到 5 个机器人，不是空榜；机器人 id 为负；每档落在玩家战力的 0.4~2 倍；**至少一档在 ±30% 内** | 0.08s |
| ★ `botLadderIsStableAcrossRefreshes` | 同一玩家两次刷新拿到同一批机器人（id + 战力 + 等级逐项相同） | 0.10s |
| ★ `botLineupUsesRealMonstersNotLordTemplates` | 战报里的敌方单位是 MONSTER（80001~80005），不是 9000x | 0.11s |
| `challengingBotStoresReportAndUpdatesScore` | 战报 battle_mode=41 / stage_id=0、积分按胜负增减、次数 +1、**奖励按 9830/9831 到账**、机器人对手在 `arena_battle` 记 defender_id=0 | 0.16s |
| `sameRidIsSettledOnlyOnce` | 同一 rid 重放只结算一次 | 0.12s |
| `dailyCountIsEnforced` | 每日 5 次用完被拒，且被拒不扣次数 | 2.67s |
| `frozenDefenseSurvivesOpponentReform` | 对手改阵后已冻结的防守阵不变 | 0.21s |
| `opponentsFallBackToBots` | 真人不足时用机器人填充（同服真人在档内也会出现） | 0.18s |
| `seasonSettlementPaysByRankAndOnlyOnce` | **第 1 名拿 9832、第 2 名拿 9833、第 3 名拿 9834**；重复结算不再发 | 0.19s |

> 说明：第一次跑挂在 `protocol` 模块的 protobuf 生成上（另一个 worker 同时在跑 maven，生成目录被踩），**重跑即绿**；此后复跑一次仍 10/10 绿（11.04 s）——与本次改动无关。

## 7. 对内容线的诉求：机器人基准口径

**表的 `botPowerBase` 是绝对值口径，与「围绕玩家生成」的实现不一致**，请内容线拍板：

- **现状**：表里 `botPowerBase=100000`、`botPowerStep=20000` 是绝对战力值；
  服务端现在把它当**形状参数**用——`botPowerStep / botPowerBase = 0.2` 取作**档间相对步长**，
  `botCount` 取作**档数**，阶梯的**锚点换成玩家现算战力**。
- **请二选一**：
  1. **改成百分比基准**（推荐）：表里直接给「档间相对步长」（如 `botStepPct=20`）+ 档数，服务端按字面读；
  2. **保留绝对值**：那就意味着服务端**不能**围绕玩家生成，中期玩家仍然匹配不到对手——
     这条路的落点是「机器人只给新号期用」，需要内容线明确接受这个玩法定位。

无论选哪条，**服务端这一侧都不再出现第二份表**（jar 内 provisional 已删），改表即改行为，不用改代码。

顺带两条（同一轮可以一起定）：

- `matchRangePct=30` 与 `botPowerStep/botPowerBase=0.2` 的关系：现在 ±30% 带内大约落得下 3~4 档（0.7P / 0.9P / 1.1P / 1.3P）。
  如果内容线希望榜上出现更多「贴脸」档位，把相对步长调小（10% 一档更密）即可，**不用改代码**。
- **名次档切分规则**目前仍是服务端自定的可复算规则（按名次等分成 `seasonRewardDropIds` 长度那么多档，同分共享名次）。
  内容线若要别的切法（比如固定名次段 1/2/3、10/20/50 名），请给规则，服务端照做。

## 8. 边界与遗留

**边界**

- 本次只动 arena 包 + arena 测试 + 本报告；`shared-config/**`（内容线的表）、`app/**`、`lab/**`、`serve/config-loader/**`、`serve/sim-core/**`、`wave1/**`、`wave2/mail/**`、`wave2/rank/**`、`ws/**`、`db/migration/**`、`protocol/*.proto` **一律没动**。
- **没有 git add / commit / push**。本分支工作区现状：新增 `wave2/arena/**`（5 个源文件）、新增/修改 `ArenaServiceIntegrationTest.java`、新增本报告；另有两个并行 worker 的改动（wave1/daily、mail、ws、protocol）在同一工作区，与本次范围不重叠。
- `game-2a-wave2` worktree 里只删了 `serve/game-server/src/main/resources/wave2/arena.json`（**未提交**，等集成方处置）。

**遗留 / 风险**

1. **add/add 冲突**：本分支的 `wave2/arena/**` 与 `2a-wave2` 同名文件冲突，合并时以本分支为准（§1）。
2. **本分支缺协议号段**：`protocol/arena.proto`、`Wave1Mode` 的 41、`WsCmd` 的 1200~1205 都不在本次范围（arena 的 REST 实现不依赖 proto），需要时从 `2a-wave2` 合。
3. **榜尾那一档仍可能偏弱**：凑 `MIN_BOT_OPPONENTS` 时会补最近档，低战力玩家面前可能出现「1 级机器人」（53.6% 战力那档）。等表里相对步长调小、或玩家战力再涨，这档会自然上移。
4. **机器人上限仍受怪物池约束**：怪物的属性成长曲线决定了「同一个玩家战力」能配到的最高档；玩家战力远超怪物池上限时，越高档会顶在同一个等级（实际战力相同）。本次没有改怪物表，属内容线范围。
5. **波 1 的 `Wave1Config` 仍有 jar 内 provisional 兜底**（`wave1/*.json`）：本次只收口 arena，波 1 要不要一起收口，请集成方拍板。
6. **赛季名次档切分规则**仍是服务端自定（§7）。
