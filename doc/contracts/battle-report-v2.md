# 战报 v2 契约冻结稿（battle-report-v2）

> 版本 v1.0（冻结稿）｜ 2026-11-28 ｜ Owner：MiniMax（1a-server-battle）
> 设计来源：`doc/10-战斗引擎扩展设计.md` §4~§8
> 状态：**阶段 1 开发期冻结**。冻结期内只允许「追加」，见 §9。
> 消费方：Claude（客户端播放器 / 战报页）、WorkBuddy（契约实验室）、Codex（战报播放器）

---

## 0. 总则

### 0.1 本稿冻结了什么

| # | 对象 | 冻结内容 |
|---|---|---|
| 1 | `battle.BattleReport` | 字段号 / 类型，**一字不改** |
| 2 | `battle.UnitSnapshot` | 字段号 / 类型，**一字不改** |
| 3 | `battle.BattleLog` / `battle.Hurt` | 字段号 / 类型，**一字不改** |
| 4 | 扁平事件流（战报 `events`） | 事件类型词表 + 每类字段集 + canonical 串规则 |
| 5 | checksum 算法 | FNV-1a-64，参数与拼接规则 |
| 6 | HURT_TYPE 全表（28 种）+ `params` 语义 | 见 §3 |
| 7 | v2 枚举冻结值 | 效果 10 / 触发 15 / 目标 22 / Buff state 13，见 §4 |
| 8 | replay / recent 接口 | 请求响应 message + cmd 号，见 §6 |
| 9 | fixtures 格式 | 见 §7 |

### 0.2 三条不可破的规矩

1. **禁 map**：protobuf `map<>` 字段一律禁止。map 的序列化顺序在 Java 端不确定，
   跨语言 checksum 对拍必红。需要键值集合用 `repeated XxxEntry { key; value }`，生成后按 key 排序。
2. **不改旧字段号**：新增字段只能用新字段号；旧字段号、旧字段名、旧语义都不动。
   重大变化**开新 message**（如 `BattleReportV1` 与 `BattleReport` 并存）。
3. **大整数走字符串**：Java `long` 超出 JS 安全整数范围（2^53），
   `seed` / `checksum` 一律以 **string** 在 JSON 里传输。
   （proto 里的 `int64` 由 protobuf 二进制承载，不存在这个问题。）

---

## 1. proto 契约

### 1.1 沿用（阶段 0 落盘，本稿不改一字）

```protobuf
message UnitSnapshot {
  string unit_id = 1; int32 side = 2; int32 slot = 3; int32 card_id = 4;
  int64 hp = 5; int64 max_hp = 6; int64 atk = 7; int64 pdef = 8; int64 mdef = 9;
  int32 spd = 10; int32 crit = 11; int32 crit_dmg = 12; int32 camp = 13;
  int32 unit_type = 14;   // 0武将 1君主 2怪 3神兵 4神龙 5美人
  string icon = 15; repeated int32 skill_ids = 16; int64 shield = 17; int32 energy = 18;
}
message Hurt {
  int32 type = 1;         // HURT_TYPE 枚举
  string src = 2; string dst = 3;
  int64 value = 4; int64 hp = 5; int32 update = 6; int32 crit = 7;
  repeated int64 params = 8;
}
message BattleLog {
  int32 round = 1; string caster = 2; int32 skill_id = 3; string targets = 4;
  repeated Hurt hurt_list = 5; int64 elapsed_ticks = 6;
}
message BattleReport {
  string battle_id = 1; string seed = 2; string config_version = 3;
  int32 result = 4; int32 max_round = 5; int64 elapsed_ticks = 6;
  repeated UnitSnapshot element_list = 7; repeated BattleLog log_list = 8;
  string checksum = 9; int32 mode = 10;
}
```

### 1.2 v2 追加（本稿新增，M2 落盘）

```protobuf
// cmd 1071 —— 按 battle_id 取回完整可播放战报
message BattleReplayRequest {
  string battle_id = 1;
}
message BattleReplayResponse {
  // 回的是**扁平**战报（BattleReportV1）：它是 checksum 的计算源，
  // 客户端复算与回放都以它为准。
  // 结构化视图（M1 的 BattleLog）以后作为**新字段 3** 追加，不替换本字段。
  battle.BattleReportV1 report = 1;
  bool found = 2;
}

// cmd 1072 —— 取回本玩家最近 N 场战斗（列表页用，不含完整 report）
message BattleRecentRequest {
  int32 limit = 1;   // 1~50，默认 10；0 按默认处理
}
message BattleReportMeta {
  string battle_id = 1;
  int32 stage_id = 2;
  int32 battle_mode = 3;
  string result = 4;          // WIN / LOSE / DRAW
  int64 created_at = 5;       // epoch millis
  string checksum = 6;
  string seed = 7;
  string config_version = 8;
  int32 rounds = 9;
  int64 elapsed_ticks = 10;
}
message BattleRecentResponse {
  repeated BattleReportMeta items = 1;
}
```

> cmd 号 1071 / 1072 落在 1070（关卡列表）与 1080（阵容）之间的空位，
> 号段划分遵循 `doc/reports/0a-5-cmd-分配表.md` 的分配原则。
> **cmd 号的唯一来源是 `protocol/*.proto` 的注释**，本表是它的镜像。

### 1.3 v1 兼容

`BattleReportV1`（阶段 0 的扁平战报）**保留不动**。
老 `battle_id` 依旧可查、可重放：服务端按落库时的报告版本返回，
v1 战报走 `BattleReportV1` 路径，v2 战报走 `BattleReport` 路径。

---

## 2. 战报结构与 checksum

### 2.1 两套表示，一份真相

战报同时给出两种表示：

| 表示 | 位置 | 用途 | 是否参与 checksum |
|---|---|---|---|
| **扁平事件流** | `events`（`BattleEventRow[]`） | **canonical 源**、跨语言对拍、客户端复算 | **是** |
| **结构化日志** | `log_list`（`BattleLog[]`） | 新播放器的类型化视图 | 否（由扁平流确定性派生） |

**派生关系是双向无损的**：扁平流 → 结构化日志 → 扁平流，往返逐字段相等。
这条由 `serve/protocol` 的 `BattleReportRoundTripTest` 强制，
丢了任何字段就是测试红。客户端**可以只用其中一种**，但**只能用扁平流复算 checksum**。

> **为什么 canonical 不按结构化 `BattleLog` 重算（对设计稿 §8.3 的有意偏离）**
>
> 设计稿 §8.3 要求 canonical 改成「`L|round|caster|skillId|targets` + 每条 `H|...`」。
> 本稿**不改**：canonical 继续吃扁平事件的 `t|type|key=value|...`，与
> `app/assets/scripts/battle/BattleChecksum.ts` 现有实现逐字节一致。
>
> 理由有两条，都是硬约束：
> 1. **`app/**` 是客户端侧禁改目录**（阶段 1 分工边界），服务端单方面换 canonical
>    会让客户端的复算实现立刻失效——而客户端是本阶段**不等**的那一方，
>    等于用一条契约变更把另一条线打断。
> 2. 扁平流的 `LinkedHashMap` **插入顺序**已经等价于「proto 字段号序」
>    （服务端构造时就是按字段号顺序 put 的，Jackson 按插入顺序序列化，
>    JS 对字符串键也保持插入顺序）。改成结构化 canonical 拿到的是**同一份信息**，
>    只是换了个写法。
>
> 结构化 canonical 作为 **CCR-001** 提交给客户端线，
> 等客户端侧同步更新 `BattleChecksum.ts` 后，在**下一次 configVersion 大版本**里一并切换。
> 切换时必须三方（Java / TS / fixtures）同改，同一次提交落地。

### 2.2 canonical 串规则（v1 口径，冻结不变）

每条事件：

```
t | TYPE | key=value | key=value | ...
```

- `t`：CTB 逻辑 tick（**不是毫秒**，见 §2.4）
- `TYPE`：事件类型名（大写下划线）
- 字段：**按写入顺序**，形如 `key=value`；布尔写 `true/false`，数组写 `a,b,c`
- 字段值只允许 `String` / `Long` / `Integer` / `Boolean`，**禁止浮点、禁止对象引用**

事件与事件之间：每条 canonical 串后追加 `0x0A`（LF）。

### 2.3 checksum 算法

FNV-1a 64：

| 参数 | 值 |
|---|---|
| offset basis | `0xCBF29CE484222325` |
| prime | `0x100000001B3` |
| 取字节 | `charAt(i) & 0xFF`（Java char 取低 8 位） |
| 溢出 | 64 位无符号环绕 |
| 输出 | `Long.toHexString`（**无前导零**，小写） |

**元素快照（`element_list` / `units`）不参与 checksum**：
快照会随展示字段扩展而变，事件序列才是行为契约。

### 2.4 `durationMs` → `elapsed_ticks`

v1 的 `durationMs` 实际是 **CTB 逻辑 tick 数**，不是毫秒。v2 统一改名 `elapsed_ticks`，
**值域与语义都不变**（同一次战斗的 tick 数完全一致），只是名字不再骗人。

- `BattleReport.elapsed_ticks`：整场战斗的逻辑 tick
- `BattleLog.elapsed_ticks`：该条日志发生时的逻辑 tick
- `BattleEventRow.t`：同 `BattleLog.elapsed_ticks`

---

## 2.5 v2 事件词表与附加字段

v1 的 10 种事件类型**一字未改**（BATTLE_START / ROUND_START / SKILL_CAST / DAMAGE /
HEAL / BUFF_ADD / BUFF_REMOVE / UNIT_DEAD / POSITION_SHIFT / BATTLE_END）。
v2 只**追加**了一个新事件类型：

| 事件类型 | 何时出现 | 字段 |
|---|---|---|
| `ENERGY_CHANGE` | 能量增减 | `unitId` / `energy`（变化后的值）/ `energyDelta` / `hurtType`（= 5） |

> **为什么不用 BUFF_ADD 承载能量**：客户端的加 buff 分支会把 `buffId=0` 当成真 buff
> 加进图标集，玩家看到「状态×1」的幻影。所以开专属事件类型；
> `hurtType` 仍按 HURT_TYPE 表记 5，契约口径不变。

### v2 模式下**追加**在既有事件上的字段

这些字段**只在对应 v2 机制真的触发时**才出现。兼容模式（v1 口径）下它们一个都不出现，
所以事件流与 v1 逐字节相同、checksum 不变。

| 字段 | 出现在 | 含义 |
|---|---|---|
| `hurtType` | DAMAGE / HEAL / BUFF_ADD / BUFF_REMOVE / POSITION_SHIFT / ENERGY_CHANGE | HURT_TYPE 值，见 §3 |
| `params` | 同上 | 逗号分隔的附加参数（§3.2 的布局） |
| `update` | DAMAGE / HEAL | 0 不更新 / 1 更新 dst 血量 / 2 更新 src 血量 |
| `stacks` | BUFF_ADD | 层数（>1 时才有） |
| `shield` | BUFF_ADD | 护盾值（SHIELD 效果） |
| `guardFor` | DAMAGE | 代伤目标（GUARD state） |
| `lifesteal` | DAMAGE | 吸血量（type=7） |
| `swappedWith` | POSITION_SHIFT | 与谁换了位 |
| `barBefore` / `barAfter` / `barDeltaPct` | POSITION_SHIFT | 行动条推移前后（PUSH_BAR） |
| `wakeUp` | BUFF_ADD | 被唤醒（SLEEP 解除） |
| `warn` | 任意 | WARN 级说明（触发次数超限等） |

### 客户端要做的两件事

1. 战报页按 `events` 播放时，**多认一个 `ENERGY_CHANGE`**（画能量条）。
2. **复算 checksum 仍然只吃扁平 `events`**，不要改 canonical 的拼法——
追加字段会改变该条事件的 canonical 串，那是**预期**的（v2 机制本来就该改结果）。
## 3. HURT_TYPE 全表（28 种）

引擎归属列指明这个 type 由哪个机制产生。

| type | 含义 | 引擎来源 | 结构化视图的 `Hurt` 字段 |
|---|---|---|---|
| 0 | 普通伤害 | `DAMAGE` | src/dst/value/hp/crit |
| 1 | 闪避 | 命中判定 | src/dst，value=0，params=[命中判定消耗的随机值] |
| 2 | 暴击 | `DAMAGE`(crit) | 同 0，crit=1 |
| 3 | 回复 | `HEAL` / HOT tick | src/dst/value/hp，update=1 |
| 4 | 真实伤害 | `DAMAGE`(trueDamage) | 同 0，params=[无视防御标记] |
| 5 | 加 buff | `ADD_BUFF` / `SHIELD` | src/dst，params=[buffId, rounds] |
| 6 | 删 buff | `DISPEL` / 到期 | src/dst，params=[buffId, count] |
| 7 | 吸血 | `DAMAGE`(lifestealPct) | src=吸血者 dst=被吸者，params=[吸血量]，update=2 |
| 8 | 治疗暴击 | `HEAL`(crit) | 同 3，crit=1 |
| 9 | 格挡 | state `BLOCK` | src/dst，params=[blockPct, 实际减伤] |
| 10 | 法术吞噬 | state `SPELL_EAT` | src/dst，params=[吞噬量] |
| 11 | 流血 | DOT(dotSchool=BLEED) | 同 0 |
| 12 | 守护 | state `GUARD` | src=守护者 dst=被守护者，params=[代伤值] |
| 13 | 中毒 | DOT(POISON) | 同 0 |
| 14 | 结界 | state `BARRIER` | src/dst，params=[absorbPct, 减免值] |
| 15 | 复活 | `REVIVE` | src/dst，params=[revivedHp]，update=1 |
| 16 | 反击 | `ON_STRUCK` 被动 `DAMAGE{ATTACKER}` | 同 0 |
| 17 | 灼烧 | DOT(BURN) | 同 0 |
| 18 | 替补上阵 | `ALTERNATE` | src/dst，params=[fromPos, toPos] |
| 19 | 诅咒 | 通用减益 buff | 同 5（表现分类，不单独产生） |
| 20 | 技能名 | **纯表现，服务器不发** | — |
| 21 | 神火 | **纯表现，服务器不发** | — |
| 22 | 暴击抵抗 | state `CRIT_IMMUNE` | src/dst，被抵抗时 crit 降级为 0 |
| 23 | 治疗暴击抵抗 | P2，不实现 | — |
| 24 | 位置交换 | `SWAP_POS` | src/dst，params=[posA, posB] |
| 25 | 神圣暴击 | crit + 神圣档 | 同 2 |
| 27 | 士兵伤害 | P2 召唤物 | — |
| 28 | 士兵治疗 | P2 召唤物 | — |
| 100 | 对话 | P2 剧情模式 | — |

**范围声明**：阶段 1（1a-server-battle）引擎覆盖 **0~19、22、24、25**；
23 / 27 / 28 / 100 属 P2，服务器不发。

### 3.1 `Hurt.update` 语义

| 值 | 含义 |
|---|---|
| 0 | 不更新 |
| 1 | 更新 dst 血量（`dst` 的 hp 变成 `Hurt.hp`） |
| 2 | 更新 src 血量（吸血反治疗：`src` 的 hp 变成 `Hurt.hp`） |

### 3.2 `Hurt.params` 语义

| type | params 布局 |
|---|---|
| 5 / 6 | `[buffId, rounds(加) / count(删)]` |
| 15 | `[revivedHp]` |
| 18 | `[fromPos, toPos]` |
| 24 | `[posA, posB]` |
| 7 | `[lifestealValue]` |

其余 type 的 `params` 留空（空数组，不是单元素 0）。

---

## 4. v2 枚举冻结值

### 4.1 效果类型（10 种）

| # | type | 说明 |
|---|---|---|
| 1 | `DAMAGE` | 伤害。变体字段：damageType / canCrit / variance / penDefPct / trueDamage / lifestealPct / segments |
| 2 | `HEAL` | 治疗。变体字段：canCrit |
| 3 | `SHIELD` | 护盾。字段：attr / coef / rounds |
| 4 | `ADD_BUFF` | 挂 buff。**v1 的 BUFF / DEBUFF 合并**，正负由 `buffDef.type` 区分 |
| 5 | `DISPEL` | 驱散。字段：dispelN / onlyDebuff |
| 6 | `REVIVE` | 复活。字段：mode(FLAT/PCT) / value / target |
| 7 | `ENERGY` | 能量增减。字段：delta / target |
| 8 | `SWAP_POS` | 位置交换。字段：targetA / targetB |
| 9 | `PUSH_BAR` | 行动条推拉。字段：deltaPct / target |
| 10 | `ALTERNATE` | 替补上阵。字段：reservePos |

> **v1 的 `BUFF` / `DEBUFF` 效果类型在 v2 被 `ADD_BUFF` 取代。**
> 迁移方式：**配置里的 `"type":"BUFF"` / `"DEBUFF"` 一律改成 `"ADD_BUFF"`**，
> 正负由 `buff.json` 的 `type` 字段决定（`BUFF` / `DEBUFF`）。
> 配置表里 `buff.json` 的 `type` **不改名**，只有效果类型改名。

### 4.2 触发事件（15 种）

| # | trigger | 说明 | v1 是否有 |
|---|---|---|---|
| 1 | `TURN_READY` | 行动前 | 有 |
| 2 | `BATTLE_START` | 开战 | 有 |
| 3 | `ROUND_START` | 回合开始 | 有 |
| 4 | `ROUND_END` | 回合结束（tick 之后） | 新增 |
| 5 | `ON_DEAL_DAMAGE` | 我打出伤害后 | **v1 的 `ON_HIT` 改名** |
| 6 | `ON_STRUCK` | 我被打后 | 新增 |
| 7 | `ON_KILL` | 我击杀后 | 新增 |
| 8 | `ON_CRIT_DEALT` | 我暴击后 | 新增 |
| 9 | `ON_DODGED` | 我被闪避后 | 新增 |
| 10 | `ON_HEAL_DEALT` | 我治疗后 | 新增 |
| 11 | `ON_BUFF_EXPIRE` | 我的 buff 到期 / 被驱散 | 新增 |
| 12 | `ON_SHIELD_BREAK` | 我的护盾破碎 | 新增 |
| 13 | `HP_BELOW` | 行动前血量低于阈值 | 有 |
| 14 | `ALLY_DEAD` | 同侧友军阵亡 | 有 |
| 15 | `ALLY_HP_BELOW` | 任一友方血量低于阈值 | 新增 |

> **`ON_HIT` 的处置**：v2 以 `ON_DEAL_DAMAGE` 为准。
> 为免「配置里还写着旧名 → 引擎不认 → 技能静默不触发」，
> 引擎与配置校验**同时接受 `ON_HIT` 作为别名**（行为完全等同 `ON_DEAL_DAMAGE`）。
> 已有 3 条技能继续写 `ON_HIT` 即可跑，**不需要迁移**；
> 新增技能一律写 `ON_DEAL_DAMAGE`。别名会在配置校验的 WARN 清单里点名。

### 4.3 目标类型（22 种）

v1 的 11 种 + 新增 11 种。新增项的取参（N）写在类型名后缀里。

| # | type | 说明 |
|---|---|---|
| 1 | `SELF` | 自己 |
| 2 | `ENEMY_SINGLE` | 九宫格单体寻敌 |
| 3 | `ENEMY_RANDOM` | 随机一个敌人 |
| 4 | `ENEMY_ALL` | 全体敌人 |
| 5 | `ENEMY_FRONT_RANK` | 敌方最前排全员 |
| 6 | `ENEMY_BACK_RANK` | 敌方最后排全员 |
| 7 | `ENEMY_LANE` | 敌方一路贯穿 |
| 8 | `ENEMY_CROSS` | 敌方十字 |
| 9 | `ENEMY_LOWEST_HP` | 敌方最低血 |
| 10 | `ALLY_ALL` | 全体友军 |
| 11 | `ALLY_LOWEST_HP` | 友方最低血 |
| 12 | `ATTACKER` | 刚打我的那个（context 提供） |
| 13 | `STRUCK_BY` | 刚打我的人（context 提供） |
| 14 | `ENEMY_RANDOM_N` | 随机 N 个敌人（消耗 RNG 一次） |
| 15 | `ENEMY_FRONT_N` | 最前 N 个存活敌人 |
| 16 | `ENEMY_HIGHEST_ATK` | 敌方最高攻 |
| 17 | `ENEMY_LOWEST_ATK` | 敌方最低攻 |
| 18 | `ENEMY_FURTHEST` | 离施法者最远的敌人 |
| 19 | `ADJACENT_ALL` | 曼哈顿距离 1 的全体（含友方） |
| 20 | `ALLY_DEAD_ONE` | 已阵亡友方中最先死的那个 |
| 21 | `DEAD_ALL` | 全体已阵亡单位 |
| 22 | `TAUNT_TARGET` | 嘲讽者 |

> **设计稿 §6.3 标题写「11 → 20」，但它自己列的新增项是 11 条，合计 22。**
> 本稿按**逐条列全**取 22，并在此显式记录该出入（口径以枚举清单为准，不以标题数字为准）。

### 4.4 Buff 状态标记（12 种）

| state | 语义 |
|---|---|
| `STUN` | 不能行动（仍可被选中为目标） |
| `FREEZE` | 不能行动 |
| `SLEEP` | 不能行动；受击按 `wakeChance` 概率解除 |
| `SILENCE` | 不能放主动技，普攻照常 |
| `TAUNT` | 强制单体目标指向嘲讽者 |
| `INVINCIBLE` | 免疫伤害（伤害=0，仍结算命中与飘字） |
| `IMMUNE_CONTROL` | 免疫新控制类 state |
| `GUARD` | 代伤：为 `guardTargetId` 承受伤害 |
| `BARRIER` | 结界：受伤按 `absorbPct` 转移或减免 |
| `BLOCK` | 格挡：受击按 `blockRate` 概率减伤 `blockPct` |
| `CRIT_IMMUNE` | 暴击抵抗：对方的 crit 视为普通 |
| `SPELL_EAT` | 法术吞噬：被法术命中时按 `eatPct` 转为自身能量 / 血 |

### 4.5 Buff modifier 体系

modifier 三元组 `{attr, mode, value}`：

- `mode`：`FLAT`（平加）/ `PCT`（百分比）
- `attr`：`ATK` / `DEF` / `SPD` / `HP` / `CRIT` / `DMG_DEALT` / `DMG_TAKEN` /
  `HEAL_DEALT` / `HEAL_TAKEN` / `CRIT_DMG` / `HIT` / `DODGE` / `ENERGY`
- 叠加上限 `maxStacks`、叠加策略 `refreshPolicy`（`MAX` / `REPLACE` / `INDEPENDENT`）
- 读数顺序：**base + Σ(flat×stacks) → ×(1 + Σ(pct×stacks)×0.0001) → state 修正**

---

## 5. 结算顺序与 RNG 消费顺序（跨语言复算的隐含契约）

这两条顺序决定了结果，**属于契约的一部分**，客户端复算与本地模拟必须一致。

**伤害结算链（固定）**：

```
命中判定 → BLOCK → BARRIER → GUARD 改道 → 护盾吸收 → INVINCIBLE 归零
→ 减伤链（防御 → DMG_TAKEN → BARRIER 减免）→ 暴击（CRIT_IMMUNE 先查）
→ 浮动
```

**RNG 消费顺序（固定）**：

```
目标选择 → 条件 RANDOM_PCT → 命中 → 格挡 → 暴击 → 浮动
```

某一步因配置关闭而跳过时，**其余步骤的相对顺序不变**。

---

## 6. replay / recent 接口

| cmd | 方向 | 请求 | 响应 | 说明 |
|---|---|---|---|---|
| 1071 | 请求 | `BattleReplayRequest` | `BattleReplayResponse` | 按 battle_id 取回完整战报 |
| 1072 | 请求 | `BattleRecentRequest` | `BattleRecentResponse` | 本玩家最近 N 场列表 |

### 6.1 权限规则（硬约束）

- 只能查**自己**的 battle_id。查别人的 → 业务错误码 `40300 BATTLE_REPORT_FORBIDDEN`。
- 公开战报另立规则，阶段 1 **不做**。
- `limit` 越界按 `[1, 50]` 夹取，不报错。

### 6.2 错误码

| 码 | 常量 | 含义 |
|---|---|---|
| 40300 | `BATTLE_REPORT_FORBIDDEN` | 战报不属于当前玩家 |
| 40400 | `BATTLE_REPORT_NOT_FOUND` | battle_id 不存在 |

> 错误码表见 `protocol/error.proto`；新增错误码**只追加、不改旧码**。

---

## 7. fixtures 格式

位置：`doc/fixtures/battle-report-v1.json`（**进仓库**，双方都能消费）。

```json
{
  "fixtureVersion": "v1",
  "generatedAt": "2026-11-28T00:00:00+08:00",
  "configVersion": "0.19.0",
  "reports": [
    {
      "battleId": "FX_01_WIN_BASIC",
      "scenario": "普通 WIN（纯普攻）",
      "seed": "…",
      "configVersion": "0.19.0",
      "result": "WIN",
      "rounds": 5,
      "durationMs": 12,
      "checksum": "…",
      "events": [ { "t": 0, "type": "BATTLE_START", "configVersion": "0.19.0" } ]
    }
  ]
}
```

- `events` 的字段顺序即 canonical 顺序，**不能重排**。
- `checksum` 是 hex 字符串，客户端复算必须逐字节相等。
- 每个 fixture 都有 `scenario` 说明它覆盖什么。
- 复现命令见 `doc/reports/1a-0-基线与契约冻结.md` §5。

---

## 8. 幂等语义（不变）

- 战斗结算幂等键：`(player_id, rid)`。
- 重试复用同一个 `rid` → 返回同一场战斗的同一份战报。
- 重连换 `seq` 不换 `rid`。
- **replay 查询不做幂等**（纯读）。

---

## 9. 变更规则

### 9.1 允许

- 追加新 message（`BattleReplayRequest` 这类）
- 追加新字段（用新字段号）
- 追加新事件类型 / 新 HURT_TYPE / 新枚举值
- 追加新 fixture

### 9.2 禁止

- 改旧字段号、删旧字段、改旧字段语义
- 引入 `map`
- 改 canonical 串规则或 checksum 算法（**除 CCR-001 三方同改的那一次**）
- 改 `app/**`

### 9.3 契约变更记录

任何变更在 `doc/contracts/` 下留记录。本稿即第一份：

| 编号 | 标题 | 状态 |
|---|---|---|
| CCR-001 | canonical 从扁平事件流切到结构化 BattleLog | **待客户端侧同步后执行**，见 §2.1 |

---

## 10. 给客户端的三条提醒

1. **复算 checksum 用扁平 `events`**，不要用 `log_list`（后者不参与 checksum）。
2. `seed` 与 `checksum` 在 JSON 里是**字符串**，别当 number 解析（超 2^53 会截断）。
3. `t` / `elapsed_ticks` 是**逻辑 tick 不是毫秒**，播放节奏按 tick 走，不要除以 1000。
