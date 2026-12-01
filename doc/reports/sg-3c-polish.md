# sg-3c 第三批交付报告：数值微调、提审前文案与 BGM 试产

> 分支 `sg-3c-polish`，工作树 `E:/youxiworkspace/game-sg-3c`，基线 `standalone-wechat-sgcity@b9d179a`。只本地提交，未推送、未合并。
> 任务来源：用户 2026-12-01 第三批派单；背景依据 `doc/reports/sg2-integration.md` §4/§5 与 `doc/reports/sg-2c-balance-fix.md` 测量表。

## 1. 做了什么

| 项 | 结论 | 提交 |
|---|---|---|
| sg3c-1 数值微调 | 只动两个 Boss 的生命：张角 20000→22000、周瑜 45000→43650。四组数字全部入目标区间；三条哨兵未破；测量表 1~3 全绿 | `13ca8e1` |
| sg3c-2 事件核对 | 18 条事件（6 模板 × 3 图）逐条核对成本、奖励、单位与文案；修正 `event-01-caravan` 反向文案；伏兵方向维持；新增 3 条性质测试 | `6775884` |
| sg3c-3 BGM 试产 | 核对 Suno / Mureka / Udio / Lyria 3 的商用授权原文；登记提示词草案、参数、归档路径与体积试算。**实际候选未生成**，原因见 §4 | `5c66c02` |
| sg3c-4 交付报告 | 本文件 | — |

### 环境前置说明

任务书描述的 `game-sg-3c` 工作树与 `sg-3c-polish` 分支在开工时并不存在。已从集成分支基线 `b9d179a` 新建该分支与工作树；`app/node_modules` 用 Windows 目录联接指向 `game-sg/app/node_modules`（不复制、不改包版本、不新增依赖），使 `npm run check` 可运行。

## 2. 四组数字前后对照

| 指标 | 第二批实测 | 第三批实测 | 目标 | 结论 |
|---|---:|---:|---:|:---:|
| 普通节点时长 | 15.9~30.7s | **15.9~30.7s** | 15~35s | ✅ 未受影响 |
| 精英节点时长 | 25.0~32.4s | **25.0~32.4s** | 25~45s | ✅ 未受影响 |
| 首图 Boss 张角（推荐打法） | 41.7s | **45.5s** | ≥45s | ✅ +3.8s |
| 终局 Boss 周瑜（推荐打法） | 91.7s | **87.7s** | ≤90s | ✅ −4.0s |

调整过程（每轮都跑测量表 + 哨兵）：

1. 张角 HP +8%（20000→21600）、周瑜 HP −3%（45000→43650）：张角 44.5s，仍差 0.5s；周瑜 87.7s 已达标。
2. 张角额外减攻击（80→76）：推荐打法时长仍 44.5s（英雄输出是瓶颈），但自动胜场从 48.3s 拉到 51.4s。对目标无贡献，回退。
3. 张角 HP 提到 22000（+10%）：45.5s，越线；回退攻击后复核仍是 45.5s。

张角生命幅度 +10% 略超任务书建议的 8% 上沿：+8% 实测 44.5s 不足，降攻击对推荐打法无效，只有继续加生命才能越过硬下限。英雄侧、技能表与战斗引擎均未改动。

### 哨兵与机制未被破坏

- 初始阵容全自动 12 场：张角 **0/12**（48.3s）、华雄 **0/12**（24.2s）、周瑜 **0/12**（25.9s）。三条已转正的哨兵全部通过。
- 推荐打法全部节点仍为 `win`；三个 Boss 的机制事件计数与第二批一致：张角手动 3 次打断蓄力、华雄手动 6 次点名 + 1 次阶段切换、周瑜手动 4 次范围蓄力技 + 2 次阶段切换。
- 手动通关画像、主动时长 60~120 分钟属于第二批已测/未测项，本批未重测墙钟时间。

### 事件核对结论

- 18 条事件的每个选项都带完整 `cost` 对象（空对象表示免费），页面可直接据此置灰；资源键均为已登记资源，无非法单位。
- 伏兵模板维持「迎战 `cost={}`、绕路收粮草」，与计划 §4.2 一致，已写进 `sgcity-data.md` v1.4。
- `reward.blueprint`（通用锻造资源）与 `blueprintIds`（解锁的具体配方）数量可以不等，`event-03-supplies` 给 2 蓝图 + 解锁 1 配方是有意设计，不改。
- 工匠求助的计划描述「换取装备强化机会」由奖励中的精铁 + 银两兑现（二者是锻造/进阶成本输入），不是直接发强化券。
- 修正 `event-01-caravan` 文案：原文「商旅愿意以精铁换取军需银两」与「购买精铁」选项方向相反，改为「商旅运来一批精铁，只收现银。」

## 3. 命令输出原文

### npm run check（最终，工作树 `app/`）


``````text

> check
> npm run check:parse && npm run check:deps && npm run check:types && npm run test


> check:parse
> node tools/check-ts-parse.cjs

[check-ts-parse] 59 个文件，0 条解析诊断

> check:deps
> node tools/check-standalone-deps.cjs

依赖方向门禁通过：59 个文件，0 违规

> check:types
> node tools/check-standalone-types.cjs

类型门禁通过（standalone/contract|domain|save|data：tsc --noEmit 0 错）

> test
> vitest run

(!) Your Vite config uses features that are unsupported by `configLoader: 'native'`, which is planned to become the default in a future major version of Vite:
  - ESM syntax in a file loaded as CommonJS (vitest.config.ts:1:1). Use a `.mjs` extension or set `"type": "module"` in the closest package.json
Set `VITE_CONFIG_NATIVE_IGNORE_WARNING=true` to suppress this warning.

 RUN  v5.1.2 E:/youxiworkspace/game-sg-3c/app

 ✓ tests/sg-platform-storage.test.ts (2 tests) 23ms
 ✓ tests/sg-battle-baseline.test.ts (1 test) 23ms
 ✓ tests/sg-battle-perf.test.ts (1 test) 82ms
 ✓ tests/sg-battle-fix.test.ts (18 tests) 33ms
 ✓ tests/sg-battle-manual.test.ts (4 tests) 35ms
 ✓ tests/sg-domain-session.test.ts (12 tests) 162ms
 ✓ tests/sg-battle-engine.test.ts (10 tests) 252ms
 ✓ tests/sg-data-skill.test.ts (10 tests) 28ms
 ✓ tests/sg-data-config.test.ts (11 tests) 37ms
 ✓ tests/reddot-tree.test.ts (10 tests) 14ms
 ✓ tests/sg-integration-save.test.ts (6 tests) 16ms
 ✓ tests/event-bus.test.ts (5 tests) 10ms
 ✓ tests/sg-save-store.test.ts (9 tests) 12ms
 ✓ tests/sg-contract-storage.test.ts (4 tests) 8ms
 ✓ tests/sg-integration-adapter.test.ts (7 tests) 96ms
 ✓ tests/asset-paths.test.ts (5 tests) 6ms
stdout | tests/sg-integration-headless.test.ts > 集成 · 无头机器人从新档玩通切片全程 > 真实表 + 真实引擎 + 真实存档：三张图全部首通，全程不违反不变量
[无头机器人] {"steps":22,"battles":12,"losses":0,"waits":0,"waitedHours":0,"restarts":2,"eventStuck":0,"forged":6,"promoted":2,"recruited":2,"finalLevels":["Lv13+1","Lv13+1","Lv13+0","Lv13+0"]} 资源 {"silver":20,"food":102,"wood":389,"iron":234,"blueprint":6}

stdout | tests/sg-data-balance.test.ts > sg2c-2 · 数值测量表 > 推荐等级下每个战斗节点的时长与操作次数
[测量表 1 · 节点时长] [{"map":"map-01","level":2,"nodes":[{"node":"n01","kind":"battle","seconds":15.9,"outcome":"win","manuals":6},{"node":"n03","kind":"battle","seconds":21.7,"outcome":"win","manuals":8},{"node":"n05","kind":"elite","seconds":25,"outcome":"win","manuals":8},{"node":"n07","kind":"boss","seconds":45.5,"outcome":"win","manuals":15}]},{"map":"map-02","level":8,"nodes":[{"node":"n01","kind":"battle","seconds":30.7,"outcome":"win","manuals":10},{"node":"n03","kind":"battle","seconds":23.8,"outcome":"win","manuals":8},{"node":"n05","kind":"elite","seconds":32.4,"outcome":"win","manuals":12},{"node":"n07","kind":"boss","seconds":52.9,"outcome":"win","manuals":15}]},{"map":"map-03","level":13,"nodes":[{"node":"n01","kind":"battle","seconds":22.8,"outcome":"win","manuals":8},{"node":"n03","kind":"battle","seconds":29.4,"outcome":"win","manuals":10},{"node":"n05","kind":"elite","seconds":26.7,"outcome":"win","manuals":10},{"node":"n07","kind":"boss","seconds":87.7,"outcome":"win","manuals":22}]}]

 ✓ tests/perf-sampler.test.ts (1 test) 3ms
 ✓ tests/sg-domain-repair.test.ts (13 tests) 192ms
stdout | tests/sg-data-balance.test.ts > sg2c-2 · 数值测量表 > 三个 Boss 初始阵容全自动各打 12 次的胜场数
[测量表 2 · Boss 自动胜场] [{"boss":"e0190","wins":0,"of":12,"avgSeconds":48.3},{"boss":"e0290","wins":0,"of":12,"avgSeconds":24.2},{"boss":"e0390","wins":0,"of":12,"avgSeconds":25.9}]

stdout | tests/sg-integration-headless.test.ts > 集成 · 无头机器人从新档玩通切片全程 > 全自动也能玩通：说明进程本身不依赖任何手动操作
[无头机器人·全自动] {"steps":40,"battles":24,"losses":6,"waits":2,"waitedHours":2,"restarts":4,"eventStuck":0,"forged":6,"promoted":4,"recruited":2,"finalLevels":["Lv14+1","Lv14+1","Lv14+1","Lv14+1"]}

 ✓ tests/sg-integration-headless.test.ts (5 tests) 260ms
stdout | tests/sg-data-balance.test.ts > sg2c-2 · 数值测量表 > Boss 机制在实战里出现，手动操作能改变结果
[测量表 3 · Boss 机制] [{"boss":"e0190","auto":{"ticks":1605,"timeline":0,"events":494,"chargeStart":4,"chargeInterrupt":0,"chargeRelease":4,"phase":0,"mark":0,"aoe":4},"manual":{"ticks":2371,"timeline":18,"events":7213,"chargeStart":6,"chargeInterrupt":3,"chargeRelease":3,"phase":1,"mark":0,"aoe":6}},{"boss":"e0290","auto":{"ticks":1376,"timeline":0,"events":500,"chargeStart":0,"chargeInterrupt":0,"chargeRelease":0,"phase":0,"mark":4,"aoe":0},"manual":{"ticks":2076,"timeline":16,"events":6180,"chargeStart":0,"chargeInterrupt":0,"chargeRelease":0,"phase":1,"mark":6,"aoe":0}},{"boss":"e0390","auto":{"ticks":1616,"timeline":0,"events":706,"chargeStart":3,"chargeInterrupt":0,"chargeRelease":3,"phase":1,"mark":0,"aoe":3},"manual":{"ticks":2632,"timeline":22,"events":8806,"chargeStart":4,"chargeInterrupt":1,"chargeRelease":3,"phase":2,"mark":0,"aoe":4}}]

 ✓ tests/sg-data-balance.test.ts (3 tests) 317ms

 Test Files  20 passed (20)
      Tests  137 passed (137)
   Start at  15:49:22
   Duration  1.64s (transform 55%, tests 28%, import 14%, worker 3%)
``````


## 4. 未决项

| 项 | 状态与影响 | Owner |
|---|---|---|
| 正式 BGM 候选未生成 | 授权明确可商用且可导出文件的只有 Suno Pro/Premier 与 Mureka Pro/付费 API，两者都需要账号持有人自己的付费订阅或 API 余额；本环境没有该账号。Udio 现行条款禁止商用且已关闭下载；Lyria 3 在 OpenRouter 页面未写商用授权、Google 文档只说明带 SynthID，按「条款不明不用」处理。工具清单、提示词草案、参数、归档路径与体积试算已登记在 `doc/assets/sgcity-audio-ledger.md`，占位 BGM 未替换 | 用户提供付费账号或 API 额度 → WorkBuddy 生成并登记 |
| 张角生命幅度 +10% | 略超建议的 8% 上沿，但 +8% 实测 44.5s 不达 45s 硬指标，降攻击对推荐打法无效。若必须压回 8% 以内，需要放宽 45s 下限或改战斗节奏（归战斗线） | 用户拍板 / 内容线后续批次 |
| 主动时长 60~120 分钟 | 沿用第二批的步数/战斗场数代理指标，仍未测墙钟时间 | 用户真机试玩 / Claude |
| 真机全程回归 | 第二批预览已通并已扫码试玩；第三批数值改动后尚未重推预览 | 用户 + Claude（sg2b-3） |
| `skill` bundle 两张 fallback 去留 | 集成报告 §5 第 7 条，本批不在改动范围，维持现状 | WorkBuddy（后续批次）/ 集成方 |

## 5. 给客户端线的须知

- **无需改代码**：本批只改 `shared-config/sgcity/enemy.json`、`event.json` 的文案、契约与测试；表结构未变，存档版本未变。
- 事件选项置灰可直接读 `option.cost`：空对象代表免费；非空时按 `silver/food/wood/iron/blueprint` 五种资源键比较当前资源。不要另写一套「推测成本」。
- 伏兵事件的迎战选项免费、绕路选项收粮草，这是已写进契约的设计，不要按通用逻辑给迎战置灰。
- `reward.blueprint` 是通用蓝图资源数量，`blueprintIds` 是解锁的具体配方 id，二者数量可以不等；界面若同时展示，不要当成同一个东西。
- 数值改动在下次 `npm run build:wechat` 时由 `sync-config` 自动同步到包内，无需手工改 `app/assets/bundles/config`。
- 占位 BGM 仍是三首程序化合成曲（0.74MB），本批**没有替换**；用户选定正式候选后按同名覆盖并重跑体积门禁。

## 6. Git log


``````text
5c66c02 sg3c-3: 登记 BGM 试产工具授权核对与候选提示词
6775884 sg3c-2: 核对事件成本文案并固化伏兵方向
13ca8e1 sg3c-1: 微调两处 Boss 生命，四个数值目标全部达标
``````
