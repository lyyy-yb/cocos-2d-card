# v2 扩展事件战报样例（索引）

本目录下的 @@v2-*.json@@ 是 v2 战斗内核的扩展事件样例，由 @@serve/tools/src/main/java/com/game/tools/BattleV2SampleMain.java@@ 生成。

生成命令（PowerShell 下 @@-Dexec.args@@ 必须整体单引号，否则被拆成多个参数）：

`
cd serve
mvn -q -pl tools exec:java @@-Dexec.mainClass=com.game.tools.BattleV2SampleMain@@ @@-Dexec.args=<仓库根> <仓库根>/lab/fixtures/battle@@
`

## 样例清单

| 文件 | 覆盖机制 | 关键事件 | 关键字段 |
| --- | --- | --- | --- |
| @@v2-shield.json@@ | SHIELD 护盾 | @@BUFF_ADD@@ | @@shield@@ |
| @@v2-energy.json@@ | ENERGY 能量条 | @@ENERGY_CHANGE@@ | @@energy@@ |
| @@v2-push-bar.json@@ | PUSH_BAR 行动条推移 | @@POSITION_SHIFT@@ | @@barBefore@@ |
| @@v2-swap-pos.json@@ | SWAP_POS 位置交换 | @@POSITION_SHIFT@@ | @@swappedWith@@ |
| @@v2-buff-stack.json@@ | ADD_BUFF 叠层 | @@BUFF_ADD@@ | @@stacks@@ |

> 这些样例是 v2 口径（@@version: "v2"@@）。实验室的 checksum runner 会用客户端 @@BattleChecksum.ts@@ 重算校验和比对；replay runner 对 @@version === "v2"@@ 的样例按 v1 动态事件播放（v2 适配器尚未提供）。

## 配置缺口（内容线待补）

1. 技能 21001（SHIELD）没配 @@buffId@@，而引擎要求 SHIELD 必须有来源 buff（护盾随它到期清零）——真跑到那条技能会抛 @@IllegalArgumentException@@；本样例用合成技能 29091 + 借 524（结界）承载。
2. 配置里可叠的 buff（531 / 536 / 537）没有任何技能应用，叠层链路在真实对局里从未触发；本样例用合成技能 29090 跑出该链路，真实技能待内容线补。
3. 配置里没有专门的「护盾来源 buff」，建议内容线补一条（如 538 护盾）并挂到 SHIELD 技能上。
4. 承载 v2 技能的 6 个怪物（80013~80018）没有任何关卡会刷出来，所以 v2 的五条新链路在真实对局里一次都没跑过。
5. 护盾吸收的量<b>没有进战报</b>：引擎算出了 @@shieldAbsorbed@@ 但没有任何事件字段承载它，客户端只能看到「被打了但没掉血」，分不清是护盾吸收还是打空了。
