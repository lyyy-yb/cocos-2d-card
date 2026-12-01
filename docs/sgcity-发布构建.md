# 《三国模拟城池》发布构建与包体门禁

> 单机线（分支 `standalone-wechat-sgcity`）。产品口径见《三国模拟城池-微信单机版改造计划》§5.5/§5.6/§9.3。  
> 2026-12-01 建立文档；微信构建部分待 AppID 后补实测。

## 1. 构建命令

```bash
cd app
node tools/sync-config.cjs                 # 同步 sgcity 配置进包（当前目录为空时跳过）
node tools/creator-build.cjs web-mobile    # Web 包：预览、自检、产物扫描
node tools/creator-build.cjs wechatgame    # 微信包：需要环境变量 SG_WX_APPID
```

- Creator 退出码 36 = 成功。新工作树首次构建约 100s，增量约 30s。
- 构建会改写 `app/settings/v2/packages/engine.json`（仅行尾），提交前 `git checkout --` 还原。
- Android 包仍走 `node tools/build-android.cjs`（需要 SDK/NDK 环境变量），单机线暂不用。

## 2. 提审前的两道产物门禁

```bash
node tools/asset-pipeline/check-sgcity-size.cjs app/build/web-mobile     # 体积预算（§5.6）
node tools/asset-pipeline/check-sgcity-size.cjs                          # 源 bundle 口径（开发期日常）
node tools/asset-pipeline/check-sgcity-release.cjs app/build/web-mobile  # 首发禁止项扫描（§9.3）
```

两道都过才允许提审。体积门禁当前**预期是红的**（见 §4 现状），量化落地后转绿。

## 3. 主包与分包的划分

微信构建里每个 Cocos bundle = 一个分包；主包 = 引擎 + 全部脚本 + `assets/main` + 内置资源。

| 包 | 内容 | 预算 |
|---|---|---|
| 主包 | 引擎（web 口径含 cocos-js 约 2.7MB）、全部脚本、internal/resources | ≤ 3MB |
| `ui` 分包 | 界面图集（背景、按钮、卡框、页签图标） | 合计 |
| `role` / `skill` 分包 | 头像、卡面、战斗图、技能图标 | 合计 |
| `spine-demo` 分包 | Spine 骨架（量产目录沿用；只保留切片用到的英雄、怪物、Boss） | ≤ 20MB |
| `audio` 分包 | BGM 与音效 | ≤ 3MB |
| `common` / `preload` / `stage` | 空骨架，暂未使用 | — |

量化规则与单体预算（Spine ≤ 400KB、背景 ≤ 300KB、音频合计 ≤ 3MB）由源口径门禁逐文件检查。

## 4. 实测现状（2026-12-01，web-mobile，Creator 3.8.8）

| 项 | 实测 | 预算 | 结论 |
|---|---|---|---|
| 主包 | 2.94MB | 3MB | ✅（引擎 2.7MB 是大头，脚本已降到 51KB） |
| 分包合计 | 64.33MB | 20MB | ❌ 量化前已知超标 |
| 其中 spine-demo | 52.79MB（34 将） | — | 切片只需 12 英雄 + 怪物 + Boss，多余目录在资产任务里清 |
| 禁止项扫描 | 1405 文件零命中 | — | ✅ |

转绿路径（归属见任务书）：WorkBuddy sg1c-2 量化工具落地 → 全量量化（预计降到 13%~20%）→ sg1c-5 裁掉切片外的 Spine 目录。

## 5. 微信小游戏（AppID 已接入，2026-12-01 冒烟通过）

- AppID `wxea588bc5fcf49e94` 已写入 `creator-build.cjs`（计划 §7.1 允许入库；换号用 `SG_WX_APPID` 覆盖）；
- 注册名 **模拟城池大冒险**——对外名称，游戏内标题与审核材料一律用它（2026-12-01 用户确认）；
- 冒烟结果：`node tools/creator-build.cjs wechatgame` 出包成功（Creator 退出码 36，约 85s），产物 `app/build/wechatgame`（game.js / game.json / project.config.json 带 AppID / cocos-js 引擎 / assets）；两道门禁跑产物通过（禁止项零命中）。

### 5.1 分包配置（待办，非阻塞）

当前微信包所有 bundle 都在主包（`game.json` 无 `subpackages`）。两个原因先记下：

1. **总量先超上限，分包不是当前瓶颈**：实测产物 67MB，微信硬上限主包 4MB / 全部合计 30MB。在 sg1c-2（量化）与 sg1c-5（裁掉切片外的 Spine）把总量压进 30MB 之前，配分包也过不了审；
2. **CLI 配不了分包**：`--build` 的 `bundleConfigs` 参数会被解析成字符串（`forEach is not a function`，Creator 3.8.8 实测）；meta 里手写 `compressionType`（试过 `miniGame`、`wechatgame` 两个键）都不被构建读取。可靠路径是**在 Creator 界面里配置一次**（官方文档《小游戏分包》流程），之后 CLI 构建复用面板设置。

界面操作（等切片资源集稳定后做一次，约 2 分钟）：

> 用 Creator 打开本项目 → 资源管理器依次选中 `app/assets/bundles/` 下 5 个目录（ui / role / skill / spine-demo / audio）→ 属性检查器勾选「配置为 Bundle」→ 目标平台选「微信小游戏」→ 压缩类型选「小游戏分包」→ 点右上角打勾。5 个都配完后，在构建面板点一次微信小游戏构建，随后命令行构建继承该配置。

验证：构建后 `game.json` 出现 `subpackages` 数组、产物出现 `subpackages/<bundle>/` 目录，体积门禁的产物口径把每个 bundle 按分包计。

### 5.2 开发者工具

1. 微信开发者工具导入 `app/build/wechatgame`；
2. 详情 → 本地设置 → 调试基础库 ≥ 2.1.0（分包要求）；
3. 真机预览与截图留档（第二批任务）。
