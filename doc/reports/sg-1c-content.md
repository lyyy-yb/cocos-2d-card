# sg-1c-content 内容线交付报告

> 分支：`sg-1c-content`（工作树 `E:/youxiworkspace/game-sg-1c`）；基线 `standalone-wechat-sgcity`。
> 日期：2026-12-01。产物仅提交本地，不推送、不合并。
> 本报告对应任务书 `docs/三国模拟城池-任务书.md` 的 sg1c-1～sg1c-6。

## 1. 做了什么

| 任务 | 交付 | 关键结果 |
|---|---|---|
| sg1c-1 数据契约与出表 | `doc/contracts/sgcity-data.md` v1.1 + `shared-config/sgcity/*.json` + `standalone/data/**` + `sg-data-config.test.ts` | 6 职业、12 英雄、4 建筑、5 资源、3 地图 21 节点、18 事件、9 装备、12 敌人、进阶与全局常量；整数、千分比、字符串 id、表间引用全校验 |
| sg1c-2 量化与体积工具 | `quantize-png.py`、`check-size-budget.cjs` | 本机无 pngquant/libimagequant，采用 Pillow 八叉树并保留方法探测；预算常量出处写入脚本；报告含 1:1 局部对照 |
| sg1c-3 领域会话 | `doc/contracts/sgcity-session.md`、`standalone/domain/**`、`sg-domain-session.test.ts` | 命令原子、资源不负、结算幂等、种子化随机、时间回拨不产出、离线上限、存档 v1 与 migrate 表；12 项确定性测试 |
| sg1c-4 技能与 Boss 表 | `shared-config/sgcity/skill.json`、校验扩展、`sg-data-skill.test.ts`、契约 v1.1 | 44 技能（12 普攻 + 12 手动 + 20 敌人技）；3 个 Boss 蓄力/点名/阶段机制；10 项技能专项测试 |
| sg1c-5 资产 | `tools/asset-pipeline/sgcity/**`、`app/assets/bundles/**`、`doc/assets/sgcity-audio-ledger.md` | 12 怪物/Boss 的本地模型整图 + 四层 Spine + 3 图标 + 11 段原创音频；状态见下 |
| sg1c-6 报告 | 本文件 | 五项齐全 |

**关键决策**

- 第三张图定为「赤壁水寨」，解锁条件「通关虎牢古道 + 工坊 2 级」；第三 Boss 为「周瑜」，与 12 名可招募英雄不重名。理由：历史叙事上赤壁位于江东战线之后，工坊等级保证玩家已有锻造能力再进入高难图。
- 第一批 30 卡阵容沿用已定稿的 12 人名单，无 3★ 卡；英雄沿用旧 `artId`，怪物使用 `sgcNNNN` 新键。
- 技能表严格跟随战斗线 `sg1a-1` 定稿契约（14 种效果、10 种目标规则、蓄力与阶段）。本线未修改冻结的 `standalone/contract/**`。

**sg1c-5 实测**

| 项 | 实测 | 判据 |
|---|---|---|
| 本地出图 | 15/15 成功（12 怪物整图 + 3 图标），本地 H3-Image，`steps=3`，seed 由文件名推导，无付费通道 | 全部生成，0 失败 |
| 整图切件 | 12 单位 × 4 件 = 48 件 | 每单位 head/torso/lower/weapon 齐全 |
| 量化 | 48 件 13,747,795 → 2,009,634 字节（剩余 **14.6%**）；图标剩余 16.3% | Pillow 256 色 PNG-8，未覆盖仓库原件 |
| Spine 单单位 | 4 件合计 125～204 KB；含骨架/atlas 后最大 **213,729 字节** | ≤ 400 KB |
| Spine 校验 | 12/12 通过官方 3.8 解析器实测（4 page/region 全命中，4 动作齐全）+ atlas 位置式格式校验 | 通过；解析器提示 3.8.75 deprecated，Creator 3.8 运行时仍要求 3.8.x |
| 图标 | 3 张原创城池图标草案，无文字/第三方标识 | 已目视抽查 |
| 音频 | 3 BGM + 8 音效，MP3 22.05kHz/64kbps，合计 **769,456 字节** | ≤ 3 MB |
| 新增资产体积预算 | `ok=true`，主包 159,986 / 分包 2,905,588 / 音频 769,456 字节 | 0 违规 |
| `validate-assets.cjs` | 修改前 64 项失败，修改后仍 **64 项失败**，无新增项 | 满足「不得新增失败项」；64 项均为旧联网资产 sha256 失配，见 §3 |
| 视觉抽查 | 黄巾义军、张角、周瑜整图与黄巾义军 torso 量化 1:1 对照：白底、全身完整、无明显色带与轮廓破损 | 通过；全量逐张目视仍待完成 |

原始整图、对照图与量化报告留在仓库外：`E:/youxiworkspace/.workbuddy/art-review/sg1c-5/`。`generation-log.json` 逐文件记录了模型、seed、提示词与 sha256；`registry.json` 记录了装包后 75 项文件的 sha256 与来源。

## 2. `npm run check` 输出原文

在 `E:/youxiworkspace/game-sg-1c/app` 执行，退出码 0：

```text
> check
> npm run check:parse && npm run check:deps && npm run check:types && npm run test

> check:parse
> node tools/check-ts-parse.cjs

[check-ts-parse] 35 个文件，0 条解析诊断

> check:deps
> node tools/check-standalone-deps.cjs

依赖方向门禁通过：35 个文件，0 违规

> check:types
> node tools/check-standalone-types.cjs

类型门禁通过（standalone/contract|domain|save|data：tsc --noEmit 0 错）

> test
> vitest run

(!) Your Vite config uses features that are unsupported by `configLoader: 'native'`, which is planned to become the default in a future major version of Vite:
  - ESM syntax in a file loaded as CommonJS (vitest.config.ts:1:1). Use a `.mjs` extension or set `"type": "module"` in the closest package.json
Set VITE_CONFIG_NATIVE_IGNORE_WARNING=true to suppress this warning.

 RUN  v5.1.2 E:/youxiworkspace/game-sg-1c/app

 ✓ tests/event-bus.test.ts (5 tests) 8ms
 ✓ tests/reddot-tree.test.ts (10 tests) 10ms
 ✓ tests/sg-contract-storage.test.ts (4 tests) 6ms
 ✓ tests/sg-data-config.test.ts (8 tests) 22ms
 ✓ tests/sg-data-skill.test.ts (10 tests) 25ms
 ✓ tests/asset-paths.test.ts (5 tests) 5ms
 ✓ tests/perf-sampler.test.ts (1 test) 4ms
 ✓ tests/sg-domain-session.test.ts (12 tests) 153ms

 Test Files  8 passed (8)
      Tests  55 passed (55)
```

## 3. 未决项（每条标 owner）

| # | 未决项 | 现状 | Owner |
|---|---|---|---|
| U1 | `validate-assets.cjs` 64 项失败 | 全部是旧联网美术 `art-registry.json` 中 10001～10040 的 `skeleton.json/atlas` sha256 与文件不符；内容线无权修改该清单。本线接入前后失败数均为 64，新增 sgc* 资产 0 新增失败 | 资产线 / 集成方 |
| U2 | 全量逐张目视验收 | 已抽查 4 张关键图与 1 张量化对照；其余 11 张整图、48 件切件与 3 张图标未逐张目视 | WorkBuddy（美术） |
| U3 | 正式配乐 | 3 段 BGM 为可循环的程序化占位，风格可用但不是正式音乐；已登记在 `sgcity-audio-ledger.md` | 用户 / WorkBuddy |
| U4 | 武器件双重显示 | 本地模型整图里角色已手持兵器，Spine 又叠了程序化武器件；首版可玩，但正式美术需统一 | WorkBuddy（美术） |
| U5 | 新增音频/manifest 的 `.meta` | 11 个 MP3 与 `sgcity-assets.json` 未手写 `.meta`；按任务书「不要手写 .meta」，需 Creator 打开工程后生成并提交 | 集成方（sg1b-6） |
| U6 | 技能编译接线 | 本线只交 `skill.json`、类型与校验；领域层的 `nodeBattle()` 目前在 sg1a-1 之前用 v0 占位形状，正式接入需战斗线实现完整效果编译 | 战斗线 / 集成方 |
| U7 | Spine 3.8.75 弃用提示 | 官方 3.8 解析器实测通过但输出 deprecated 警告；Creator 3.8 运行时兼容性已按结构 + 官方解析双层验证，真机播放仍待客户端线确认 | 集成方 |
| U8 | 仓库外原件归档 | 本地 H3 原始整图、对照图在 `.workbuddy/art-review/sg1c-5/`，未提交；如需长期留存请另行归档 | WorkBuddy |
| U9 | 外部工具依赖 | 出图依赖本机 `127.0.0.1:8633` 的 H3-Image；音频依赖 `numpy 2.5.1` + `lameenc 1.9.0`；官方 Spine 解析依赖装在仓库外临时目录。均未写入仓库依赖清单 | 集成方（复现环境） |

## 4. 给其他线的须知

### 4.1 战斗线（sg1a）

`skill.json` 一行对应一个 `BattleSkillSpec`：`id/name/manual/energyCost/cooldownTicks/effects` 为 v0 既有字段；新增 `auto/target/intervalTicks/autoEnergyThreshold/priority/phase/phaseTable/charge` 按 sg1a-1 契约 §3 填写。英雄通过 `hero.basicSkillId/manualSkillId` 引用，敌人通过 `enemy.basicSkillId/skillIds` 引用。校验器已强制：每单位恰好一条 `auto=basicAttack`；手动技 `manual=true`；Boss 恰好一条技能声明 `phaseTable` 且 `phase` 不越界；存在 Boss 蓄力时英雄必须有 `interruptCharge`。注意 `power` 是攻击倍率千分比，**允许大于 1000**（如 1450 = 1.45 倍），不要按百分比上限夹紧。

三个 Boss 的机制键：`skill-e0190-charge`（45 tick 可打断蓄力 + 群体）、`skill-e0290-mark`（60 tick 延迟点名）与 `skill-e0290-execute`（阶段 2、目标血量 <400 处刑）、`skill-e0390-phase`（阶段 2 范围蓄力）与 `skill-e0390-fire`（阶段 3 强化范围蓄力）。

### 4.2 客户端线（sg1b）

命令语义以 `doc/contracts/sgcity-session.md` §4 为准，摘要：

- 城池/酒馆：`upgradeBuilding`、`collectProduction`、`recruitHero`；
- 编队/装备：`setFormation`、`autoFormation`、`equipItem`、`unequipItem`；
- 探索：`startExpedition` → `advanceNode` → `chooseEventOption` / `retreat`；战斗节点用 `nodeBattle()` 取 `BattleInit`，`settleBattle(key, summary, timeline)` 幂等结算；
- 工坊/进阶：`forge`、`enhanceEquipment`、`decomposeEquipment`、`promoteHero`；设置：`setSetting('bgm'|'sfx', boolean)`。

资源键统一从 `app/assets/bundles/config/sgcity-assets.json` 读，不自行拼路径：

- `units[artId].spine` / `.atlas` / `.pieces[]`：12 怪物与 Boss；`spineBytes` 是四件合计；
- `icons[]`：`spine-demo/sgcity-icons/icon-city-01~03.png`；
- `audio[]`：`audio/sgcity/bgm-city.mp3`、`bgm-explore.mp3`、`bgm-boss.mp3`、`sfx-click/hit/skill/heal/shield/victory/defeat/material.mp3`；
- 缺图回退：Spine 缺失时退回该怪物静态图，音频缺失时静音，不得阻塞启动或存档。

`spine-demo/<artId>/skeleton.json` 与 `.atlas` 同名导入会产生两个 uuid，加载方式沿用 `SpineDemo.ts` 的**无 type uuid** 路径，不要用带类型的加载否则会静默挂死。音频与 `sgcity-assets.json` 的 `.meta` 见 U5。

## 5. 提交记录

`git log --oneline standalone-wechat-sgcity..sg-1c-content`：

```text
58dbbd9 feat(sg1c-5): 本地出图怪物 Spine、原创音频与城池图标
76ad129 feat(sg1c-4): 技能表、Boss 机制与技能校验
eb9d8c3 feat(sg1c-3): 本地领域会话与确定性经济探索
8ddb7a1 feat(sg1c-2): PNG 量化与微信包体预算工具
d96557f feat(sg1c-1): 单机内容数据契约与首发真表
```
