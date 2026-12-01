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

## 5. 微信开发者工具（待 AppID）

1. `SG_WX_APPID=<AppID> node tools/creator-build.cjs wechatgame`
2. 微信开发者工具导入 `app/build/wechatgame`，真机预览。
3. 重跑体积门禁（产物目录换成 `app/build/wechatgame`）；微信的主包口径与 web 略有差异（引擎在主包、无 cocos-js 目录），以工具输出为准。
4. 首包场景、分包预下载在第二批配置。
