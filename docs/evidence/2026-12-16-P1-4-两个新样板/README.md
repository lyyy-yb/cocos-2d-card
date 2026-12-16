# P1-4 两个新样板 · 设计与验收

- 日期：2026-12-16
- 依据：docs/三国模拟城池-后续开发计划-2026-12-16.md §P1-4、附录 B
- 分支：feature/sgcity-all（本地提交，不推送）
- 状态：已实装并通过门禁（提交号见本节尾）
- 口径：两篇从 transition 接成 live；判定走 STORY_REGISTRY 查表，列传阅读文案独立保留
- 用户可见部分先写本文，确认后再动代码

## 通用判定口径（承接 P1-3）

守关胜利时 storyVictories(current, map.id, gridCell.type) 按登记表返回待写凭证，addUnique 去重写进 signatureUnlocks。
两篇共用：requireGridMode=true、requireBossCell=true、requireObjectiveNotDone=true、requireHealthyHero=true、
凭证即剧情 id（story:火烧赤壁 / story:闭月离间）。手动 unlockSignature 对 live 篇一律拒绝。
断点恢复：触发选择写入的 flag 存在 expedition.flags，随存档持久化；重开（reopen）后未通关仍可继续行军。

## 样板一 · 周瑜《火烧赤壁》（H091，酒馆 5 级）

| 项 | 定稿 |
|---|---|
| 入口地图 | map-03 赤壁水寨（boss 格 e0390「周瑜」） |
| 入口事件 | event-03-intel「赤壁火攻图」（已在 map-03 事件池，测试以存档注入该事件复现） |
| 触发选择 | 选项 read「研究火攻图」→ 写 flag chibi-fire-plan（另一选项 sell 换取军资不写 flag，作对照路线） |
| 胜负判定 | 本次网格出征、未达主目标、队伍含健康的周瑜(H091)、持 chibi-fire-plan、在 boss 格击败 e0390 → 胜；战败/中途回城不解锁 |
| 胜利凭证 | story:火烧赤壁，永久写 signatureUnlocks，重复结算只写一次 |
| 断点恢复 | chibi-fire-plan 落在 expedition.flags；东风台/火船标记也落在 flags，重开后继续可读可走 |
| 专属装备 | sig-H091-mount「赤壁赤骥」、sig-H091-weapon「赤焰火羽扇」；ownerHeroId=H091、signatureUnlockId=story:火烧赤壁、工坊 5/转职 3（读配置） |

### 风向与火船的复用（不另造系统）

赤壁图已有机制原样复用：东风台(6,6) 写 wind-east、西风台(3,3) 写 wind-west 且互相清除；
火船(5,5)/(8,7) 写 fire-ship-1/fire-ship-2。battle-adapter.ts 的 chibiPreparation 早已把这些 flags
映射成 Boss 战配置（未清火船留「火油舟师」、东风把焚舟换成弱化版、两艘全清撤掉焚舟）。
本项只把「研究火攻图」作为剧情触发，战斗编制仍走同一函数；证据里对比带/不带战前准备的 Boss 阵容。

### 我方周瑜与敌方周瑜的叙事关系（定稿）

敌方 e0390 是据守赤壁水寨、替曹军守水的同名敌将（我方周瑜的镜像敌手），不是玩家武将本人。
我方周瑜(H091)是玩家从五级酒馆招募的江东都督。叙事：须借东风、焚火船、亲破这位据水寨的同名守将，
方能坐实「火烧赤壁」之名。该关系写进登记表 victory/eventProgress、列传故事文案与本文，三处一致。

## 样板二 · 貂蝉《闭月离间》（H133，酒馆 4 级）

| 项 | 定稿 |
|---|---|
| 入口地图 | map-04 洛阳（boss 格 e0490「董卓」） |
| 入口事件 | event-04-intel「斥候回报」（已在 map-04 事件池，新增 sow 选项；测试以存档注入该事件复现） |
| 触发选择 | 选项 sow「散布离间（连环计）」→ 写 flag lianhuan-intel（另一选项 free 听他说完不写 flag，作对照路线） |
| 胜负判定 | 本次网格出征、未达主目标、队伍含健康的貂蝉(H133)、持 lianhuan-intel、在 boss 格击败 e0490 → 胜 |
| 胜利凭证 | story:闭月离间，永久写 signatureUnlocks，重复结算只写一次 |
| 断点恢复 | lianhuan-intel 落在 expedition.flags，重开后继续可读 |
| 专属装备 | sig-H133-mount「闭月胭脂」、sig-H133-weapon「闭月流云扇」；ownerHeroId=H133、signatureUnlockId=story:闭月离间、工坊 5/转职 2（读配置） |

### 情报选择造成的可观察变化（定稿，仅一处）

范围仅一处、复用现有战斗装配：在 map-04 Boss 战，若带 lianhuan-intel，
从董卓(e0490)的技能表里移除 skill-e0490-taunt（董卓·焚城令：蓄力 60 tick 的全体群伤技，附带 150 tick 嘲讽）——叙事为连环计离间其军心，董卓不再施放焚城令。
不带该 flag 时阵容与技能完全不变。可观察点为 nodeBattle() 里 e0490 的技能列表差异，
用同阵容同种子的两条路线直接对照；不新增事件分支之外的系统，不改地图格、不改数值表。

## 同阵容同种子两路线对照

- 周瑜路线 A（走条件）：event-03-intel 选 read → 落 chibi-fire-plan → 打 Boss → 解锁一次。
- 周瑜路线 B（不走条件）：同种子同阵容，选 sell → 无 flag → 打 Boss 胜也不解锁。
- 貂蝉路线 A（走条件）：event-04-intel 选 sow → 落 lianhuan-intel → Boss 技能列表少 taunt → 打 Boss → 解锁一次。
- 貂蝉路线 B（不走条件）：同种子同阵容，选 free → 无 flag → Boss 技能列表保留 taunt → 打 Boss 胜也不解锁。
- 边界（参照 P1-1）：缺席、重伤、跳过情报、重开续行、重复结算、旧档已解锁；证明未达不解锁、达成只解锁一次。

## 替用户做的设计选择（待确认）

1. 貂蝉入口定在 map-04 洛阳、把「离间」表现为 Boss 少一招蓄力群伤技「董卓·焚城令」（而非改敌人数/加新事件分支）——选它是因为复用现有装配、范围最小、可观察且不碰数值表。
2. 周瑜的解锁只以「研究火攻图」flag 为准，东风/火船继续作为既有战前准备机制影响 Boss 编制，不作为硬性解锁条件，避免出现找不到火船的死墙。
3. 两篇都要求武将健康在队、未达主目标；injured/缺席一律不解锁，与赵云口径一致。

## 验收证据（自动化由测试写入本目录）

- [x] p1-4-registry-summary.json：两篇登记字段与装备 id
- [x] p1-4-zhouyu-full-flow.json / p1-4-zhouyu-skip-route.json：周瑜 A/B 路线解锁结果
- [x] p1-4-diaocan-contrast.json / p1-4-diaocan-skip-route.json：貂蝉 A/B 路线技能列表与解锁结果
- [x] p1-4-zhouyu-absent-injured.json / p1-4-diaocan-absent-injured.json：缺席、重伤边界（重开续行与重复结算在 full-flow 内）
- [x] p1-4-diaocan-sow-formation.json / p1-4-zhouyu-read-formation.json：没招/缺席/重伤选 sow 不落 flag 且董卓保留焚城令，周瑜缺席读图不落 flag
- npm run check：通过（88 文件 / 627 用例；基线 87/614，本项累计新增 1 文件 / 13 用例。六门禁全绿）
- 浏览器：已实测（2026-12-16，四条情报路线真实点击均通过，见回归汇总）；微信真机：未实测（留空框）——Cocos 像素层 Node 渲染不了的部分沿用会话命令 + 读模型。


## 实现要点（与设计差异）

- 事件选项写 flag 用统一的 storyChoiceFlag(state, ...) 查表函数（personalStories.ts），复用 formationHasHero 做阵容健康前置：没招/缺席/重伤一律不落标记，与赵云 aid 同口径；赵云救援仍保留 aid 分支独立判定。
- 貂蝉 sow 选项加在既有 event-04-intel 上；未改地图格、未改数值表。周瑜 read 选项为 event-03-intel 既有项，按钮文案由「研究变阵」改为「研究火攻图」，与登记表目标文案、列传文案统一。
- 测试驱动真实会话命令与真实战斗引擎，不注入战斗摘要；Boss 战固定高于推荐的等级以保证两条路线必胜，差异只在剧情 flag。
- docs/evidence/testable-v1/mechanism-contrast.json 为跑测试自动重生成的时间戳，一并提交；P1-3 两份证据因实时篇数 2→4 自动重生成。

## 复核后修正（同日追加）

主对话核对发现三处，已按下列方式改定（设计方向不变）：

1. **阵容前置**：storyChoiceFlag 现接收 state，写 flag 前检查触发武将健康在队（没招/缺席/重伤都不写）——与赵云 aid 同口径。补测：没招貂蝉/貂蝉缺席/貂蝉重伤选 sow，nodeBattle 里董卓仍保留 skill-e0490-taunt；周瑜缺席选 read 不落 chibi-fire-plan。
2. **被移除技能正名**：skill-e0490-taunt 实为「董卓·焚城令」（蓄力 60 tick、群伤 380、嘲讽 150 tick），不是聚兵技，也没有聚兵机制。README、登记表 victory、列传文案、战斗注释与测试说明里的「嘲讽聚兵/聚兵/嘲讽技」统一改为「蓄力群伤技「董卓·焚城令」」；技能本身未动。
3. **按钮文案统一**：event-03-intel 的 read 按钮由「研究变阵」改为「研究火攻图」，与登记表目标文案「读火攻图」、列传「先读火攻图定计」一致；确认无其他地图或测试引用旧按钮文案。

## 真机验收（浏览器回归见汇总，真机仍待补）

浏览器回归：已在 Cocos Web Mobile 构建里用真实点击/返回手势跑过并截图，逐项结果（通过/失败/未测）见 [2026-12-16 浏览器回归汇总](../../2026-12-16-浏览器回归/README.md)。


| 设备 | 状态 |
|---|---|
| 短屏 Android | 待测 |
| 长屏 Android | 待测 |
| iPhone 安全区 | 待测 |

提交号：546fca97（主实现）、c68531a3（回填提交号）、319b89bf（复核修正：阵容前置/技能正名/按钮文案）。均在本地 feature/sgcity-all，未推送。
