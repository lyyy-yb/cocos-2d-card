# AGENTS.md

《三国模拟城池》微信单机版 —— Cocos Creator 3.8 + TypeScript 的本地单机放置卡牌：确定性战斗、无内购、无付费抽卡。

## Setup commands

工程在 `app/`，仓库根只有配置与工具。

- Install deps: `cd app && npm ci`
- Test: `cd app && npm run test`（Vitest，56 个 `*.test.ts` / 391 用例）
- Gate: `cd app && npm run check`（提交前必跑，全绿才算完成）
- Build: `cd app && npm run build:wechat` / `build:web` / `build:android`
- 包体与发布门禁: `cd app && npm run check:size` / `check:release`（需先出包）
- 配置同步: `cd app && npm run sync-config`（源 `shared-config/sgcity/` → `app/assets/resources/config/sgcity/`；`towerFloor.json` 体积大，单独进 `app/assets/bundles/config/sgcity/`。客户端这份是构建产物、不进 git，每次构建前同步，手改会被覆盖）

`npm run check` 依次跑：语法 → 依赖方向 → 类型 → UI 类型 → 文案 → 布局 → 单测。前六项是脚本门禁，最后一项是 Vitest；2026-12-04 实测六门禁全绿，单测 56 文件 / 391 用例通过（11.9 秒）。

## Project layout

- `app/assets/scripts/standalone/contract/` — 接缝类型与极小纯工具，**由集成方维护，其他线只读**
- `app/assets/scripts/standalone/domain/battle/` — 战斗核心，纯 TypeScript
- `app/assets/scripts/standalone/domain/`（其余）、`data/` — 经济、探索、养成、配置加载，纯 TypeScript
- `app/assets/scripts/standalone/save/` — 存档引擎，纯 TypeScript
- `app/assets/scripts/standalone/platform/` — 平台适配（存储、前后台、音频），可 import `cc`
- `app/assets/scripts/standalone/ui/` — 页面层
- `app/assets/scripts/standalone/app/`、`Boot.ts` — 编排器与启动组件（`Boot.ts` 不改类名、不删 `.meta`）
- `app/assets/scripts/core/`、`reddot/`、`ui/framework/`、`ui/widgets/` — 通用底层，**不得依赖 `standalone/`**
- `shared-config/sgcity/` — 配置唯一真相（hero/equipment/skill/map/towerFloor…）
- `app/assets/bundles/` — 美术与音频产物（ui/role/skill/stage/audio），业务表只存相对资源键
- `app/tests/` — `sg-<线>-*.test.ts`，在 Node 下跑，被测模块不得 import `cc`
- `app/tools/` — 六道门禁脚本；`tools/asset-pipeline/sgcity/` — 美术与音效生成管线
- `lab/fixtures/` — 对拍与验收基线
- `doc/contracts/sgcity-seams.md` — **接缝契约，唯一真相**：模块归属、允许依赖、分支表、提交前门禁
- `docs/` — 计划、任务书与验收证据（`docs/evidence/<日期>-<主题>/` 存前后截图与 README）；`doc/` — 契约、资产台账、历史报告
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
- 触控目标 ≥ 88×44、字号 ≥ 17、坐标不越出 750×1334，由 `check:ui-layout` 卡死；豁免必须写 `layout-exempt` 注释并进真机回归
- 截图证据：headless Chrome 直接 `--screenshot` 对 Cocos 全黑，要用真实浏览器设 viewport `390 844`、reload、等 4 秒再截，存 `docs/evidence/<日期>-<主题>/`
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