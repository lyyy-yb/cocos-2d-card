# AGENTS.md

《三国模拟城池》微信单机版 —— Cocos Creator 3.8 + TypeScript 的本地单机放置卡牌：确定性战斗、无内购、无付费抽卡。

当前任务、资料分工及证据从[项目入口](README.md)查阅。

## Setup commands

工程在 `app/`，仓库根只有配置与工具。

- Install deps: `cd app && npm ci`
- Test: `cd app && npm run test`（Vitest，71 个 `*.test.ts` / 502 用例，全绿，没有预期失败项）
- 素材清点: `cd app && npm run check:role-assets`（武将素材映射清单，门禁 + 生成 `doc/assets/role-asset-inventory.md`）
- Gate: `cd app && npm run check`（提交前必跑，全绿才算完成）
- Build: `cd app && npm run build:wechat` / `build:web` / `build:android`
- 包体与发布门禁: `cd app && npm run check:size` / `check:release`（需先出包）
- 配置同步: `cd app && npm run sync-config`（源 `shared-config/sgcity/` → `app/assets/resources/config/sgcity/`；`towerFloor.json` 体积大，单独进 `app/assets/bundles/config/sgcity/`。客户端这份是构建产物、不进 git，每次构建前同步，手改会被覆盖）

`npm run check` 依次跑：语法 → 依赖方向 → 类型 → UI 类型 → 文案 → 布局 → 单测。前六项是脚本门禁，最后一项是 Vitest；2026-12-10 实测六门禁全绿，单测 71 文件 / 502 用例全绿（日志见 `docs/evidence/testable-v1/release-gates/2026-12-10_nurture_check.txt`）。

F04 口径（2026-12-07 拍板）= 首关教学战「不打断就过不了」：map-01 的张角在**首通前**一律用教学数值（hp 10000 / atk 64），蓄力技「太平道·呼风」额外加有效 `flat 130`，**且只对队伍里有打断源的队伍生效**——教学压力只加在玩家有对策的地方，没有打断源的队伍不吃这一击（否则会被惩罚成死墙，实测最弱队 Lv1 在 flat 80 以上就 0/20）。实测：首发五人在推荐等级（Lv1–Lv2）不打断 0/20 胜、打断 20/20 胜；没有打断源的队伍与零进度最弱队均 20/20。原先挂着的 `it.fails` 哨兵已转正为普通断言。口径与实测见 `docs/2026-12-07-F04-首关打断口径定案-plan.md` 与 `docs/2026-12-07-首图boss教学范围与死墙修复-plan.md`，测量结果落在 `docs/evidence/testable-v1/first-battle-measurement.json`。

## Project layout

- `app/assets/scripts/standalone/contract/` — 接缝类型与极小纯工具，**由集成方维护，其他线只读**
- `app/assets/scripts/standalone/domain/battle/` — 战斗核心，纯 TypeScript
- `app/assets/scripts/standalone/domain/`（其余）、`data/` — 经济、探索、养成、配置加载，纯 TypeScript
- `app/assets/scripts/standalone/save/` — 存档引擎，纯 TypeScript
- `app/assets/scripts/standalone/platform/` — 平台适配（存储、前后台、音频），可 import `cc`
- `app/assets/scripts/standalone/ui/` — 页面层
- `app/assets/scripts/standalone/app/`、`Boot.ts` — 编排器与启动组件（`Boot.ts` 不改类名、不删 `.meta`）
- `app/assets/scripts/core/`、`reddot/`、`ui/framework/`、`ui/widgets/` — 通用底层，**不得依赖 `standalone/`**；`core/RoleAssetPlan.ts` 是武将素材取材规则（运行时与清点脚本共用，别改出两份）
- `shared-config/sgcity/` — 配置唯一真相（hero/equipment/skill/map/towerFloor…）
- `app/assets/bundles/` — 美术与音频产物（ui/role/skill/stage/audio），业务表只存相对资源键
- `app/tests/` — `sg-<线>-*.test.ts`，在 Node 下跑，被测模块不得 import `cc`
- `app/tools/` — 六道门禁脚本；`tools/asset-pipeline/sgcity/` — 美术与音效生成管线
- `lab/fixtures/` — 对拍与验收基线
- `doc/contracts/sgcity-seams.md` — **接缝契约，唯一真相**：模块归属、允许依赖、分支表、提交前门禁
- `docs/` — 产品基线、当前计划与验收证据（`docs/evidence/<日期>-<主题>/` 存前后截图与 README）；`doc/` — 契约与资产台账
- 联网线资产（本分支不存在，一旦出现也不要读改）：`serve/`、`protocol/`、`lab/runners/` 旧 runner、`shared-config/` 根目录旧表

## Code style

- 纯 TypeScript 层（contract / domain / data / save）：不 `import 'cc'`、不读平台、禁用 `Math.random` / `Date` / `performance`、不出现浮点；数值全整数，比率用千分比（1000 = 100%）
- 依赖方向由 `check-standalone-deps.cjs` 强制；新增目录先在该脚本 `GROUPS` 登记（归集成方）
- TypeScript strict（`app/tsconfig.standalone.json`）；`UIBase` 不是 Component，不能用 `this.schedule`，用 `setInterval` + `onCleanup(clearInterval)`
- 布局与站位数学抽成纯函数放 `standalone/ui/layout.ts`，配 `*.test.ts`
- 动效层与内容层分离：动效不参与战斗结算；`reduceMotion` 时只画静态帧
- 中文注释写"为什么"，不写"做了什么"

## Testing instructions

- 单测 `cd app && npm run test`；门禁 `cd app && npm run check` —— 改完必跑
- 跨线改动先看 `doc/contracts/sgcity-seams.md` 的模块归属与允许依赖表
- 玩家可见文案不得出现内部键（`classId` / `quality` / `slot`…），由 `check:ui-copy` 卡死
- 触控目标、字号和屏幕边界需结合 `check:ui-layout` 与真机截图检查，自动检查覆盖范围以脚本实现为准
- 截图证据：headless Chrome 直接 `--screenshot` 对 Cocos 全黑，要用真实浏览器设 viewport `390 844`、reload、等 4 秒再截，存 `docs/evidence/<日期>-<主题>/`
- 运行时体检：页面重画后自动遍历节点树，结果写进 `globalThis.__sgAudit`（文字被 SHRINK 缩到看不清、文字顶出卡片、可点区重叠、越出安全区）。静态门禁 R-06 只查源码里的声明值，这四类只有体检器查得出
- 门禁全绿 ≠ 可玩：必须过真机回归清单 `docs/sgcity-真机回归清单.md`

## PR & commit conventions

- 集成分支 `standalone-wechat-sgcity`（工作树 `E:\youxiworkspace\game-sg`）只由集成方提交
- 任务分支只提交到本地：不推送、不合并、不改写历史；合入集成分支只由集成方做
- 提交信息：中文 Conventional Commits（`feat:` / `fix:` / `docs:` / `chore:`），一个提交一件事
- 草稿与中间产物放仓库外 `E:\youxiworkspace\_tmp\`，不进 git
- 结论与证据进仓库（`docs/`），不要只留在对话或 memory 里
- **改规则先改文档，评审通过，再改代码**（接缝契约同此原则）

## Security

- 不提交密钥、口令、token
- 客户端不联网取业务数据；资源按相对资源键落在 bundle
