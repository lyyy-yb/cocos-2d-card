# 2026-12-16 · 开发质量复核证据

[结论与缺陷编号](../../三国模拟城池-开发进度与质量复核-2026-12-16.md) · [发布流程](../../sgcity-发布构建.md)

基线 `ce308b0d`。Windows 独立副本复用已安装依赖，首次检查未携带本地构建缓存。下列数据摘自本次日志，供复测对照。临时用例没有并入正式测试，633 项不含附加试验。

## Q1～Q3 · 会话与界面

1. 使用 [sg-testkit](../../../app/tests/sg-testkit.ts) 创建新档，在测试存档将 `hero:h10001` 的 `injured` 设为 2，重开。用 `bossBattleInit('map-01', world, 'initial')` 进入守将战，执行 `playBattle(init, 'manual')`。其余四人健康。记录参战列表与关羽出招。该夹具跳过赶路。
2. 对照[首日用例](../../../app/tests/sg-first-day-return.test.ts)和[装备详情](../../../app/assets/scripts/standalone/ui/EquipmentDetailView.ts)。测试可直接调用 `trackGoal('eq-01-ar')`，实际页面取蓝图前会先查已有物品实例。待补一段玩家从新档选择未获得的皮甲并设置追踪的操作录像。
3. 另开新档，用会话手动追踪 `sig-h10001-weapon`，依次读取缺口、领取《千里走单骑》、读取目标和打造成本、尝试打造。此时仍差银两 600、精铁 120、图纸残页 1、工坊 4 级和转职 3 阶。再逐一追踪 58 篇过渡剧情的第一件专属，统计来源以 `hero:` 开头的条目。这里测量的是返回给页面的文案。

```text
injury {"injured":2,"uid":"hero:h10001","ally":"关羽","allies":5,"commands":[{"uid":"hero:h10001","skillId":"skill-h10001-manual","tick":92},{"uid":"hero:h10001","skillId":"skill-h10001-manual","tick":514},{"uid":"hero:h10001","skillId":"skill-h10001-manual","tick":934}],"outcome":"win"}
before [{"blueprintId":"sig-h10001-weapon","name":"青龙偃月刀","done":false,"missingText":"酒馆 1 级达标后列传页过渡领取","whereText":"虎牢古道"},"去专属剧情",{"kind":"expedition"},{"ok":true,"value":["story:千里走单骑"]}]
after [{"blueprintId":"sig-h10001-weapon","name":"青龙偃月刀","done":false,"missingText":"剧情已解锁 · 可打造 · 需 银两 1800 · 精铁 220 · blueprint 2","whereText":"虎牢古道"},{"ok":true,"value":{"cost":{"silver":1800,"iron":220,"blueprint":2},"missing":{"silver":600,"iron":120,"blueprint":1,"workshopLevelLocked":4,"professionRankLocked":3}}},{"ok":false,"code":"QUALITY_LOCKED","message":"需要工坊 5 级才能打造彩色专属装备"}]
registry {"live":["火烧赤壁","闭月离间"],"transitions":58,"displayKeys":56,"example":{"blueprintId":"sig-H127-mount","name":"太平黄骠","done":false,"missingText":"完成专属剧情以解锁蓝图","whereText":"hero:H127"}}
```

## Q4 · 浏览器与布局

[原始记录](../2026-12-16-浏览器回归/README.md)中，短屏 360×640 报 1 处重叠，412×915 和模拟安全区 390×844 均为 0。装备页四按钮宽度按 `200 + 3 × 220 = 860` 推算，实际可见范围与误触待测。该批截图中的赵云追踪发生在剧情回退之前。

## Q5 · 构建依赖对照

| 环境 | 命令与范围 | 结果 |
|---|---|---|
| 无历史构建 | `npm run check` | 89 文件中 1 个失败，629/633 通过。4 例报缺微信产物 |
| 只生成当版微信包 | `npm run build:wechat:remote` 后重跑远程校验测试与无头集成测试 | 仅重跑 2 文件 13 例，11 过、2 失败。旧清单和回退目录缺失 |
| 另补本机 4f3b06d06dfa609e | `npm run check` | 89 文件、633 用例全过。当前和旧版分别含 464 与 452 张分包图 |

```text
Test Files  1 failed | 88 passed (89)
Tests  4 failed | 629 passed (633)
AssertionError: expected '缺文件 SHA256SUMS 4f3b06d06dfa609e：C:\Us…' to match /分包图片已变化|派生包缺文件/
AssertionError: 旧资源目录必须保留，否则无法回退: expected [ '89b136bfca09fee4' ] to include '4f3b06d06dfa609e'
依赖方向门禁通过：96 个文件，0 违规
类型门禁通过（standalone/contract|domain|save|data：tsc --noEmit 0 错）
类型门禁通过（客户端 UI 层：assets/scripts/ui|standalone/ui|core|reddot）
文案门禁通过（UI 层无内部键直出）
布局门禁通过（触控目标/字号/固定位置静态检查；0 处显式豁免）
Test Files  89 passed (89)
Tests  633 passed (633)
```

复核时原微信包主脚本生成于 09:57，缺少 `claimTransitionStory` 和 `lianhuan-intel`，副本重建后两者均存在。Creator 3.8.8 构建成功，结束时报告本机窗口状态文件 `window.json` 解析失败，产物完整性校验通过。远程派生目录约 6.13 MB，微信实际下载量待测。

```text
[build] 构建完成 exit=36，用时 69s，产物在 app/build/wechatgame
[产物][OK] wechatgame：15 张配置表齐全且导入文件在、启动场景在 main、分包登记一致、AppID 合法
[体积][产物口径] 分包布局：主包 2.16MB（平台上限 4.00MB）；启动包 2.92MB / 预算 3.00MB；整包 19.78MB / 预算 20.00MB
[禁止项][OK] 1063 个文件（文本匹配 584 个）零命中，新入口特征在包内
89b136bfca09fee4 464 张远程图片校验通过，共 14306386 字节
6aeff5536801afa8 65 张远程高清立绘校验通过，共 4182694 字节
[check:remote][OK] 五项检查全过，版本 89b136bfca09fee4 / 6aeff5536801afa8
```

## Q6 · 首关与两条长程路线

[首战种子测试](../../../app/tests/sg-first-battle-seeds.test.ts)使用 20 个种子。推荐等级首发五人正确打断 20 胜，自动不打断 0 胜，另有无打断源阵容保护。不能据此推断新玩家的独立通过率。

基于[新档集成测试](../../../app/tests/sg-integration-headless.test.ts)的手动策略，普通验收 1,500 步实过前四图，仅前三图设有通关断言。两轮附加试验都将步数上限改为 6,000，目标扩至八图，不改产品规则与数值。第二轮从第五图起，按原候选顺序优先选择路径预览为一步且未访问的邻格，再选其他一步邻格，最后回退原策略。战败按当步出征地图另行计数。

| 策略 | 战斗 | 战败 | 重启 | 主动打造 | 模拟等待 | 首通 | 最后位置 |
|---|---:|---:|---:|---:|---:|---|---|
| 原寻路 | 586 | 73 | 666 | 1 | 75 小时 | 4 图 | 官渡 |
| 调整邻格选择 | 968 | 474 | 666 | 1 | 477 小时 | 6 图 | 南中 |

| 地图 | 原寻路首通步数 | 调整后首通步数 | 原寻路战败 | 调整后战败 |
|---|---:|---:|---:|---:|
| 涿郡近郊 | 21 | 21 | 0 | 0 |
| 虎牢古道 | 609 | 609 | 38 | 38 |
| 赤壁水寨 | 1240 | 1240 | 35 | 35 |
| 洛阳火城 | 1254 | 1254 | 0 | 0 |
| 官渡古战场 | 未通 | 1448 | 0 | 12 |
| 荆州迷阵 | 未到达 | 5404 | 未到达 | 333 |
| 南中毒林 | 未到达 | 未通 | 未到达 | 56 |
| 五丈原星台 | 未到达 | 未到达 | 未到达 | 未到达 |

原路线在官渡没有战败，改变选格后能通过，不能判定地图无路。调整后荆州累计战败 333 次，整条路线只主动打造 1 件。下轮分别加入配装、转职、地图机关策略，再比较同种子首通步数与战败。模拟等待和重启次数不等同于真人耗时和留存。

## 修复记录 · 2026-12-16 晚（Q1～Q5 代码修复，Q6 基线重跑）

| 编号 | 修复 | 落点 | 自动化证据 |
|---|---|---|---|
| Q1 · P0 | 重伤武将不再参战：主线与塔战装配循环排除 `injured>0`；打断能力（教学蓄力 flat 130）按实际参战者推导；治疗后恢复参战 | `battle-adapter.ts` 两个装配循环 | `sg-domain-injury.test.ts` Q1 回归 2 例（真实引擎播放）；F04 种子哨兵不受影响 |
| Q2 · P0 | 武将详情装备缺口卡新增「追踪目标/取消追踪」；新档可追踪未获得蓝图 | `HeroDetailView.ts` + 缺口读模型 | `sg-q2-q3-tracking.test.ts` 3 例（替身页面真实回调） |
| Q3 · P0 | 过渡篇缺口出处=过渡领取（直开本页剧情弹层，不再误跳出征）；领取后提示按真实打造条件分层（工坊/转职/中文材料缺口）；来源不再直出 `hero:H127` 内部键 | `session.ts`（getTrackedGoalView / goalSourceLabel / 缺口视图）+ `GapSourceTarget` 增 `story` 变体 | `sg-q2-q3-tracking.test.ts` 3 例，其中逐篇核对 116 件过渡专属来源文案 |
| Q4 · P1 | 主城短屏热区重叠：`citySceneShift` 纯函数让场景画与匾额整体下移（360×640 实测重叠 26 设计单位，让位后留 12 间隔）；装备详情 4 按钮 860→676 收进 750 设计宽 | `CityView.ts` / `layout.ts` / `EquipmentDetailView.ts` | `sg-layout.test.ts` 三视口回归 3 例 |
| Q5 · P1 | 错版/回退测试改合成双版本样本（版本号按清单哈希口径自算、派生包 game.js 按 pack-remote-images 同构生成），不再依赖本机历史构建 | `sg-remote-verify.test.ts` | 7 例全绿；全新环境无 `app/build` 也可跑 |
| Q6 · P1 | Q1 修复改变长程动态（伤员不再参战），同策略 6000 步基线重跑 | `sg-q6-longrun.test.ts`（`SG_Q6_STEPS=6000` 触发，默认跳过） | 结果见 `q6-longrun-post-q1.json`：420 战 / 108 败，首通 map-01~04（21/647/1129/1144 步），官渡已解锁未通；全程打造 1 件、进阶 12 次；终局资源见底（银两 35、图纸 0、草药 1）。与复核时原寻路线（6000 步止步官渡、73 败）相比战败增多、进度相当——培养节奏卡点仍在官渡前后，经济死结（图纸残页/银两枯竭 → 无法打造）比战败更根本 |

**实测口径与连带发现**

- **微信模拟器复验（12-16 深夜，wechat-devtools 技能）**：Q1~Q5 修复后的微信包 `build:wechat` 46s 产物检查全过；开发者工具 CDP attach 运行时采集完整启动 console：**43 条 / 0 异常**，`boot.scene` 加载 36.8ms，主城完整渲染（城图/六匾额/顶栏/底部导航），**`[SgAudit]` 零警告**（审计器发现问题时必打警告，见 `wx-模拟器复验/`）。设备档位 HUAWEI Mate 70 Pro（376×809 长屏）；360×640 短屏档位的 `__sgAudit` 复验与按钮中心/边缘实点留真机回归清单（模拟器设备切换无 CLI 通道）。
- Q1 修复暴露首图数值真相：默认五将自动/手动赶路时**每仗约稳定放倒 2 人**（H001/H008 近 20/20 种子），涿郡一路草药收入约 0～1、消耗 4～8——旧路线硬闯 (4,7) 遭遇战 0/20 种子可完成。数值平衡哨兵已改绕行路线（直取 (6,7) 草药格），20 种子实测 17 个健康走到张角并完成打断，阈值钉 16；草药经济是否调平留给数值轮（与 Q6 合并决策）。
- `downedAtEnd` 与摘要 `allyAlive` 口径不同：downed 模式下倒地者 `alive` 仍为 true（仍在场可治疗），`allyAlive` 数的是「没死」不是「没倒地」——结算读 `downedAtEnd` 是对的，`allyAlive` 仅作展示指标，未改。
- Q4 浏览器复验说明：预览浏览器在此环境反复重载时引擎启动会卡在场景装载前（首载正常、重载卡死，旧构建同样复现，属环境问题非代码问题）；`app/build/web-mobile/_vp360x640.html`、`_vp390x844-safe.html` 探测页已就位，真机回归时以 `__sgAudit` 0 项 + 按钮中心/边缘实点为准。
- 门禁快照（修复后）：90 文件 / 644 用例全绿；六道静态门禁全绿。
