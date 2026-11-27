# 战斗内核 v2 API 契约（施工图）

> 版本 v1.0 ｜ 2026-11-28 ｜ Owner：MiniMax ｜ 分支 `1a-server-battle`
> 配套：`doc/10-战斗引擎扩展设计.md`（设计来源）、`doc/contracts/battle-report-v2.md`（对外契约）
> 用途：**并行实现时的唯一口径**。本文件把设计稿翻译成确定的类与签名，
> 避免三个人各写各的、最后合不拢。

---

## 0. 总则（写代码前先读）

### 0.1 sim-core 的铁律（不能破）

1. **零依赖**：sim-core 不依赖 config-loader、不读 JSON、不读数据库、不读时间、不读环境变量、不用静态可变状态。
2. **无浮点**：全程 `long` 定点数，万分比基数 `SCALE = 10000`。
3. **无 HashMap 遍历**：所有遍历走 `List` 或显式下标扫描，顺序与插入顺序无关。
4. **无并发**：一次调用一个线程，状态全在局部变量里。
5. **随机只来自 `DeterministicRandom`**，种子由外部传入。
6. **无时间依赖**：禁止 `System.currentTimeMillis` / `Instant.now` 进战斗逻辑。

### 0.2 兼容性底线（M1 的硬验收之一）

`allowEnergy=false` 的兼容模式下，**旧 46 条技能算出的 checksum 必须与 v1 完全一致**。
所以：所有新能力都必须是**开关关掉时行为完全不变**的增量，不能改变 v1 的任何计算顺序。

### 0.3 命名约定

- 常量：`UPPER_SNAKE`；类：`UpperCamel`；方法：`lowerCamel`。
- 效果类型 / 触发类型 / 目标类型 / state 的字面量一律定义成 `public static final String`
  常量，**不在代码里散写字符串字面量**（散写是拼错后静默失效的头号来源）。
- 白名单一律用 `List.of(...)` 暴露，校验器与引擎共用同一份。

---

## 1. 新增 / 改动的类

| 文件 | 状态 | 归属实现 |
|---|---|---|
| `sim-core/.../BuffSpec.java` | 改（加字段 + 加构造器） | 主会话 |
| `sim-core/.../SkillSpec.java` | 改（加常量 + 加字段 + 加构造器） | 主会话 |
| `sim-core/.../UnitDef.java` | 改（加字段） | 主会话 |
| `sim-core/.../BattleInput.java` | 改（加 mode 字段） | 主会话 |
| `sim-core/.../BattleTuning.java` | 改（加常量） | 主会话 |
| `sim-core/.../BuffState.java` | **新增** | 主会话 |
| `sim-core/.../ConditionSpec.java` | **新增** | 主会话 |
| `sim-core/.../ConditionEvaluator.java` | **新增** | W1 |
| `sim-core/.../TriggerContext.java` | **新增** | 主会话 |
| `sim-core/.../BattleMode.java` | **新增** | 主会话 |
| `sim-core/.../TargetSelector.java` | 改 | W1 |
| `sim-core/.../SkillExecutor.java` | 改 | W2 |
| `sim-core/.../BattleEngine.java` | 改 | W3 |
| `sim-core/.../StatResolver.java` | 改 | W2 |
| `config-loader/.../BuffDef.java` | 改 | W4 |
| `config-loader/.../SkillDef.java` | 改 | W4 |
| `config-loader/.../BattleSpecAssembler.java` | 改 | W4 |
| `config-loader/.../ConfigValidator.java` | 改 | W4 |

**W1 / W2 / W3 / W4 各写各的文件，互不重叠；公共类型的定义由主会话先落盘。**

---

## 2. `BuffSpec`（改）

新增静态常量与字段，**保留 v1 的 7 参构造器**（行为等价于「单条 FLAT modifier」）：

```java
// 属性白名单：13 种
A_ATK="atk" A_DEF="def" A_SPD="spd" A_HP="hp" A_CRIT="crit"
A_DMG_DEALT="dmgDealt" A_DMG_TAKEN="dmgTaken"
A_HEAL_DEALT="healDealt" A_HEAL_TAKEN="healTaken"
A_CRIT_DMG="critDmg" A_HIT="hit" A_DODGE="dodge" A_ENERGY="energy"

// state 白名单：12 种
S_STUN S_FREEZE S_SLEEP S_SILENCE S_TAUNT S_INVINCIBLE
S_IMMUNE_CONTROL S_GUARD S_BARRIER S_BLOCK S_CRIT_IMMUNE S_SPELL_EAT

// 叠加策略
R_MAX="MAX" R_REPLACE="REPLACE" R_INDEPENDENT="INDEPENDENT"

// modifier 模式
M_FLAT="FLAT" M_PCT="PCT"

// DOT 分类
D_BURN="BURN" D_POISON="POISON" D_BLEED="BLEED"

// tick 时机
T_OWNER_END="OWNER_END" T_ROUND_END="ROUND_END"
```

新增内部类：

```java
public static final class Modifier {
    public final String attr;   // 见 A_* 白名单
    public final String mode;   // M_FLAT / M_PCT
    public final long value;
    public Modifier(String attr, String mode, long value) {...}
}

public static final class Tick {
    public final int effectId;    // 触发的效果 id
    public final String onRound;  // T_OWNER_END / T_ROUND_END
    public final boolean canCrit;
    public Tick(int effectId, String onRound, boolean canCrit) {...}
}
```

新增字段（全部有默认值，v1 构造器给默认值）：

```java
public final int maxStacks;              // 默认 1
public final String refreshPolicy;       // 默认 R_MAX
public final List<Modifier> modifiers;   // 默认：单条 FLAT(attr, value)
public final List<String> states;        // 默认空
public final Tick tick;                  // 默认 null
public final String dotSchool;           // 默认 null
public final long guardTargetId;         // GUARD 代伤目标，默认 -1
public final long absorbPct;             // BARRIER 吸收比例，默认 0
public final long blockRate;             // BLOCK 触发概率（万分比），默认 0
public final long blockPct;              // BLOCK 减伤比例，默认 0
public final long eatPct;                // SPELL_EAT 吞噬比例，默认 0
public final long wakeChance;            // SLEEP 受击唤醒概率，默认 0
```

---

## 3. `SkillSpec`（改）

### 3.1 触发常量（15 种）

```java
ON_TURN_READY="TURN_READY"      ON_BATTLE_START="BATTLE_START"
ON_ROUND_START="ROUND_START"    ON_ROUND_END="ROUND_END"
ON_DEAL_DAMAGE="ON_DEAL_DAMAGE" ON_STRUCK="ON_STRUCK"
ON_KILL="ON_KILL"               ON_CRIT_DEALT="ON_CRIT_DEALT"
ON_DODGED="ON_DODGED"           ON_HEAL_DEALT="ON_HEAL_DEALT"
ON_BUFF_EXPIRE="ON_BUFF_EXPIRE" ON_SHIELD_BREAK="ON_SHIELD_BREAK"
ON_HP_BELOW="HP_BELOW"          ON_ALLY_DEAD="ALLY_DEAD"
ON_ALLY_HP_BELOW="ALLY_HP_BELOW"
```

**`ON_HIT` 作为别名**：`ON_HIT="ON_HIT"`，语义等同 `ON_DEAL_DAMAGE`。
装配期把 `ON_HIT` 归一化成 `ON_DEAL_DAMAGE`（并在配置校验 WARN 里点名），
引擎内部**只认** `ON_DEAL_DAMAGE`。`TRIGGERS` 列表包含两者（供配置校验放行）。

### 3.2 目标常量（22 种）

```java
T_SELF T_ENEMY_SINGLE T_ENEMY_RANDOM T_ENEMY_ALL T_ENEMY_FRONT_RANK
T_ENEMY_BACK_RANK T_ENEMY_LANE T_ENEMY_CROSS T_ENEMY_LOWEST_HP
T_ALLY_ALL T_ALLY_LOWEST_HP
T_ATTACKER="ATTACKER" T_STRUCK_BY="STRUCK_BY"
T_ENEMY_RANDOM_N="ENEMY_RANDOM_N" T_ENEMY_FRONT_N="ENEMY_FRONT_N"
T_ENEMY_HIGHEST_ATK="ENEMY_HIGHEST_ATK" T_ENEMY_LOWEST_ATK="ENEMY_LOWEST_ATK"
T_ENEMY_FURTHEST="ENEMY_FURTHEST" T_ADJACENT_ALL="ADJACENT_ALL"
T_ALLY_DEAD_ONE="ALLY_DEAD_ONE" T_DEAD_ALL="DEAD_ALL" T_TAUNT_TARGET="TAUNT_TARGET"
```

带 N 的两种（`ENEMY_RANDOM_N` / `ENEMY_FRONT_N`）**N 从效果字段 `value` 取**，
`value <= 0` 视为 1。

### 3.3 效果常量（10 种）

```java
E_DAMAGE="DAMAGE" E_HEAL="HEAL" E_SHIELD="SHIELD" E_ADD_BUFF="ADD_BUFF"
E_DISPEL="DISPEL" E_REVIVE="REVIVE" E_ENERGY="ENERGY" E_SWAP_POS="SWAP_POS"
E_PUSH_BAR="PUSH_BAR" E_ALTERNATE="ALTERNATE"
```

**兼容**：`E_BUFF="BUFF"` / `E_DEBUFF="DEBUFF"` 保留为常量，
装配期**归一化**成 `E_ADD_BUFF`（正负由 `buffDef.type` 决定），并在配置校验 WARN 里点名。
配置里写 `"BUFF"` / `"DEBUFF"` 的老数据**不需要立刻迁移**，但新配置一律写 `ADD_BUFF`。

### 3.4 基数属性

```java
A_ATTACK="ATTACK" A_MAX_HP="MAX_HP" A_CURRENT_HP="CURRENT_HP"
A_DEFENSE="DEFENSE" A_SHIELD="SHIELD"
```

### 3.5 `EffectSpec` 新增字段

保留 v1 的 12 参构造器（等价于新构造器的默认值），新增 16 参构造器：

```java
// 已有
type attr coef crit variance buffId target rounds value penDefPct cond condCoefBonus
// 新增
public final boolean trueDamage;      // 无视防御与护盾
public final long lifestealPct;        // 吸血比例（万分比）
public final int segments;             // 多段次数，1 = 单段
public final String segmentSplit;      // EVEN / RANDOM
public final String damageType;        // 效果级伤害类型覆盖（PHYSICAL/MAGIC/TRUE）
public final boolean healCanCrit;      // 治疗可暴击
public final int dispelN;              // 驱散个数（覆盖 value）
public final boolean onlyDebuff;       // 只驱散减益
public final String reviveMode;        // FLAT / PCT
public final String targetA;           // SWAP_POS
public final String targetB;           // SWAP_POS
public final int energyDelta;          // ENERGY
public final long barDeltaPct;         // PUSH_BAR（万分比，正=前进）
public final int reservePos;           // ALTERNATE
public final ConditionSpec condTree;   // 条件表达式树（优先于 cond 字符串）
```

---

## 4. 新增类

### 4.1 `ConditionSpec`

```java
public final class ConditionSpec {
    public static final String OP_AND="AND", OP_OR="OR", OP_NOT="NOT";
    public static final String HP_PCT_LT="HP_PCT_LT", HP_PCT_GE="HP_PCT_GE",
        ROUND_GE="ROUND_GE", ROUND_LT="ROUND_LT",
        TARGET_COUNT_LT="TARGET_COUNT_LT", TARGET_COUNT_GT="TARGET_COUNT_GT",
        HAS_BUFF="HAS_BUFF", HAS_STATE="HAS_STATE",
        CAMP_IS="CAMP_IS", ENERGY_GE="ENERGY_GE", RANDOM_PCT="RANDOM_PCT";
    public static final String TGT_SELF="SELF", TGT_ALLY="ALLY", TGT_ENEMY="ENEMY";

    public final String op;            // AND / OR / NOT（组合节点）
    public final List<ConditionSpec> children;
    public final String type;          // 叶子节点类型
    public final String target;        // SELF / ALLY / ENEMY
    public final long value;
    public final int buffId;
    public final int camp;
    public final String state;
}
```

### 4.2 `ConditionEvaluator`（W1）

```java
public final class ConditionEvaluator {
    public static boolean evaluate(ConditionSpec c, SkillExecutor.Context ctx, int actor,
                                   List<Integer> targets, int round,
                                   DeterministicRandom random);
}
```

- `RANDOM_PCT` **消耗一次随机数**，且在条件组里**永远排最后**求值
  （求值器必须先算完非随机子条件，再算随机子条件）。
- 未知 type → 抛 `IllegalArgumentException`（不静默当不成立）。

### 4.3 `TriggerContext`（新增）

```java
public final class TriggerContext {
    public static final TriggerContext NONE = new TriggerContext(-1,-1,-1,0L,false,0,0L);
    public final int attacker;    // 攻击方下标，-1 = 无
    public final int victim;      // 受击 / 被治疗方下标，-1 = 无
    public final int source;      // 触发源（如被击杀者），-1 = 无
    public final long damage;
    public final boolean crit;
    public final int skillId;
    public final long amount;     // 治疗量等
}
```

### 4.4 `BuffState`（新增，运行时 buff 状态）

```java
public final class BuffState {
    public final int buffId;
    public final int type;        // 1=BUFF 2=DEBUFF
    public int rounds;            // 剩余回合
    public int stacks;            // 层数
    public final int instanceId;  // INDEPENDENT 策略下的独立实例编号
    public final long snapValue;  // DOT/HOT 挂载时快照的数值
    public final int snapCoef;    // DOT/HOT 挂载时快照的系数
}
```

> `SkillExecutor.BuffStack` **保留**（不改名、不删），v1 代码继续用它；
> v2 的新代码用 `BuffState`。两者并存期靠 `StatResolver` 统一读数
> （见 §5.2），迁移完成后再删 `BuffStack`。

### 4.5 `BattleMode`（新增）

```java
public final class BattleMode {
    public static final String WIN_ANNIHILATE="ANNIHILATE",
        WIN_SURVIVE_ROUNDS="SURVIVE_ROUNDS", WIN_DAMAGE_RANK="DAMAGE_RANK";

    public final int modeId;
    public final int maxRounds;
    public final int teamSize;
    public final int enemySize;
    public final boolean allowAlternate;
    public final boolean allowEnergy;
    public final boolean allowAssist;
    public final String winRule;
    public final boolean drawWinnerIsDefender;
    public final long drawMargin;
    public final int balanceStartRound;    // 0 = 不启用天平
    public final long balancePctPerRound;
    public final List<Integer> entryBuffs;
    public final List<BossPhase> bossPhases;

    public static final class BossPhase {
        public final long hpPctBelow;   // 万分比
        public final int entryBuff;
    }

    /** 兼容模式：等价 v1 行为（allowEnergy=false，无天平，无助战）。 */
    public static BattleMode compat(int maxRounds, boolean drawWinnerIsDefender, long drawMargin);
}
```

---

## 5. 读数层

### 5.1 `StatResolver`（W2 改）

新增统一入口：

```java
/** 属性读数：base + Σ(flat×stacks) → ×(1 + Σ(pct×stacks)×0.0001) → state 修正。 */
public static long stat(UnitDef u, List<BuffState> states, Map<Integer, BuffSpec> specs,
                        String attr);
```

v1 的 `atk/pdef/mdef/spd/crit/maxHp` 保留，内部改为调用 `stat`，
**v1 路径的读数结果必须与改前逐位相同**（兼容验收的硬要求）。

### 5.2 `BuffStack` 与 `BuffState` 并存

`StatResolver.bonusOf` 保留（读 `BuffStack`），
新增 `bonusOfState`（读 `BuffState`）。v1 的 `BuffStack` 分支走老逻辑，
v2 的 `BuffState` 分支走新逻辑。**兼容模式下只用老分支**，保证 checksum 不变。

---

## 6. `TargetSelector`（W1 改）

```java
public static List<Integer> select(List<UnitDef> units, long[] hp, boolean[] alive,
                                   int actor, String type, DeterministicRandom random);

/** v2：带 context（供 ATTACKER / STRUCK_BY / TAUNT_TARGET 使用）。 */
public static List<Integer> select(List<UnitDef> units, long[] hp, boolean[] alive,
                                   int actor, String type, DeterministicRandom random,
                                   TriggerContext ctx);

/** v2：允许选中已阵亡单位（复活 / DEAD_ALL / ALLY_DEAD_ONE）。 */
public static List<Integer> selectIncludingDead(List<UnitDef> units, boolean[] alive,
                                                 int actor, String type,
                                                 TriggerContext ctx);
```

### 6.1 新目标类型的判定规则（**必须逐条照做**）

| type | 规则 | 稳定性要求 |
|---|---|---|
| `ATTACKER` | `ctx.attacker`，-1 则空 | — |
| `STRUCK_BY` | `ctx.victim`，-1 则空 | — |
| `ENEMY_RANDOM_N` | 存活敌人中随机 N 个 | **消耗随机数一次**（内部洗牌取样，不逐个消费） |
| `ENEMY_FRONT_N` | 存活敌人按 (row, slot) 升序取最前 N 个 | 不消耗随机数 |
| `ENEMY_HIGHEST_ATK` | 存活敌人攻击力最高者 | 并列取下标最小 |
| `ENEMY_LOWEST_ATK` | 存活敌人攻击力最低者 | 并列取下标最小 |
| `ENEMY_FURTHEST` | 离施法者最远（曼哈顿距离 → 行距 → slot 序） | 并列取下标最小 |
| `ADJACENT_ALL` | 曼哈顿距离 1 的**存活**单位（含友方） | 按下标升序 |
| `ALLY_DEAD_ONE` | 同阵营已阵亡者中**最早阵亡**的那个 | 无阵亡则空 |
| `DEAD_ALL` | 全体已阵亡单位 | 按下标升序 |
| `TAUNT_TARGET` | 带 `TAUNT` state 的存活敌人 | 多个时取下标最小 |

### 6.2 旧目标类型的语义**不许改**

`ENEMY_SINGLE`（九宫格单体寻敌）、`ENEMY_RANDOM`、`ENEMY_ALL`、`ENEMY_FRONT_RANK`、
`ENEMY_BACK_RANK`、`ENEMY_LANE`、`ENEMY_CROSS`、`ENEMY_LOWEST_HP`、`ALLY_ALL`、
`ALLY_LOWEST_HP`、`SELF` 的口径与 v1 **完全一致**（兼容验收）。

---

## 7. 结算顺序与 RNG 顺序（**跨语言契约，改动即改基线**）

### 7.1 伤害结算链

```
命中判定 → BLOCK → BARRIER → GUARD 改道 → 护盾吸收 → INVINCIBLE 归零
→ 减伤链（防御 → DMG_TAKEN → BARRIER 减免）→ 暴击（CRIT_IMMUNE 先查）→ 浮动
```

### 7.2 RNG 消费顺序

```
目标选择 → 条件 RANDOM_PCT → 命中 → 格挡 → 暴击 → 浮动
```

**兼容模式下（`allowEnergy=false` 且无新机制配置），RNG 消费顺序必须与 v1 相同**：
v1 是「目标选择（随机类才消费）→ 暴击 → 浮动」。新链路里多出来的
「命中 / 格挡」两步在兼容模式下**不消费随机数**（配置关闭 ⇒ 不掷骰）。

---

## 8. `BattleEngine`（W3 改）

### 8.1 新增运行时状态

在 v1 的 `hp/maxHp/actionBar/alive` 之外新增：

```java
long[] shield;   // 护盾值
int[] energy;    // 能量 0~10000
```

### 8.2 触发派发

```java
private static void fireTriggers(Context ctx, List<SkillSpec>[] owned,
                                 List<BattleEvent> events, String eventName,
                                 int single, long elapsed, int depth,
                                 TriggerContext triggerCtx);
```

新增规则：

1. **同一事件深度内，每个单位的每条被动最多触发一次**
   （防止「受击 → 反击 → 再受击 → 再反击」死循环）。超限**记 WARN 进战报 params**。
2. 触发顺序固定：**(side, slot, 技能列表下标) 升序**。
3. 深度上限仍由 `tuning.triggerDepthLimit` 控制。

### 8.3 新触发点的挂载位置

| 触发 | 挂载点 |
|---|---|
| `ON_DEAL_DAMAGE` | 伤害**发出**后（v1 的 `ON_HIT` 位置） |
| `ON_STRUCK` | 伤害**承受**后，且在 `ON_DEAL_DAMAGE` **之后** |
| `ON_CRIT_DEALT` | 暴击判定为真时，紧跟 `ON_DEAL_DAMAGE` |
| `ON_DODGED` | 闪避判定成功时 |
| `ON_KILL` | 目标死亡时，紧跟 `UNIT_DEAD` |
| `ON_HEAL_DEALT` | 治疗生效后 |
| `ON_BUFF_EXPIRE` | buff 到期 / 被驱散时 |
| `ON_SHIELD_BREAK` | 护盾从 >0 归零时 |
| `ON_ROUND_END` | 回合边界，**在 tickBuffs 之后** |
| `ON_ALLY_HP_BELOW` | 行动前判定（同 `ON_HP_BELOW` 的位置） |

---

## 9. 验收清单（M1 完成时逐条勾）

- [ ] `mvn clean test` 全绿，且**编译零告警**
- [ ] 同 seed 重复跑 1000 次，checksum 与事件流**逐条相同**
- [ ] 兼容模式（`allowEnergy=false`）下，v1 的 46 条技能 checksum **与 v1 基线一致**
- [ ] 10 种效果各有 ≥2 条正向 + ≥1 条负向用例，且**每种至少一个真实配置用例**
- [ ] 15 种触发各有 ≥1 条用例
- [ ] 22 种目标各有 ≥1 条用例
- [ ] 12 种 state 逐行有用例
- [ ] 负向篡改（改任意事件字段）100% 被 checksum 检出
- [ ] 12 单位 30 回合内稳定结算，benchmark 有数
- [ ] proto 禁 map 门禁仍绿

---

## 10. 禁止事项

1. **禁止改旧字段号、删旧字段、改旧语义。**
2. **禁止在 proto 里用 map。**
3. **禁止绕过配置硬编码新机制**——新效果/新 state 必须走配置。
4. **禁止在引擎里读时间 / 读环境变量 / 用静态可变状态。**
5. **禁止用 HashMap / HashSet 的迭代顺序决定结果。**
6. **禁止为了让测试通过而放宽断言**——测试红就改实现或改契约，别改测试。
