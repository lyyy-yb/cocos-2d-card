# 波 3b：30 卡 / 60 技能 / Buff 出表契约（内容线）

- 分支：`2c-wave3b`（基于 main `af019c9`）
- 依据：`doc/assets/wave3-id-ranges.json`（号段与视觉签名已锁）、`RoleDef` / `SkillDef` / `BuffDef` 校验规则
- 状态：**出表口径冻结**

---

## 1. 号段（实查为空闲）

| 资源 | 号段 | 数量 |
| --- | --- | ---: |
| roleId | 10011~10040 | 30 |
| personId | 511~540 | 30 |
| skillId | 20301~20360 | 60 |
| buffId | 538~567 | 30 |
| term NAME | 10011~10040 | 30 |
| term BIO | 40015~40044 | 30 |
| term SKILL_NAME | 20047~20106 | 60 |
| term SKILL_DESC | 30047~30106 | 60 |
| term BUFF_NAME | 50015~50044 | 30 |
| term BUFF_DESC | 60015~60044 | 30 |

`wave3-id-ranges.json` 中孙权的草稿职业 `LORD` 不在 `RoleDef.PROFESSIONS`（仅 WARRIOR/STRATEGIST/SUPPORT/GUARD），出表统一归一为 `WARRIOR`，人物仍为江东之主，词条与签名不变。

## 2. 卡面数值模板

`roleType=HERO`、`historyTag=正史`、`version=BASE`、`art.placeholder=true`；`rarityColor` 按阵营取现有色板。4 技能槽：第 1 槽为本包新主动技能，第 2 槽为本包新主动/被动技能，第 3/4 槽沿用同职业基础技能模板（避免 30 张卡全带空槽）。

| 职业 | 星级 | hp | atk | pdef | mdef | spd |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| GUARD | 5 | 19000 | 2500 | 1600 | 1200 | 92 |
| GUARD | 4 | 17000 | 2200 | 1450 | 1080 | 88 |
| WARRIOR | 5 | 15000 | 3200 | 1100 | 820 | 110 |
| WARRIOR | 4 | 13500 | 2850 | 980 | 730 | 106 |
| STRATEGIST | 5 | 13000 | 3000 | 780 | 1050 | 110 |
| STRATEGIST | 4 | 11800 | 2700 | 700 | 950 | 108 |
| SUPPORT | 5 | 13500 | 2500 | 820 | 1100 | 115 |
| SUPPORT | 4 | 12200 | 2250 | 750 | 1000 | 112 |

`person.json` 的 `alignment` 只取 `RoleDef.ALLOWED_ALIGNMENTS`：刘备/孙权=雄、周瑜=雄、诸葛亮类=卧龙、输出型=万人敌或飞将、治疗型=神医或闭月、其余按草稿语义映射。`bioTerm` 写 30 字以内人物定位，不放字面量进 role/person 表。

## 3. 技能与 Buff 模板

每张卡 2 个新技能，共 60 个；第一个技能挂 1 个本包新 buff（30 个），第二个技能使用已有 buff 或纯伤害/治疗，确保 `SkillDef.EFFECT_TYPES` 与 `TARGET_TYPES` 全部合法。

| 职业 | 技能 1（主动） | 技能 2（主动/被动） | 新 buff 语义 |
| --- | --- | --- | --- |
| WARRIOR / GUARD | `DAMAGE` + `ADD_BUFF`，物理，目标 `ENEMY_FRONT_RANK` / `ENEMY_SINGLE` | 嘲讽、破甲或全体增益，复用现有 buff | 自身攻击/防御提升（`BUFF`） |
| STRATEGIST | `DAMAGE` + `ADD_BUFF`，法术，目标 `ENEMY_ALL` / `ENEMY_FRONT_RANK` | 群体法术或减益，复用现有 debuff | 敌方攻击/防御降低（`DEBUFF`） |
| SUPPORT | `HEAL` / `SHIELD` + `ADD_BUFF`，目标 `ALLY_ALL` / `ALLY_LOWEST_HP` | 治疗、净化或速度增益 | 友方速度/防御提升（`BUFF`） |

所有技能 `slotType=ACTIVE`、`trigger.on=TURN_READY`、`energyCost=0`（主线兼容模式不耗能量）、`cooldown` 2~4、`priority` 90~110，效果系数沿用同职业既有技能区间，不新造数值模型。

## 4. 词条与文案

- 角色名 / 传记 / 技能名 / 技能描述 / buff 名 / buff 描述全部进主 `term.json`，数值表只存 id（铁律 8）。
- `TASK_DESC` 类型只用于 ≤16 字的商业化描述；技能描述用 `SKILL_DESC`，传记用 `BIO`，不受 16 字限制。
- 视觉签名沿用 `ART-STYLE.md` §5.2/§5.3 与 `tools/asset-pipeline/art-signatures.cjs` 已锁条目，本包不改写风格，只生成提示词与图。

## 5. 导表链

`config-excel/{role,person,skill,buff,term}.xlsx` → `GenExcelMain`（从 seeded JSON 生成源表）→ `ExportMain`（全量校验后回写 JSON）。不手工把 JSON 作为最终态。
