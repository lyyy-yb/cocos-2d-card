# 波 1 新战斗模式战报样例

> 生成器：`serve/tools/src/main/java/com/game/tools/Wave1FixtureMain.java`
> 这些是**真实引擎跑出来的战报**（engine=true、synthetic=false），不是按契约手写的合成战报——单位属性取 role.json + 成长曲线，技能与 buff 走真实配置，事件流与 checksum 由 sim-core 真跑一遍产出。

| 样例 | 玩法 | 模式 id | 胜负规则 | 覆盖点 |
|---|---|---|---|---|
| `wave1-dungeon-exp-v2.json` | 日常副本（经验） | 2 | ANNIHILATE | 副本模式的战斗模式 id |
| `wave1-tower-v2.json` | 试炼塔 | 5 | ANNIHILATE | 塔的多敌布局与模式 id |
| `wave1-world-boss-v2.json` | 世界 Boss | 6 | DAMAGE_RANK | 伤害排名：战报要能反映打了多少伤害 |

> 实验室的 checksum runner 会用客户端 `BattleChecksum.ts` 重算校验和比对；replay runner 对 `version === "v2"` 的样例按 v1 动态事件播放。

## 边界

1. 本次只**新增** fixture 与本索引，不改 lab 侧的生成脚本与索引文件（实验室录制归 WorkBuddy）。
2. 样例用的敌方角色与等级取 provisional 配置；内容线补完数值表后，重跑本工具即可刷新样例。
3. `wave1-world-boss-v2.json` 的 `damageDealt` 字段是服务端结算口径的对照值：服务端从事件流累加 DAMAGE 事件得到伤害，两者必须一致。
