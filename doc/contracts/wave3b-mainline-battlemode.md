# 波 3b 主线 5~10 章：BattleMode 口径与墙位声明契约（MiniMax → 内容线）

- 发出方：MiniMax（服务端业务实现 + 资产线）
- 接收方：WorkBuddy（内容数据线）
- 分支：`2a-wave3b`（基线 main `af019c9`）
- 状态：**服务端侧已实现并可验收**；内容线把 18 关进表后即生效
- 关联文档：`doc/contracts/wave25-mainline-5-10-plan.md`、`doc/assets/mainline-5-10-proposal.json`、`doc/contracts/wave3-commerce-content-review.md`

---

## 0. 三句话结论

1. **主线 5~10 章（含第 3 / 4 道墙 703 / 1003）一律走 BattleMode PVE = modeId 1**，与现网 203 / 403 完全同口径，不新增玩法模式。
2. **墙位改由配置显式声明**：`stage.json` 行内新增可选字段 `"wall": true`。服务端不再用「偶数章末关」公式推墙。
3. **不新增「必须带法术」之类的判据**：失败归因已由引擎既有归因码覆盖（`POWER` / `NEED_MAGIC` / `NEED_PHYSICAL` / `LINEUP`），再加一条独立判据会与引擎归因重复、且两边给玩家的说法会打架。

---

## 1. 为什么墙位必须改成配置声明（本契约最重要的一条）

内容线的墙位规划是：

| 墙 | 关卡 | 所属章 | 章的奇偶 |
|---|---|---|---|
| 1 | 203 | 第 2 章 | 偶 |
| 2 | 403 | 第 4 章 | 偶 |
| 3 | 703 | 第 7 章 | **奇** |
| 4 | 1003 | 第 10 章 | 偶 |

旧公式「偶数章的最后一关」在 5~10 章进表后会推出 **603 / 803** —— 错的关卡。而且错得**静悄悄**：墙照样推得出来，推出来的不是那一关；验收照样能跑完、照样能变绿，只是基线换到了错误的墙上。

这类错没有任何机制能自动发现：跑绿了 ≠ 跑对了。所以改成配置声明。

### 1.1 服务端已经做了什么

| 位置 | 改动 |
|---|---|
| `serve/config-loader/src/main/java/com/game/config/StageDef.java` | 新增可选字段 `boolean wall`（行内 `"wall": true`），老行没有该字段时按 `false` 解析 |
| `serve/config-loader/src/main/java/com/game/config/ConfigValidator.java` | `validateStages` 增加规则：`wall=true` 的关卡**必须是本章最后一关**（`order` = 本章最大 `order`），否则启动期直接报配置错误 |
| `serve/game-server/src/test/java/com/game/biz/AcceptanceTest.java` | `resolveWalls()` 改为**显式声明优先**：表里只要有任意一行声明 `wall:true`，就**完全以声明为准**（不是与公式取并集）；一行都没声明时回退旧公式 |
| 同上 | 新增 `wallsAreChapterGates()`：断言每道墙都是章末关、每章至多一道（只查结构，不跑战斗） |
| 同上 | 新增 `-Dgame.acceptance.wall-index=N`（0 = 第一道墙，默认 1 = 第二道墙）：内容线进表后用它把验收推到 703 / 1003，不用改代码 |

### 1.2 为什么保留公式回退

`shared-config/stage.json` 现在**还没有** `wall:true`。内容线进表之前，验收基线必须还是 203 / 403 —— 不能因为服务端先改了表结构，验收基线就漂了。所以：

- 表里**一行都没声明** → 回退旧公式（现状不变）；
- 表里**有任意一行声明** → **完全以声明为准**。

### 1.3 漏标的后果（内容线务必注意）

显式声明是**覆盖**而不是**并集**。内容线进表时如果只标了 703 / 1003、忘了标 203 / 403，那么 203 / 403 会**静默退出验收基线**——不报错、不告警，只是少验了两道墙。

**所以：203 / 403 / 703 / 1003 四行必须全部标 `"wall": true`。**

---

## 2. BattleMode 口径（回答内容线的第 1 问）

### 2.1 703 / 1003 走哪个 modeId

**modeId = 1（`Wave1Mode.PVE`）**，与 203 / 403 同口径。

依据：

- `serve/game-server/src/main/java/com/game/wave1/Wave1Mode.java:27` —— `PVE = 1`；
- `serve/game-server/src/main/java/com/game/biz/BattleService.java:80` —— 主线开战走 `BattleService.challenge`，战报按 `BATTLE_MODE_PVE` 落库；
- 主线是**单敌对方、全灭即胜**的 PVE 规则，副本 / 试炼塔 / 世界 Boss / 擂台各有自己的 `modeId` 与胜负规则（`Wave1Mode` 里已列全），主线墙没有理由换规则。

**没有新增 modeId，也没有给 `stage.json` 加 `modeId` 列**：加一个「永远等于 1」的字段只会多一个能被配错的开关——内容线哪天一填错，墙就会用副本的规则打，验收会莫名其妙。

### 2.2 「必须带法术」之类的判据（回答内容线的第 2 问）

**不新增。**

主线的战斗失败已经有一套现成的归因（`serve/game-server/src/main/java/com/game/biz/BattleService.java:385` 起的 `lossHints`）：

| 归因码 | 含义 |
|---|---|
| `POWER` | 我方战力低于敌方 |
| `NEED_MAGIC` / `NEED_PHYSICAL` | 敌方某种防御是另一种的 2 倍以上 → 物理队 / 法术队要换 |
| `LINEUP` | 以上都不是，问题在站位 / 阵营 / 技能搭配 |

这三个码已经把「这关要带法术」这件事说清楚了，而且是在**真实战斗结果**上判的，比一条预先写死的配置判据更准。再加一条「墙必须带法术」会有两个问题：

1. 判据与归因重复，玩家会被两套说法指引；
2. 判据是**事前**的静态检查，它会把「战力够但站位错」这类真正该练的失败，也拦成「你没带法术」。

所以：墙 = 靠养成 / 调阵容打赢的关卡，判据是**打不过时看归因码**，不是**打之前先满足某条配置**。

---

## 3. 内容线进表清单（照做即可）

1. `shared-config/stage.json` 新增 18 行：501~503 / 601~603 / 701~703 / 801~803 / 901~903 / 1001~1003，数值照 `doc/assets/mainline-5-10-proposal.json`；
2. **`stage.json` 的 203 / 403 / 703 / 1003 四行全部加 `"wall": true`**（见 §1.3，这是最容易漏的一步）；
3. `shared-config/chapter.json` 新增第 5~10 章 6 行（章节名词条 `CHAPTER_NAME` 12005~12010）；
4. 词条：关卡名 `STAGE_NAME` 13013~13030、剧情 `PLOT` 15011~15022，走 `config-excel/term.xlsx` → `ExportMain`；
5. 掉落：首通 / 重复 5001~5030、挂机 9016~9033，走 `config-excel/drop.xlsx` → `ExportMain`；
6. `shared-config/version.json` 的 `tables.stage.rows` 改 12 → 30、`tables.chapter.rows` 改 4 → 10（导表工具生成，别手改）；
7. `check-wave1-content.cjs` 的 stage / chapter 行数断言同步调整（内容线跟进）。

服务端侧**不需要**再改任何代码就能吃下这 18 关 —— `StageDef` 的新字段是可选的，老行照样解析。

---

## 4. 验收怎么跑到新墙

进表之后：

```bash
cd serve
mvn -B test -pl game-server -am "-Dtest=AcceptanceTest" "-Dsurefire.failIfNoSpecifiedTests=false"

# 验第 3 道墙（703）：把验收目标从第 2 道墙推到第 3 道墙
mvn -B test -pl game-server -am "-Dtest=AcceptanceTest" "-Dgame.acceptance.wall-index=2" "-Dsurefire.failIfNoSpecifiedTests=false"

# 验第 4 道墙（1003）
mvn -B test -pl game-server -am "-Dtest=AcceptanceTest" "-Dgame.acceptance.wall-index=3" "-Dsurefire.failIfNoSpecifiedTests=false"
```

默认口径（`wall-index=1`）不变，还是推到第二道墙——跑的时间和以前一样，验收基线不会因为这次改动而变慢或变红。

---

## 5. 未做的事 / 风险

### 5.1 服务端本轮**没做**的

- 没把 18 关写进 `shared-config/stage.json`（那是内容线的表与数值）；
- 没给主线加新的 `modeId`（结论是沿用 PVE = 1，见 §2.1）；
- 没做「墙必须带法术」这类事前判据（理由见 §2.2）；
- 没改 `lab/**` 的门禁脚本（归内容线，见 §3 第 7 条）。

### 5.2 风险

| 风险 | 影响 | 缓解 |
|---|---|---|
| 内容线漏标 `wall:true` | 该墙静默退出验收基线 | §1.3 已写明；服务端侧有 `wallsAreChapterGates()` 结构断言兜底一部分 |
| 显式声明与公式混用（只标一半） | 墙集合与预期不一致 | 契约要求四行全标；验收断言墙数 ≥ 2 且逐墙是章末关 |
| `wall=true` 标在非章末关 | 启动期 `ConfigValidator` 报配置错误 | 已在校验器里实现 |
| 墙位前移（内容线临时改章数） | 验收基线的关卡号漂移 | 墙由配置声明，改配置就会在报告里显示来源（`wallSource`） |

---

## 6. 与既有文档的关系

- `doc/contracts/wave25-mainline-5-10-plan.md` §5「交接给 MiniMax」的两问，本文件即答复：
  1. 第 3 / 4 道墙的 modeId → **1（PVE）**，见 §2.1；
  2. 「墙需要『必须带法术』之类的判据」→ **不需要**，见 §2.2；
- 该规划文档的「状态：PROPOSAL，未进表」在内容线完成 §3 清单后即可改口。
