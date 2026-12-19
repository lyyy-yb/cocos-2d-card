# 12 月 19 日复测记录

[返回后续计划](../../三国模拟城池-开发质量复核与后续计划-2026-12-19.md) · [逐组结果 CSV](routes.csv) · [原 E1 基线](../2026-12-18-E1三日程/README.md)

## 版本与范围

`feature/sgcity-all` · `a8fe911ad0416c0643e26805a2f55efe24e047aa` · Windows · Node v26.1.0 · npm 11.13.0 · Vitest 5.1.2。

索引与 HEAD 一致。用 `git checkout-index` 导出独立副本，复用本机依赖，在副本的 `app/` 执行 `npm run sync-config` 与 `npm run check`。原因是默认用例会写入历史证据，原工作树已有南中 JSON 的时间戳差异。下列塔层临时用例在全量门禁完成后才加入副本，未改仓库源码。

| 项目 | 结果 |
|---|---|
| 配置与静态检查 | 同步 15 张表，塔层 1,500 行。112 个脚本解析与依赖检查通过，领域及 UI 类型、文案、静态布局全部通过 |
| 默认单测 | 106 文件 850 项通过，1 文件 1 项按环境跳过。Vite 配置加载与 Node localStorage 有非阻断警告 |
| 微信完整包 | 对原工作树已有 `app/build/wechatgame` 运行 `npm run check:size`、`npm run check:release`。主包 2.05 MB，启动 2.96 MB，整包 18.89 MB。扫描 1,135 文件，文本匹配 612 文件，禁止项零命中 |
| 产物识别 | `subpackages/main/game.js` 含 `chronicle`、`setTowerGoal`、`lastSquad`、`full-hp`。该文件 SHA-256 为 `C7046D7CD9981ADDE82C5D3E0068C07EFDC5E52E1EBB53E1B909A60D6B7931AA`，只标识这个文件 |

本次没有重新构建、上传、核对线上资源或操作手机。没有据此断言现有包与 HEAD 完全等价。

## 长测复现

在独立副本的 `app/` 新开 PowerShell，使用默认环境，不启用其他 `SG_Q6_*` 开关。每次调用同时执行预留城建和优先配装两条路线。每个目录单独保存两份完整结果，防止同名文件相互覆盖。

```powershell
$env:SG_Q6_STEPS = '6000'
$env:SG_Q6_AUTO = '1'
foreach ($mode in 'mix0','mix3','mix15','short') {
    $env:SG_Q6_SHORT = if ($mode -eq 'short') { '1' } else { '0' }
    $env:SG_Q6_MIX = if ($mode -eq 'short') { '0' } else { $mode.Substring(3) }
    foreach ($seed in 1..5) {
        $env:SG_Q6_SEED = "$seed"
        $env:SG_Q6_DIR = "review/$mode-seed$seed"
        npm.cmd run test -- tests/sg-q6-longrun.test.ts
        if ($LASTEXITCODE) { throw "$mode seed $seed" }
    }
}
```

- [长测脚本](../../../app/tests/sg-q6-longrun.test.ts)以 6,000 步为上限，八图首通就可结束。本次未启用 `SG_Q6_LENIENT`。脚本代办招募、打造、治疗与探索，战斗为自动模式。没有指定转职策略。
- [穿插爬塔脚本](../../../app/tests/sg-interleaved.ts)在相邻两图之间分配 0、3、15 层额度，共七个间隔。以实际结束层为准。`short` 只改纯主线脚本败后的时间推进，60 分钟改为 5 分钟。其他空转、缺粮或受阻的时间处理保持原样。
- CSV 从每个目录的 `reserve.json`、`gear.json` 提取。`steps` 是脚本步数，`mainBattles` 和 `loss01…08` 仅统计主线。`waitMinutes` 为 `report.waitedHours × 60` 四舍五入。`maxTeamLevel` 取 `tower.end.levels` 最大值。首停取 `stops[0]`，`idle` 表示脚本当时找不到已解锁且未首通的目标。空值记为 `-`。
- `matchesE1FourMetrics` 仅比较相同预算、穿插层数和种子的步数、主线战斗数、败场、模拟等待小时数。30 组均匹配。短等待为新增对照，不参与匹配。汇总中位数按每种预算的五个起点各自排序取中间值。

## 南中败场核对

CSV 末两列直接取完整结果的 `defeats['e0701+e0702']` 和 `defeats['e0790+e0791']`，未遇败记 0。前者为南中蛮兵与毒瘴猎手，后者为孟获与祝融。按敌方组成聚合，同一敌组可出现在不同格。分母为败场，无法据此计算单场胜率。

| 每组 10 条路线 | 主线总败场 | 南中总败场 | 蛮兵与猎手 | 孟获与祝融 |
|---|---:|---:|---:|---:|
| mix0 | 210 | 86 | 3 | 70 |
| mix3 | 33 | 2 | 0 | 2 |
| mix15 | 0 | 0 | 0 | 0 |
| short | 4,345 | 3,123 | 2,853 | 164 |

重点复现 `short / gear / seed 4`。第 218 步首通荆州，第 219 步南中首败后有 6 名伤员、2 名健康替补，0 药、21 粮。第 220 步再次失败时六人中有两名 3 级武将，其余均为 21 级。第 1,716 步才首通南中。全程 1,063 败，南中 803 败，其中 720 次是蛮兵与猎手。低等级替补与连败同时出现，是否存在因果关系仍需同档对照。

## 试炼塔复现

复制 [E3 测试](../../../app/tests/sg-e3-tower-goals.test.ts)为副本内的 `app/tests/review.test.ts`，在文件末尾追加以下用例，执行 `npm.cmd run test -- tests/review.test.ts --disableConsoleIntercept`。原 3 项与追加 1 项均通过。追加项用断言固定当前观察到的异常，修复后应改为预期行为断言。

```ts
it('复核：塔页跨组、历史阵容、满血与待结算改选', () => {
    const world = newWorld();
    unlockToFloor(world, 650);
    const s = world.session;
    expectOk(s.setTowerGoal(650, 'no-downs'), '零倒地');
    const k = expectOk(s.challengeTowerFloor(650), '挑战');
    const change = s.setTowerGoal(650, 'full-hp');
    const sum = craftSummary({win:true, hpPermille:1000});
    sum.unitStats![0].damageTaken=100;
    sum.unitStats![1].healingDone=100;
    expectOk(s.settleTowerBattle(k,sum,[]), '胜利');
    const v = s.getTowerView();
    const selected = s.state.tower.floors[650];
    const row = () => world.session.getTowerView().floors.find(f=>f.floor===650);
    const cross = {resume:v.resumeFloor, first:v.floors[0].floor, last:v.floors.at(-1)?.floor, has650:!!row()};
    const env = JSON.parse(world.storage.get(KEY)!);
    env.state.tower.resumeFloor=650;
    world.storage.set(KEY,JSON.stringify(env));
    world.session = reopen(world);
    const before = row()?.lastSquad;
    const active = world.session.state.activeSquadId;
    expectOk(world.session.renameSquad(active,'测试改名'), '改名');
    const idx = world.session.state.formation.findIndex(Boolean);
    expectOk(world.session.replaceFormationSlot(active,idx,null), '撤下');
    const after = row()?.lastSquad;
    console.log('REVIEW', JSON.stringify({changedWhilePending:change.ok,goal:selected?.goalId,met:selected?.goalMet,cross,before,after}));
    expect(cross.has650).toBe(false);
    expect(after?.heroes).not.toEqual(before?.heroes);
    expect(change.ok).toBe(true);
    expect(selected?.goalMet).toBe(true);
});
```

| 观察 | 实际返回 |
|---|---|
| 从 650 获胜后读取塔页 | 续战 651，列表只有 651～660，查不到 650。界面“上一层”只改本地选择，仍会查这份列表 |
| 把续战窗口调回 650 再改队 | “主队，周仓、廖化、关羽、王平、吴普”跟着变成“测试改名，廖化、关羽、王平、吴普”，期间没有再次打塔 |
| 选零倒地，进入待结算后改目标 | 会话接受了改选。合成战报包含受伤和治疗，终局生命 1000‰，`full-hp` 记为达成 |

这里验证的是会话、视图数据和合成战报。页面表现由 [TowerView](../../../app/assets/scripts/standalone/ui/TowerView.ts) 的 `select` 与 `renderContent` 推断，尚未在设备上点击复现。该测试没有验证真实玩家能否中途返回改选，也没有发现普通奖励被多发。

<a id="qx"></a>
## 补测 · 工坊与分城如何影响进入赤壁的选择

为[竞品借鉴计划 QX1、QX2](../../三国模拟城池-开发质量复核与后续计划-2026-12-19.md#strategy)补跑。沿用上方独立副本和 [sg-testkit](../../../app/tests/sg-testkit.ts)。6 项临时用例全部通过，含两种库存各三条政策分支。与原 40 组路线分开计数。合成初始状态，调用现有正式领域会话，未改规则、存档格式或正式测试文件。

### QX1 · 一笔预算，两种顺序

1. `newWorld()` 读取内存中的 `sgcity.save.main`，令涿郡、虎牢已首通，工坊一级，银 420、木 120、铁 30，其余使用新档值。调用 `refreshMapUnlocks` 后写回测试存储并 `reopen`。确认赤壁锁定，`costOf('forge','eq-01-shield')` 能报价。
2. 固定时钟，分别从同样起点执行下表操作。每次重开后检查银木铁与赤壁解锁。仅查费用的分支不调用升级或打造。

| 操作 | 实际银 / 木 / 铁 | 赤壁 |
|---|---|---|
| `forge('eq-01-shield')` 成功，再升工坊失败 | 320 / 120 / 12 | 锁定 |
| `upgradeBuilding('workshop')` 成功，再造盾失败 | 60 / 0 / 0 | 开放 |
| 只查费用 | 420 / 120 / 30 | 锁定 |

3. 另从仅涿郡首通的同库存档开始，升级工坊前后赤壁均锁定。上述四个用例覆盖两项前置的四种组合。缺额由[建筑表](../../../shared-config/sgcity/building.json)及[装备表](../../../shared-config/sgcity/equipment.json)与余额相减得到，未验证未来的页面提示。

### QX2 · 同一面团盾，最早备齐的政令随库存改变

仅涿郡首通，木材 120，庄园、仓库一级，不派工。追踪 `eq-01-shield`。每个组合均从新副本开始，`previewEstates(draft, 8)` 读取 `supply.proposed`，随后 `issueDecrees(draft)`。每次推进 60,000 毫秒，领取产出并尝试打造，首个成功分钟必须与预测相等。与[既有分城测试](../../../app/tests/sg-estate-production.test.ts)共用同一计时方法。

| 银 / 铁 | 均衡 预测 / 实际 | 军需 预测 / 实际 | 民生 预测 / 实际 |
|---|---|---|---|
| 1200 / 0 | 135 / 135 | 120 / 120 | 155 / 155 |
| 0 / 18 | 120 / 120 | 123 / 123 | 118 / 118 |

单位为模拟分钟。按分钟领取与一次离线领取是两种不同操作。这里未验证跨夜回执、正式玩家选择或界面易用性。

<a id="audit"></a>
## 二次复核 · 原计划中会影响排期或验收的情况

[返回问题与处理顺序](../../三国模拟城池-开发质量复核与后续计划-2026-12-19.md#audit)。仍使用 `a8fe911a` 副本，不含工作树后来出现的塔层改动。以下诊断不并入 40 组统计，未改动 [routes.csv](routes.csv)。移出临时诊断用例后，在独立基线复跑 `npm.cmd run check`，默认 106 文件 850 项通过，另 1 项按环境跳过。

### 赤壁前的首次停顿

按上方 `mix0` 默认参数重跑种子 3～5，两种预算照常执行。在[长测](../../../app/tests/sg-q6-longrun.test.ts)的临时副本中，仅在无目标的分支、前进 30 分钟之前打印装备优先路线的 `report.steps`、虎牢首通标记、建筑等级、库存和 `session.costOf('building','workshop')` 的 `missing`。三档此时虎牢均已通关，工坊均为一级。升级需 360 银、120 木、30 铁。

| 种子 | 首停步 | 现银 / 木 / 铁 | 首停缺口 | 赤壁前无目标次数 |
|---|---:|---|---|---:|
| 3 | 19 | 490 / 59 / 33 | 木 61 | 9 |
| 4 | 18 | 485 / 145 / 1 | 铁 29 | 7 |
| 5 | 18 | 565 / 185 / 6 | 铁 24 | 6 |

最后一列是该段的脚本空转次数。缺额取第一次，不能据此认定之后每次缺额相同，或玩家只能等待。三档首次进入赤壁时工坊均已二级。

### 少爬塔时，培养长测中途退出

在新的 PowerShell 会话中进入副本 `app/`，不启用其余 `SG_Q6_*` 开关。

```powershell
$env:SG_Q6_STEPS = '6000'
$env:SG_Q6_AUTO = '1'
$env:SG_Q6_MIX = '3'
$env:SG_Q6_SEED = '1'
$env:SG_Q6_BRANCH = 'first'
$env:SG_Q6_DEVELOP = '1'
$env:SG_Q6_DIR = 'audit/develop3plain'
npm.cmd run test -- tests/sg-q6-longrun.test.ts
```

**该命令失败，退出码 1。** `training-search.json` 已写出。寻访优先第 92 步通八图，末队六人均 27 级，塔 21 层，主线战斗 25 场、败 1 场。第 549 行要求 `jobs.length > 0`，实际为 0。后面两条策略因此未运行。另开 `HEALER/CAMPS/SHORT/REST/RECOVER/JADES` 六个同前缀开关后，第 100 步通八图，塔 24 层，同一断言失败。后一组允许额外爬塔，单独看待。

该断言仍可用于要求完成转职的已知路线。若想测没能转职的比例，需另写观察用例，保留未招募、未尝试和未通关的样本。原 40 组未启用 `SG_Q6_BRANCH`，不能作为这项比例的分母。

### 会话边界与界面核对

在副本 `app/tests/` 临时用例中复用 [sg-testkit](../../../app/tests/sg-testkit.ts) 的 `newWorld`、`advanceClock`、`reopen` 与 [E3](../../../app/tests/sg-e3-tower-goals.test.ts) 的解锁、合成战报辅助函数。需要指定初值时仅改内存存储的 `sgcity.save.main` 再重开。运行 `npm.cmd run test -- tests/plan-sidecases.test.ts --disableConsoleIntercept`，8 个诊断用例跑完。部分用例打印返回值，部分断言当前异常，均不代表修复通过。

| 复现操作 | 观察结果 |
|---|---|
| 650 层，`squad-1` 五人入塔，另一方案只留一人。待结算时执行 `applySquad('squad-2')`，以合成胜局结算后重开 | 切换成功，`floorRun.formation` 入场为五人，历史 `lastSquadId` 却为 `squad-2` |
| 新档 `maxUnlocked = 0`，执行 `setTowerGoal(650,'full-hp')` 后重开 | 返回成功，650 层留有 `full-hp` |
| 庄园与仓库分别设为 5/1、1/5，读 `getManorView().upgradePreview` 与仓库报价 | 5/1 提示两者已满级，仓库仍能报价。1/5 下一级容量显示“无” |
| 新档 0 银、120 木、30 铁，推进一小时，分别尝试升庄园和工坊，失败后重开 | 庄园分支余 50 银，工坊分支余 0 银。庄园先结算了产出，不能把余额变动一概算成扣款 |
| 新档先后追踪 `sig-h10003-weapon`、`sig-h10001-weapon`，读取 `getTrackedGoalView()` | 龙胆亮银枪、青龙偃月刀均提示去列传过渡领取，来源却分别指向荆州迷阵、虎牢古道 |
| 为后者补 `story:千里走单骑` 凭证，工坊设为二级，重开后对照报价 | 提示中写“工坊 3 级”。[报价实现](../../../app/assets/scripts/standalone/domain/session.ts)返回的是所差 3 级，实际要求 5 级 |
| 新档未招募，按[任务页](../../../app/assets/scripts/standalone/ui/QuestsView.ts)判断英雄数，再依次调用 `completeQuest`、`claimQuest`，任务 ID 为 `quest-recruit` | 初始五将满足大于四人的条件。可领 100 银、10 铁，第二次被拒，重开仍为已领。没有证据显示 40 组脚本领了此奖 |
| 下述同一存档分别立即领取和继续累积 | 两次收取共 40 铁，一次收取共 24 铁，差 16 铁 |

**离线对照步骤**　一级庄园与仓库，未派工，涿郡已首通，均衡政令，0 铁，追踪团盾。推进 2 小时，`previewEstates({},8)` 给出待领 16 铁、现策未来可收 24 铁。[预览](../../../app/assets/scripts/standalone/domain/production.ts)先在副本结清待领，真实账本没有变化。

- 现在收取 16 铁，再推进 8 小时收 24 铁，合计 40 铁。
- 只提交未变更的 `issueDecrees({})`，回执时间为 0。继续推进 8 小时后才领取，从上次结算起累计 10 小时受 3 小时上限约束，只得 24 铁。

以上用例直接调用会话。微信前后台自动收取、是否有入口在战中改队、按钮是否可达均须另测。另据[工坊页](../../../app/assets/scripts/standalone/ui/WorkshopView.ts)源码，普通打造先执行 `forge`，成功后才展示结果。

<a id="budget"></a>
### 工坊报价与配方条件

沿用上方 QX1 的虎牢已过、一级工坊、固定时钟和无待领产出起点。先尝试从存档里删除团盾配方，重开后发现该配方已恢复，首次打造成功。最初“团盾未学会”的测试假设失效。核对 [grantEarnedRecipes](../../../app/assets/scripts/standalone/domain/state.ts) 可知，一级品质配方会自动补学，二至四级品质按来源地图首通补学。

将“只可先升级”的样本改成镔铁战盾，另用未首通赤壁的装备测缺配方。在独立副本运行 `npm.cmd run test -- tests/plan-budgets-2.test.ts`，以下 8 个会话用例均通过。原有 420 银、120 木、30 铁样本仍见 [QX1](#qx)。

| 初始银 / 木 / 铁 | 调用与断言 | 用例 |
|---|---|---:|
| 460 / 120 / 48 | 升工坊和造团盾两种顺序都成功，重开银木铁全为 0 | 2 |
| 490 / 59 / 33 | 造团盾后查询升级缺额，缺木 61、铁 15 | 1 |
| 360 / 120 / 30 | 手动移除团盾配方，重开已补学，打造成功 | 1 |
| 600 / 120 / 72 | 已学 `eq-02-shield`，一级工坊报 `QUALITY_LOCKED`，升二级后打造成功，重开银木铁全为 0 | 1 |
| 900 / 120 / 150 | 赤壁未通，打造 `eq-03-ar` 返回 `BLUEPRINT_LOCKED` | 1 |
| 485 / 145 / 1 与 565 / 185 / 6 | 升级缺铁 29、24，造团盾缺铁 17、12。两项操作均失败，重开库存不变 | 2 |

以上只验证合成存档的领域行为。三档实测余额来自本页赤壁停顿记录，未把自然路线中的配方持有和穿戴状态当作已验证条件。

## 复现档 · 南中连败现场（2026-12-19，P0-1）

接上节。基线 a8fe911a 的 [repro/](repro/) 目录由 `SG_Q6_SNAP=1` 生成（长测机制见 [sg-q6-longrun.test.ts](../../../app/tests/sg-q6-longrun.test.ts)），两轮调用各跑预留城建与装备优先两条预算：

| 文件 | 口径 | 结果 |
|---|---|---|
| *-mix0-seed4.repro.json / *-w5-*.json | 败后等 5 分钟（主样本） | gear：1063 败、第 219 步南中首败、南中 803 败（蛮兵猎手 720、双首领 56、e0703 组 27）；reserve：948 败、南中 811 败，均与上文逐项一致 |
| *-mix0-seed4.repro-r2.json / *-w60-*.json | 败后等 60 分钟（对照） | gear 20 败、reserve 13 败，与原 40 组对照吻合 |

- **快照三类齐全**：首败前（w5 gear = 第 219 步南中，6 人 21 级、替补 H140/H035 各 3 级、0 药 21 粮）、换人后、同格第 3 败现场。信封带处境元数据与合法恢复手段清单（草药/粮/健康替补/伤层/可否扎营/银铁木），供 P1-1 直接取用。
- **分计发现（重要）**：`sameCellRetries=0、retreatReentries=1342`（gear/w5）——南中每败即全军重伤，`settleBattle` 当场强制回城，长测的「同格三败撤退」分支对灭团败局走不到。所谓 803 连败实际是「败→强制回城→再入图→同格再战」的循环，恢复手段只有等待足员与再战。P1-1 的对照应以此为主样本。
- **分歧定位**：`SG_Q6_BASELINE=<基线 repro 文件>` 复跑后自动写 *.divergence.json（首个分歧步、两侧事件、长度差）。复现输出全部走不覆盖写入；主报告在 SNAP 模式下同样不覆盖。
- 复现跑发生在本工作树（塔修复的未提交改动已在），但塔改动不触及远征路径，基线数字逐项吻合即证无影响。

## 塔修复与回归（P0-2/P0-3）

修复见提交 a2656e96（[session.ts](../../../app/assets/scripts/standalone/domain/session.ts)、[tower.ts](../../../app/assets/scripts/standalone/domain/tower.ts)、[TowerView.ts](../../../app/assets/scripts/standalone/ui/TowerView.ts)），回归 13 项见 [sg-tower-page-regression.test.ts](../../../app/tests/sg-tower-page-regression.test.ts)。会话接口与页面传参按 P0-5 契约核对后落地。

- **T1**：`towerView(focusFloor)` 分组窗口跟随浏览层；页面按所选层读详情。模拟器实测：650 胜后续战 651，点上一层能读到 650 的目标与历史，续战进度不动。
- **T2**：胜局归属以入场方案为准（`floorRun.entrySquadId`），结算时切队不改写；旧档无验证标记的记录隐藏历史，展示改名「上次通关所用方案」。回归覆盖入场后切队、结算后改名换人、旧档缺记录。
- **T3**：待结算期间 `setTowerGoal` 拒改（决斗与翻格两条路径）；「无伤通关」按既定判定改称「满血通关」。受伤回满与护盾吸收计达成、掉血不算，均有用例钉住。
- **T4**：目标写入按实际解锁进度校验，新档不能给 650 预写；取消空目标不再创建楼层记录。
- **回归**：650/1150/1500 跨组、入场切队、改名换人、失败重试、跨重开续战、锁层、空取消、改选重置/同目标不重置、重复提交同一结算键、决斗层与旧格子层收益分验、真实引擎一场（塔尾满配队 650 手动指挥完整链路）。默认门禁 107 文件 863 用例全绿（原 850 + 新增 13）。
- **微信模拟器**：新包冷启动 0 错误，塔页暗/明两主题体检 0 问题，截图见 [sim/](sim/)。待结算期间目标只读的页面分支由会话用例与代码评审覆盖，未在模拟器复现（需待结算状态下返回塔页的路径，留真机清单）。

## 首轮包与演练档（P0-4，部分完成）

| 项目 | 结果 |
|---|---|
| 构建 | 提交 18ac93ba 重建 `build:wechat`，产物完整性与 AppID 核对通过 |
| 包标识 | `subpackages/main/game.js` SHA-256 前 16 位 `EF257A2EBAAF6D9F`；含 `entrySquadId`、`上次通关所用方案`，配置含 `满血通关`（旧名零命中） |
| 体积与扫描 | 整包 18.89 MB 在预算内；1135 文件发布扫描零命中 |
| 演练档 | [v1-scenes/](v1-scenes/) 四份纯 JSON 信封：全军重伤零药无替补、虎牢两败、赤壁战前（420/120/30，报价与 QX1 样例逐项对账）、塔页验证-650胜后；[README](v1-scenes/README.md) 含构造方法与预期。生成器 [sg-v1-scenes.test.ts](../../../app/tests/sg-v1-scenes.test.ts) |
| 模拟器验证 | 冷启动 0 错误；主城、塔页（暗/明）体检 0 问题。**探索、战报、医帐、出征记四页的逐页模拟器验证未做**：模拟器系统输入不接收 CDP 注入、存储不跨重启，多页驱动超出采集脚本能力，待真机回归清单人工补验 |
| 演练隔离 | 导入演练档走游戏自带「检查 → 两次确认覆盖」，自动备份旧档；本次覆盖的是开发者工具里的全新档，玩家主档不在此环境 |

## 跨页接口（P0-5）

[接缝契约新增 2026-12-19 节](../../../doc/contracts/sgcity-seams.md)：塔页浏览层（本批已实现）、城务临时目标（QX2 批次）、返回来源与对象 ID（QX1/QX2/QX4 批次）的缺省兼容、取消与失效回退、临时上下文生命周期。`getTowerView(focusFloor?)` 为本批唯一落地的读模型变更，向后兼容。**该节为集成方起草，待评审确认后再扩 QX 批次实现。**

## 2A · 前置核对与 QX1/QX2 落地（2026-12-19，进行中）

按排期第 2A 行执行：P1-2 三项核对 → QX1-a/b → QX2 的涿郡、虎牢及收取对照。以下均按 `a8fe911a`→本轮提交的代码实测。

### P1-2 解锁核对（[p12-unlock/](p12-unlock/)）

长测新增 `SG_Q6_UNLOCK_TRACE=1` 台账（建筑升级差分、地图解锁时刻、无可打图时的缺口账：前置是否满足、建筑差额、升级报价、按现产量预计备齐分钟）。装备优先种子 3～5 全部复现「虎牢已通后卡赤壁」：

| 种子 | 首个无图可打 | 缺口 | 按现产量预计备齐 |
|---|---|---|---|
| 3 | 第 19 步 | 工坊差 1 级，缺木材 61 | 66 分钟 |
| 4 | 第 18 步 | 工坊差 1 级，缺精铁 29 | 55 分钟 |
| 5 | 第 18 步 | 工坊差 1 级，缺精铁 24 | 45 分钟 |

预留城建预算 0 次空转（留费机制生效）。**缺口本身 45~66 分钟就能补上，但原军令/任务/选图都不解释这件事，脚本与真人一样只能干等**——这是 QX1-a/b 的直接依据。锁图账按步落盘，复跑可用。

### P1-2 任务资格（核对 + 修复）

实锤：①「招募一名武将」按 `heroes>4` 判定——新档五将是初始发放，直接可领 100 银 10 铁；②「打造一件装备」按 `items>0` 判定——塔首通直接发放成品装备（如神机冠），持有不证明打造；③`completeQuest` 不校验任务 ID，未知 ID 可凭空完成领奖；④塔层任务按首通判定正确但文案写「挑战」且混入主目标链。领取幂等（completed/claimed 双守卫）本就正确。

修复（按计划既定口径）：招募与打造改真实事件计数（`recruitedCount` 新增、`workshop.totalForged` 从死字段修为真实递增）；任务 ID 白名单；四条任务全部按真实事件门完成（boss=map-01 首通、tower=通关第 1 层）；塔层任务改「通关试炼塔第 1 层 · 可选」，不占主目标链。旧档兼容：已领不追回、不重复；无计数的旧档不凭数量补判（对应计划「无法确定时不凭现有数量补发」），玩家再招募/再打造一次即可补领。

### P1-2 追踪来源（核对 + 部分修复）

实锤：龙胆亮银枪/青龙偃月刀配置来源为 `hero:h10003/h10001`（绑定武将），但装备详情来源直出内部键「hero:h10001」；主城追踪条对这类目标跳探索页（引去地图）；工坊打造列表对 `hero:` 来源显示「探索获取」误导去刷图。HeroDetail 的列传文案本身正确（酒馆 N 级 → 列传点亮）。

修复：装备详情来源统一走 `goalSourceLabel`（绑定武将 → 「需拥有武将「X」」/剧情图名，塔装 → 第 N 层）；主城追踪条按来源跳转——绑定武将已招募进其详情（列传/过渡领取入口）、未招募去酒馆，不再引去地图。**遗留到 DC1（2C）**：图鉴线索、仓库、工坊列表三处的 `hero:` 来源文案对齐与「当前、要求、差额」展示。

### QX1-a · 主城、任务、选图

军令按「先恢复在途（守关/遭遇/事件/结算带回）→ 首张可打新图 → 最近缺口解释 → 八图全通才塔」统一（此前无可打图直接指向塔）；缺口解释与选图锁卡共用新增的 `domain/unlock.ts` 纯函数（前置/建筑/差额同源）；选图锁卡按「当前、要求、差额」改写（虎牢已通 → 「工坊 Lv2（现 1，差 1 级）」）；升级后回城重查自动回到赤壁卡。任务页见上节。

### QX1-b · 两种支出互相报价

工坊页在「虎牢已通、赤壁等工坊等级」且存在定位/追踪配方时，并排比较升级费与配方费：分别可付合计不够 → 突出两个顺序的缺额（只查看不扣款）；品质/蓝图锁 → 说明先升工坊；原本缺料 → 单列原缺口；合计够 → 不出提示（无冲突警告）。报价全部经会话 `costOf`，取舍数学在 `unlock.ts` 纯函数，计划文档五种库存样例（420/460/490/600/485/565）逐项钉进 [sg-qx1-quote-quest.test.ts](../../../app/tests/sg-qx1-quote-quest.test.ts)。

### QX2 · 涿郡虎牢与收取对照

`previewEstates` 增加临时备料目标参数（缺省仍按主动追踪；不写追踪不落档，接缝契约 2026-12-19 节的既定形状）；分城页在虎牢已通只差工坊时可一键把备料切到「升级工坊」，离开恢复。回执对照：预览新增「不领直接离开」口径（整段受离线上限），与「现在收后离开」分行展示。离线验收样例逐数复现：涿郡 0 铁积 2 小时再离开 8 小时——现在收 16、之后 24、共 40；不领整段 24；仓五时 56/72，见测试。

### 边界与未验

会话与纯函数层有测试钉住（本轮 +12 用例，门禁 108 文件/875 全绿）；但 QX1-a/b、QX2 的**页面行为未做模拟器/真机逐页验证**，跨页返回路径（赤壁 → 工坊 → 城务 → 返回重报价）未验。工坊双报价在构建后可用微信模拟器按「赤壁战前-420-120-30」演练档目视验收（对照计划文档样例表）。DC1 三处来源文案与跨页返回随 2C。
# 12 月 19 日复测记录

[返回后续计划](../../三国模拟城池-开发质量复核与后续计划-2026-12-19.md) · [逐组结果 CSV](routes.csv) · [原 E1 基线](../2026-12-18-E1三日程/README.md)

## 版本与范围

`feature/sgcity-all` · `a8fe911ad0416c0643e26805a2f55efe24e047aa` · Windows · Node v26.1.0 · npm 11.13.0 · Vitest 5.1.2。

索引与 HEAD 一致。用 `git checkout-index` 导出独立副本，复用本机依赖，在副本的 `app/` 执行 `npm run sync-config` 与 `npm run check`。原因是默认用例会写入历史证据，原工作树已有南中 JSON 的时间戳差异。下列塔层临时用例在全量门禁完成后才加入副本，未改仓库源码。

| 项目 | 结果 |
|---|---|
| 配置与静态检查 | 同步 15 张表，塔层 1,500 行。112 个脚本解析与依赖检查通过，领域及 UI 类型、文案、静态布局全部通过 |
| 默认单测 | 106 文件 850 项通过，1 文件 1 项按环境跳过。Vite 配置加载与 Node localStorage 有非阻断警告 |
| 微信完整包 | 对原工作树已有 `app/build/wechatgame` 运行 `npm run check:size`、`npm run check:release`。主包 2.05 MB，启动 2.96 MB，整包 18.89 MB。扫描 1,135 文件，文本匹配 612 文件，禁止项零命中 |
| 产物识别 | `subpackages/main/game.js` 含 `chronicle`、`setTowerGoal`、`lastSquad`、`full-hp`。该文件 SHA-256 为 `C7046D7CD9981ADDE82C5D3E0068C07EFDC5E52E1EBB53E1B909A60D6B7931AA`，只标识这个文件 |

本次没有重新构建、上传、核对线上资源或操作手机。没有据此断言现有包与 HEAD 完全等价。

## 长测复现

在独立副本的 `app/` 新开 PowerShell，使用默认环境，不启用其他 `SG_Q6_*` 开关。每次调用同时执行预留城建和优先配装两条路线。每个目录单独保存两份完整结果，防止同名文件相互覆盖。

```powershell
$env:SG_Q6_STEPS = '6000'
$env:SG_Q6_AUTO = '1'
foreach ($mode in 'mix0','mix3','mix15','short') {
    $env:SG_Q6_SHORT = if ($mode -eq 'short') { '1' } else { '0' }
    $env:SG_Q6_MIX = if ($mode -eq 'short') { '0' } else { $mode.Substring(3) }
    foreach ($seed in 1..5) {
        $env:SG_Q6_SEED = "$seed"
        $env:SG_Q6_DIR = "review/$mode-seed$seed"
        npm.cmd run test -- tests/sg-q6-longrun.test.ts
        if ($LASTEXITCODE) { throw "$mode seed $seed" }
    }
}
```

- [长测脚本](../../../app/tests/sg-q6-longrun.test.ts)以 6,000 步为上限，八图首通就可结束。本次未启用 `SG_Q6_LENIENT`。脚本代办招募、打造、治疗与探索，战斗为自动模式。没有指定转职策略。
- [穿插爬塔脚本](../../../app/tests/sg-interleaved.ts)在相邻两图之间分配 0、3、15 层额度，共七个间隔。以实际结束层为准。`short` 只改纯主线脚本败后的时间推进，60 分钟改为 5 分钟。其他空转、缺粮或受阻的时间处理保持原样。
- CSV 从每个目录的 `reserve.json`、`gear.json` 提取。`steps` 是脚本步数，`mainBattles` 和 `loss01…08` 仅统计主线。`waitMinutes` 为 `report.waitedHours × 60` 四舍五入。`maxTeamLevel` 取 `tower.end.levels` 最大值。首停取 `stops[0]`，`idle` 表示脚本当时找不到已解锁且未首通的目标。空值记为 `-`。
- `matchesE1FourMetrics` 仅比较相同预算、穿插层数和种子的步数、主线战斗数、败场、模拟等待小时数。30 组均匹配。短等待为新增对照，不参与匹配。汇总中位数按每种预算的五个起点各自排序取中间值。

## 南中败场核对

CSV 末两列直接取完整结果的 `defeats['e0701+e0702']` 和 `defeats['e0790+e0791']`，未遇败记 0。前者为南中蛮兵与毒瘴猎手，后者为孟获与祝融。按敌方组成聚合，同一敌组可出现在不同格。分母为败场，无法据此计算单场胜率。

| 每组 10 条路线 | 主线总败场 | 南中总败场 | 蛮兵与猎手 | 孟获与祝融 |
|---|---:|---:|---:|---:|
| mix0 | 210 | 86 | 3 | 70 |
| mix3 | 33 | 2 | 0 | 2 |
| mix15 | 0 | 0 | 0 | 0 |
| short | 4,345 | 3,123 | 2,853 | 164 |

重点复现 `short / gear / seed 4`。第 218 步首通荆州，第 219 步南中首败后有 6 名伤员、2 名健康替补，0 药、21 粮。第 220 步再次失败时六人中有两名 3 级武将，其余均为 21 级。第 1,716 步才首通南中。全程 1,063 败，南中 803 败，其中 720 次是蛮兵与猎手。低等级替补与连败同时出现，是否存在因果关系仍需同档对照。

## 试炼塔复现

复制 [E3 测试](../../../app/tests/sg-e3-tower-goals.test.ts)为副本内的 `app/tests/review.test.ts`，在文件末尾追加以下用例，执行 `npm.cmd run test -- tests/review.test.ts --disableConsoleIntercept`。原 3 项与追加 1 项均通过。追加项用断言固定当前观察到的异常，修复后应改为预期行为断言。

```ts
it('复核：塔页跨组、历史阵容、满血与待结算改选', () => {
    const world = newWorld();
    unlockToFloor(world, 650);
    const s = world.session;
    expectOk(s.setTowerGoal(650, 'no-downs'), '零倒地');
    const k = expectOk(s.challengeTowerFloor(650), '挑战');
    const change = s.setTowerGoal(650, 'full-hp');
    const sum = craftSummary({win:true, hpPermille:1000});
    sum.unitStats![0].damageTaken=100;
    sum.unitStats![1].healingDone=100;
    expectOk(s.settleTowerBattle(k,sum,[]), '胜利');
    const v = s.getTowerView();
    const selected = s.state.tower.floors[650];
    const row = () => world.session.getTowerView().floors.find(f=>f.floor===650);
    const cross = {resume:v.resumeFloor, first:v.floors[0].floor, last:v.floors.at(-1)?.floor, has650:!!row()};
    const env = JSON.parse(world.storage.get(KEY)!);
    env.state.tower.resumeFloor=650;
    world.storage.set(KEY,JSON.stringify(env));
    world.session = reopen(world);
    const before = row()?.lastSquad;
    const active = world.session.state.activeSquadId;
    expectOk(world.session.renameSquad(active,'测试改名'), '改名');
    const idx = world.session.state.formation.findIndex(Boolean);
    expectOk(world.session.replaceFormationSlot(active,idx,null), '撤下');
    const after = row()?.lastSquad;
    console.log('REVIEW', JSON.stringify({changedWhilePending:change.ok,goal:selected?.goalId,met:selected?.goalMet,cross,before,after}));
    expect(cross.has650).toBe(false);
    expect(after?.heroes).not.toEqual(before?.heroes);
    expect(change.ok).toBe(true);
    expect(selected?.goalMet).toBe(true);
});
```

| 观察 | 实际返回 |
|---|---|
| 从 650 获胜后读取塔页 | 续战 651，列表只有 651～660，查不到 650。界面“上一层”只改本地选择，仍会查这份列表 |
| 把续战窗口调回 650 再改队 | “主队，周仓、廖化、关羽、王平、吴普”跟着变成“测试改名，廖化、关羽、王平、吴普”，期间没有再次打塔 |
| 选零倒地，进入待结算后改目标 | 会话接受了改选。合成战报包含受伤和治疗，终局生命 1000‰，`full-hp` 记为达成 |

这里验证的是会话、视图数据和合成战报。页面表现由 [TowerView](../../../app/assets/scripts/standalone/ui/TowerView.ts) 的 `select` 与 `renderContent` 推断，尚未在设备上点击复现。该测试没有验证真实玩家能否中途返回改选，也没有发现普通奖励被多发。

<a id="qx"></a>
## 补测 · 工坊与分城如何影响进入赤壁的选择

为[竞品借鉴计划 QX1、QX2](../../三国模拟城池-开发质量复核与后续计划-2026-12-19.md#strategy)补跑。沿用上方独立副本和 [sg-testkit](../../../app/tests/sg-testkit.ts)。6 项临时用例全部通过，含两种库存各三条政策分支。与原 40 组路线分开计数。合成初始状态，调用现有正式领域会话，未改规则、存档格式或正式测试文件。

### QX1 · 一笔预算，两种顺序

1. `newWorld()` 读取内存中的 `sgcity.save.main`，令涿郡、虎牢已首通，工坊一级，银 420、木 120、铁 30，其余使用新档值。调用 `refreshMapUnlocks` 后写回测试存储并 `reopen`。确认赤壁锁定，`costOf('forge','eq-01-shield')` 能报价。
2. 固定时钟，分别从同样起点执行下表操作。每次重开后检查银木铁与赤壁解锁。仅查费用的分支不调用升级或打造。

| 操作 | 实际银 / 木 / 铁 | 赤壁 |
|---|---|---|
| `forge('eq-01-shield')` 成功，再升工坊失败 | 320 / 120 / 12 | 锁定 |
| `upgradeBuilding('workshop')` 成功，再造盾失败 | 60 / 0 / 0 | 开放 |
| 只查费用 | 420 / 120 / 30 | 锁定 |

3. 另从仅涿郡首通的同库存档开始，升级工坊前后赤壁均锁定。上述四个用例覆盖两项前置的四种组合。缺额由[建筑表](../../../shared-config/sgcity/building.json)及[装备表](../../../shared-config/sgcity/equipment.json)与余额相减得到，未验证未来的页面提示。

### QX2 · 同一面团盾，最早备齐的政令随库存改变

仅涿郡首通，木材 120，庄园、仓库一级，不派工。追踪 `eq-01-shield`。每个组合均从新副本开始，`previewEstates(draft, 8)` 读取 `supply.proposed`，随后 `issueDecrees(draft)`。每次推进 60,000 毫秒，领取产出并尝试打造，首个成功分钟必须与预测相等。与[既有分城测试](../../../app/tests/sg-estate-production.test.ts)共用同一计时方法。

| 银 / 铁 | 均衡 预测 / 实际 | 军需 预测 / 实际 | 民生 预测 / 实际 |
|---|---|---|---|
| 1200 / 0 | 135 / 135 | 120 / 120 | 155 / 155 |
| 0 / 18 | 120 / 120 | 123 / 123 | 118 / 118 |

单位为模拟分钟。按分钟领取与一次离线领取是两种不同操作。这里未验证跨夜回执、正式玩家选择或界面易用性。

<a id="audit"></a>
## 二次复核 · 原计划中会影响排期或验收的情况

[返回问题与处理顺序](../../三国模拟城池-开发质量复核与后续计划-2026-12-19.md#audit)。仍使用 `a8fe911a` 副本，不含工作树后来出现的塔层改动。以下诊断不并入 40 组统计，未改动 [routes.csv](routes.csv)。移出临时诊断用例后，在独立基线复跑 `npm.cmd run check`，默认 106 文件 850 项通过，另 1 项按环境跳过。

### 赤壁前的首次停顿

按上方 `mix0` 默认参数重跑种子 3～5，两种预算照常执行。在[长测](../../../app/tests/sg-q6-longrun.test.ts)的临时副本中，仅在无目标的分支、前进 30 分钟之前打印装备优先路线的 `report.steps`、虎牢首通标记、建筑等级、库存和 `session.costOf('building','workshop')` 的 `missing`。三档此时虎牢均已通关，工坊均为一级。升级需 360 银、120 木、30 铁。

| 种子 | 首停步 | 现银 / 木 / 铁 | 首停缺口 | 赤壁前无目标次数 |
|---|---:|---|---|---:|
| 3 | 19 | 490 / 59 / 33 | 木 61 | 9 |
| 4 | 18 | 485 / 145 / 1 | 铁 29 | 7 |
| 5 | 18 | 565 / 185 / 6 | 铁 24 | 6 |

最后一列是该段的脚本空转次数。缺额取第一次，不能据此认定之后每次缺额相同，或玩家只能等待。三档首次进入赤壁时工坊均已二级。

### 少爬塔时，培养长测中途退出

在新的 PowerShell 会话中进入副本 `app/`，不启用其余 `SG_Q6_*` 开关。

```powershell
$env:SG_Q6_STEPS = '6000'
$env:SG_Q6_AUTO = '1'
$env:SG_Q6_MIX = '3'
$env:SG_Q6_SEED = '1'
$env:SG_Q6_BRANCH = 'first'
$env:SG_Q6_DEVELOP = '1'
$env:SG_Q6_DIR = 'audit/develop3plain'
npm.cmd run test -- tests/sg-q6-longrun.test.ts
```

**该命令失败，退出码 1。** `training-search.json` 已写出。寻访优先第 92 步通八图，末队六人均 27 级，塔 21 层，主线战斗 25 场、败 1 场。第 549 行要求 `jobs.length > 0`，实际为 0。后面两条策略因此未运行。另开 `HEALER/CAMPS/SHORT/REST/RECOVER/JADES` 六个同前缀开关后，第 100 步通八图，塔 24 层，同一断言失败。后一组允许额外爬塔，单独看待。

该断言仍可用于要求完成转职的已知路线。若想测没能转职的比例，需另写观察用例，保留未招募、未尝试和未通关的样本。原 40 组未启用 `SG_Q6_BRANCH`，不能作为这项比例的分母。

### 会话边界与界面核对

在副本 `app/tests/` 临时用例中复用 [sg-testkit](../../../app/tests/sg-testkit.ts) 的 `newWorld`、`advanceClock`、`reopen` 与 [E3](../../../app/tests/sg-e3-tower-goals.test.ts) 的解锁、合成战报辅助函数。需要指定初值时仅改内存存储的 `sgcity.save.main` 再重开。运行 `npm.cmd run test -- tests/plan-sidecases.test.ts --disableConsoleIntercept`，8 个诊断用例跑完。部分用例打印返回值，部分断言当前异常，均不代表修复通过。

| 复现操作 | 观察结果 |
|---|---|
| 650 层，`squad-1` 五人入塔，另一方案只留一人。待结算时执行 `applySquad('squad-2')`，以合成胜局结算后重开 | 切换成功，`floorRun.formation` 入场为五人，历史 `lastSquadId` 却为 `squad-2` |
| 新档 `maxUnlocked = 0`，执行 `setTowerGoal(650,'full-hp')` 后重开 | 返回成功，650 层留有 `full-hp` |
| 庄园与仓库分别设为 5/1、1/5，读 `getManorView().upgradePreview` 与仓库报价 | 5/1 提示两者已满级，仓库仍能报价。1/5 下一级容量显示“无” |
| 新档 0 银、120 木、30 铁，推进一小时，分别尝试升庄园和工坊，失败后重开 | 庄园分支余 50 银，工坊分支余 0 银。庄园先结算了产出，不能把余额变动一概算成扣款 |
| 新档先后追踪 `sig-h10003-weapon`、`sig-h10001-weapon`，读取 `getTrackedGoalView()` | 龙胆亮银枪、青龙偃月刀均提示去列传过渡领取，来源却分别指向荆州迷阵、虎牢古道 |
| 为后者补 `story:千里走单骑` 凭证，工坊设为二级，重开后对照报价 | 提示中写“工坊 3 级”。[报价实现](../../../app/assets/scripts/standalone/domain/session.ts)返回的是所差 3 级，实际要求 5 级 |
| 新档未招募，按[任务页](../../../app/assets/scripts/standalone/ui/QuestsView.ts)判断英雄数，再依次调用 `completeQuest`、`claimQuest`，任务 ID 为 `quest-recruit` | 初始五将满足大于四人的条件。可领 100 银、10 铁，第二次被拒，重开仍为已领。没有证据显示 40 组脚本领了此奖 |
| 下述同一存档分别立即领取和继续累积 | 两次收取共 40 铁，一次收取共 24 铁，差 16 铁 |

**离线对照步骤**　一级庄园与仓库，未派工，涿郡已首通，均衡政令，0 铁，追踪团盾。推进 2 小时，`previewEstates({},8)` 给出待领 16 铁、现策未来可收 24 铁。[预览](../../../app/assets/scripts/standalone/domain/production.ts)先在副本结清待领，真实账本没有变化。

- 现在收取 16 铁，再推进 8 小时收 24 铁，合计 40 铁。
- 只提交未变更的 `issueDecrees({})`，回执时间为 0。继续推进 8 小时后才领取，从上次结算起累计 10 小时受 3 小时上限约束，只得 24 铁。

以上用例直接调用会话。微信前后台自动收取、是否有入口在战中改队、按钮是否可达均须另测。另据[工坊页](../../../app/assets/scripts/standalone/ui/WorkshopView.ts)源码，普通打造先执行 `forge`，成功后才展示结果。

<a id="budget"></a>
### 工坊报价与配方条件

沿用上方 QX1 的虎牢已过、一级工坊、固定时钟和无待领产出起点。先尝试从存档里删除团盾配方，重开后发现该配方已恢复，首次打造成功。最初“团盾未学会”的测试假设失效。核对 [grantEarnedRecipes](../../../app/assets/scripts/standalone/domain/state.ts) 可知，一级品质配方会自动补学，二至四级品质按来源地图首通补学。

将“只可先升级”的样本改成镔铁战盾，另用未首通赤壁的装备测缺配方。在独立副本运行 `npm.cmd run test -- tests/plan-budgets-2.test.ts`，以下 8 个会话用例均通过。原有 420 银、120 木、30 铁样本仍见 [QX1](#qx)。

| 初始银 / 木 / 铁 | 调用与断言 | 用例 |
|---|---|---:|
| 460 / 120 / 48 | 升工坊和造团盾两种顺序都成功，重开银木铁全为 0 | 2 |
| 490 / 59 / 33 | 造团盾后查询升级缺额，缺木 61、铁 15 | 1 |
| 360 / 120 / 30 | 手动移除团盾配方，重开已补学，打造成功 | 1 |
| 600 / 120 / 72 | 已学 `eq-02-shield`，一级工坊报 `QUALITY_LOCKED`，升二级后打造成功，重开银木铁全为 0 | 1 |
| 900 / 120 / 150 | 赤壁未通，打造 `eq-03-ar` 返回 `BLUEPRINT_LOCKED` | 1 |
| 485 / 145 / 1 与 565 / 185 / 6 | 升级缺铁 29、24，造团盾缺铁 17、12。两项操作均失败，重开库存不变 | 2 |

以上只验证合成存档的领域行为。三档实测余额来自本页赤壁停顿记录，未把自然路线中的配方持有和穿戴状态当作已验证条件。

## 复现档 · 南中连败现场（2026-12-19，P0-1）

接上节。基线 a8fe911a 的 [repro/](repro/) 目录由 `SG_Q6_SNAP=1` 生成（长测机制见 [sg-q6-longrun.test.ts](../../../app/tests/sg-q6-longrun.test.ts)），两轮调用各跑预留城建与装备优先两条预算：

| 文件 | 口径 | 结果 |
|---|---|---|
| *-mix0-seed4.repro.json / *-w5-*.json | 败后等 5 分钟（主样本） | gear：1063 败、第 219 步南中首败、南中 803 败（蛮兵猎手 720、双首领 56、e0703 组 27）；reserve：948 败、南中 811 败，均与上文逐项一致 |
| *-mix0-seed4.repro-r2.json / *-w60-*.json | 败后等 60 分钟（对照） | gear 20 败、reserve 13 败，与原 40 组对照吻合 |

- **快照三类齐全**：首败前（w5 gear = 第 219 步南中，6 人 21 级、替补 H140/H035 各 3 级、0 药 21 粮）、换人后、同格第 3 败现场。信封带处境元数据与合法恢复手段清单（草药/粮/健康替补/伤层/可否扎营/银铁木），供 P1-1 直接取用。
- **分计发现（重要）**：`sameCellRetries=0、retreatReentries=1342`（gear/w5）——南中每败即全军重伤，`settleBattle` 当场强制回城，长测的「同格三败撤退」分支对灭团败局走不到。所谓 803 连败实际是「败→强制回城→再入图→同格再战」的循环，恢复手段只有等待足员与再战。P1-1 的对照应以此为主样本。
- **分歧定位**：`SG_Q6_BASELINE=<基线 repro 文件>` 复跑后自动写 *.divergence.json（首个分歧步、两侧事件、长度差）。复现输出全部走不覆盖写入；主报告在 SNAP 模式下同样不覆盖。
- 复现跑发生在本工作树（塔修复的未提交改动已在），但塔改动不触及远征路径，基线数字逐项吻合即证无影响。

## 塔修复与回归（P0-2/P0-3）

修复见提交 a2656e96（[session.ts](../../../app/assets/scripts/standalone/domain/session.ts)、[tower.ts](../../../app/assets/scripts/standalone/domain/tower.ts)、[TowerView.ts](../../../app/assets/scripts/standalone/ui/TowerView.ts)），回归 13 项见 [sg-tower-page-regression.test.ts](../../../app/tests/sg-tower-page-regression.test.ts)。会话接口与页面传参按 P0-5 契约核对后落地。

- **T1**：`towerView(focusFloor)` 分组窗口跟随浏览层；页面按所选层读详情。模拟器实测：650 胜后续战 651，点上一层能读到 650 的目标与历史，续战进度不动。
- **T2**：胜局归属以入场方案为准（`floorRun.entrySquadId`），结算时切队不改写；旧档无验证标记的记录隐藏历史，展示改名「上次通关所用方案」。回归覆盖入场后切队、结算后改名换人、旧档缺记录。
- **T3**：待结算期间 `setTowerGoal` 拒改（决斗与翻格两条路径）；「无伤通关」按既定判定改称「满血通关」。受伤回满与护盾吸收计达成、掉血不算，均有用例钉住。
- **T4**：目标写入按实际解锁进度校验，新档不能给 650 预写；取消空目标不再创建楼层记录。
- **回归**：650/1150/1500 跨组、入场切队、改名换人、失败重试、跨重开续战、锁层、空取消、改选重置/同目标不重置、重复提交同一结算键、决斗层与旧格子层收益分验、真实引擎一场（塔尾满配队 650 手动指挥完整链路）。默认门禁 107 文件 863 用例全绿（原 850 + 新增 13）。
- **微信模拟器**：新包冷启动 0 错误，塔页暗/明两主题体检 0 问题，截图见 [sim/](sim/)。待结算期间目标只读的页面分支由会话用例与代码评审覆盖，未在模拟器复现（需待结算状态下返回塔页的路径，留真机清单）。

## 首轮包与演练档（P0-4，部分完成）

| 项目 | 结果 |
|---|---|
| 构建 | 提交 18ac93ba 重建 `build:wechat`，产物完整性与 AppID 核对通过 |
| 包标识 | `subpackages/main/game.js` SHA-256 前 16 位 `EF257A2EBAAF6D9F`；含 `entrySquadId`、`上次通关所用方案`，配置含 `满血通关`（旧名零命中） |
| 体积与扫描 | 整包 18.89 MB 在预算内；1135 文件发布扫描零命中 |
| 演练档 | [v1-scenes/](v1-scenes/) 四份纯 JSON 信封：全军重伤零药无替补、虎牢两败、赤壁战前（420/120/30，报价与 QX1 样例逐项对账）、塔页验证-650胜后；[README](v1-scenes/README.md) 含构造方法与预期。生成器 [sg-v1-scenes.test.ts](../../../app/tests/sg-v1-scenes.test.ts) |
| 模拟器验证 | 冷启动 0 错误；主城、塔页（暗/明）体检 0 问题。**探索、战报、医帐、出征记四页的逐页模拟器验证未做**：模拟器系统输入不接收 CDP 注入、存储不跨重启，多页驱动超出采集脚本能力，待真机回归清单人工补验 |
| 演练隔离 | 导入演练档走游戏自带「检查 → 两次确认覆盖」，自动备份旧档；本次覆盖的是开发者工具里的全新档，玩家主档不在此环境 |

## 跨页接口（P0-5）

[接缝契约新增 2026-12-19 节](../../../doc/contracts/sgcity-seams.md)：塔页浏览层（本批已实现）、城务临时目标（QX2 批次）、返回来源与对象 ID（QX1/QX2/QX4 批次）的缺省兼容、取消与失效回退、临时上下文生命周期。`getTowerView(focusFloor?)` 为本批唯一落地的读模型变更，向后兼容。**该节为集成方起草，待评审确认后再扩 QX 批次实现。**

## 2A · 前置核对与 QX1/QX2 落地（2026-12-19，进行中）

按排期第 2A 行执行：P1-2 三项核对 → QX1-a/b → QX2 的涿郡、虎牢及收取对照。以下均按 `a8fe911a`→本轮提交的代码实测。

### P1-2 解锁核对（[p12-unlock/](p12-unlock/)）

长测新增 `SG_Q6_UNLOCK_TRACE=1` 台账（建筑升级差分、地图解锁时刻、无可打图时的缺口账：前置是否满足、建筑差额、升级报价、按现产量预计备齐分钟）。装备优先种子 3～5 全部复现「虎牢已通后卡赤壁」：

| 种子 | 首个无图可打 | 缺口 | 按现产量预计备齐 |
|---|---|---|---|
| 3 | 第 19 步 | 工坊差 1 级，缺木材 61 | 66 分钟 |
| 4 | 第 18 步 | 工坊差 1 级，缺精铁 29 | 55 分钟 |
| 5 | 第 18 步 | 工坊差 1 级，缺精铁 24 | 45 分钟 |

预留城建预算 0 次空转（留费机制生效）。**缺口本身 45~66 分钟就能补上，但原军令/任务/选图都不解释这件事，脚本与真人一样只能干等**——这是 QX1-a/b 的直接依据。锁图账按步落盘，复跑可用。

### P1-2 任务资格（核对 + 修复）

实锤：①「招募一名武将」按 `heroes>4` 判定——新档五将是初始发放，直接可领 100 银 10 铁；②「打造一件装备」按 `items>0` 判定——塔首通直接发放成品装备（如神机冠），持有不证明打造；③`completeQuest` 不校验任务 ID，未知 ID 可凭空完成领奖；④塔层任务按首通判定正确但文案写「挑战」且混入主目标链。领取幂等（completed/claimed 双守卫）本就正确。

修复（按计划既定口径）：招募与打造改真实事件计数（`recruitedCount` 新增、`workshop.totalForged` 从死字段修为真实递增）；任务 ID 白名单；四条任务全部按真实事件门完成（boss=map-01 首通、tower=通关第 1 层）；塔层任务改「通关试炼塔第 1 层 · 可选」，不占主目标链。旧档兼容：已领不追回、不重复；无计数的旧档不凭数量补判（对应计划「无法确定时不凭现有数量补发」），玩家再招募/再打造一次即可补领。

### P1-2 追踪来源（核对 + 部分修复）

实锤：龙胆亮银枪/青龙偃月刀配置来源为 `hero:h10003/h10001`（绑定武将），但装备详情来源直出内部键「hero:h10001」；主城追踪条对这类目标跳探索页（引去地图）；工坊打造列表对 `hero:` 来源显示「探索获取」误导去刷图。HeroDetail 的列传文案本身正确（酒馆 N 级 → 列传点亮）。

修复：装备详情来源统一走 `goalSourceLabel`（绑定武将 → 「需拥有武将「X」」/剧情图名，塔装 → 第 N 层）；主城追踪条按来源跳转——绑定武将已招募进其详情（列传/过渡领取入口）、未招募去酒馆，不再引去地图。**遗留到 DC1（2C）**：图鉴线索、仓库、工坊列表三处的 `hero:` 来源文案对齐与「当前、要求、差额」展示。

### QX1-a · 主城、任务、选图

军令按「先恢复在途（守关/遭遇/事件/结算带回）→ 首张可打新图 → 最近缺口解释 → 八图全通才塔」统一（此前无可打图直接指向塔）；缺口解释与选图锁卡共用新增的 `domain/unlock.ts` 纯函数（前置/建筑/差额同源）；选图锁卡按「当前、要求、差额」改写（虎牢已通 → 「工坊 Lv2（现 1，差 1 级）」）；升级后回城重查自动回到赤壁卡。任务页见上节。

### QX1-b · 两种支出互相报价

工坊页在「虎牢已通、赤壁等工坊等级」且存在定位/追踪配方时，并排比较升级费与配方费：分别可付合计不够 → 突出两个顺序的缺额（只查看不扣款）；品质/蓝图锁 → 说明先升工坊；原本缺料 → 单列原缺口；合计够 → 不出提示（无冲突警告）。报价全部经会话 `costOf`，取舍数学在 `unlock.ts` 纯函数，计划文档五种库存样例（420/460/490/600/485/565）逐项钉进 [sg-qx1-quote-quest.test.ts](../../../app/tests/sg-qx1-quote-quest.test.ts)。

### QX2 · 涿郡虎牢与收取对照

`previewEstates` 增加临时备料目标参数（缺省仍按主动追踪；不写追踪不落档，接缝契约 2026-12-19 节的既定形状）；分城页在虎牢已通只差工坊时可一键把备料切到「升级工坊」，离开恢复。回执对照：预览新增「不领直接离开」口径（整段受离线上限），与「现在收后离开」分行展示。离线验收样例逐数复现：涿郡 0 铁积 2 小时再离开 8 小时——现在收 16、之后 24、共 40；不领整段 24；仓五时 56/72，见测试。

### 边界与未验

会话与纯函数层有测试钉住（本轮 +12 用例，门禁 108 文件/875 全绿）；但 QX1-a/b、QX2 的**页面行为未做模拟器/真机逐页验证**，跨页返回路径（赤壁 → 工坊 → 城务 → 返回重报价）未验。工坊双报价在构建后可用微信模拟器按「赤壁战前-420-120-30」演练档目视验收（对照计划文档样例表）。DC1 三处来源文案与跨页返回随 2C。

### 2A 模拟器验收（2026-12-19，QX1-a/b 勾选依据）

包从本轮提交重建（期间抓到并修掉三处运行时问题，见下）。演练档 = 「赤壁战前-420-120-30」+ 追踪团盾，经游戏内导入流程注入，全程 `__sgAudit` 逐页核验：

| 页面 | 验收点 | 结果 |
|---|---|---|
| 主城 | 军令 = 「升级工坊 · 解锁赤壁水寨」（不再是「挑战试炼塔」）；追踪条「追踪 · 团盾」 | 通过，0 问题 |
| 工坊 | 双报价三行：分别可付合计不够 + 两个顺序的缺额（银两40·精铁18）+ 只查看不扣款 | 通过，0 问题 |
| 选图 | 赤壁卡「未解锁：工坊 Lv2（现 1，差 1 级）」；洛阳卡「未解锁：先通赤壁水寨」 | 通过，0 问题 |
| 任务 | 「当前主目标：招募一名武将（另有可选目标）」——五将不再冒充招募完成 | 通过，0 问题 |
| 分城 | 回执对照「不领 +150/+42/+108」分行；备料 chip「备料·工坊」→ 供给面板切「备料 · 升级工坊2级」 | 通过，0 问题 |

截图见 [sim/](sim/)（军令/双报价/锁卡/任务/分城×2）。无指定配方时工坊双报价不出现（规格「不擅选团盾」的上屏验证）。

**运行时抓到并修掉的三处**：①工坊双报价第二行过长——缩到 16 号且顶出卡片 43px，拆成三行短句；②选图锁卡两条件同行——同样缩字溢出，改为只报最近一个阻塞（前置未通先指前置，已通再报建筑差额）；③分城备料 chip 超宽且与「8 小时」页签热区重叠 17px，页签缩窄 + chip 短文案，热区不再相交。

**工具链坑（复现档验收必读）**：重建包后开发者工具可能仍跑上一次的编译缓存——本次锁卡修复重建后连续两轮重启都显示旧文案，`cli cache --clean compile --project <包路径>` 后才生效。以后每次重建包，重启前先清 compile 缓存。
