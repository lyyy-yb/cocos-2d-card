# 《三国模拟城池》发布构建与包体门禁

> 单机线（分支 `standalone-wechat-sgcity`）。产品口径见《三国模拟城池-微信单机版改造计划》§5.5/§5.6/§9.3。  
> 2026-12-01 建立文档；同日随第一批集成更新：分包已用命令行解决，新增产物完整性检查，补微信包实测。

## 1. 构建命令

```bash
cd app
npm run build:web       # Web 包：预览、自检用
npm run build:wechat    # 微信小游戏包：提审、体积实测、开发者工具用
```

- 两个命令都会自动做两件事：构建前同步配置表；构建后跑产物完整性检查（§2 的第一道），不通过就按失败退出。
- AppID 的默认值写在 `app/tools/creator-build.cjs` 里，换号用环境变量 `SG_WX_APPID` 覆盖。
- Creator 退出码 36 = 成功，32 = 参数不合法，34 = 构建出错。增量构建约 30 秒，新工作树首次约 100 秒。
- 构建会改写 `app/settings/v2/packages/engine.json` 的行尾，提交前 `git checkout -- app/settings/v2/packages/engine.json` 还原。
- Android 包仍走 `node tools/build-android.cjs`（需要 SDK/NDK 环境变量），单机线暂不用。

## 2. 提审前的三道产物检查

```bash
cd app
npm run build:wechat
node ../tools/asset-pipeline/check-sgcity-build.cjs build/wechatgame     # 产物完整性（build 命令已自动跑）
npm run check:release                                                      # 首发禁止项扫描（计划 §9.3）
npm run check:size                                                         # 体积预算（计划 §5.6）
node ../tools/asset-pipeline/check-sgcity-size.cjs                         # 体积预算，源 bundle 口径（开发期日常）
```

| 检查 | 管什么 | 现状 |
|---|---|---|
| 产物完整性 | 配置表齐全且导入文件在、启动场景在 main、分包登记一致、AppID 合法 | 通过 |
| 禁止项扫描 | 构建产物里逐条检索联网线特征 | 通过，零命中 |
| 体积预算 | 主包、启动包、整包 | 启动包达标；**整包未达标**，见 §4 |

为什么单独有一道“产物完整性”：Creator 退出码 36 只说明构建流程走完，不说明包能启动。2026-12-01 实测，构建参数里带了 `bundleConfigs` 之后，没列出的 Bundle（resources 里的 11 张配置表）被整包丢掉，构建照样成功。

## 3. 主包与分包的划分

### 3.1 配置在哪里

从 Cocos Creator 3.8 起，Bundle 的压缩类型配置在**项目设置**里，不在文件夹的 meta 里。本项目写在 `app/settings/v2/packages/builder.json` 的 `bundleConfig.custom` 下（等同 Creator 界面的“项目设置 → Bundle 配置”），已入库：

| 方案 | 小游戏平台的压缩类型 | 谁在用 |
|---|---|---|
| `default` | 小游戏分包 | 所有自定义 Bundle：ui、role、skill、spine-demo、audio，以及 common、preload、stage |
| `in-main` | 合并依赖（留在主包） | `assets/resources`。它的 meta 里用 `bundleConfigID` 指向这个方案。配置表启动就要读，不值得为它多加载一个分包 |

内置的 `main`、`internal` 两个 Bundle 由构建脚本里的 `mainBundleCompressionType: 'subpackage'` 指定为分包。

### 3.2 结果

微信包的目录布局：

```text
wechatgame/
  game.js  game.json  project.config.json  application.js  …   ← 微信口径的“主包”
  cocos-js/  src/                                              ← 引擎与脚本 chunks，也属于主包
  assets/resources/                                            ← 配置表，留在主包
  subpackages/
    main/  internal/        ← 启动必需
    ui/  role/  skill/  spine-demo/  audio/  common/  preload/  stage/
```

`game.json` 里自动生成 10 个分包的登记，体积门禁的产物口径按这个布局计算。

### 3.3 三个数各有各的约束

| 数 | 含义 | 约束 |
|---|---|---|
| 主包 | `subpackages/` 之外的一切 | 微信硬上限 4MB |
| 启动包 | 主包 + 启动必需的分包（main、internal、resources、start-scene） | 计划 §5.6 的“主包不超过 3MB”说的是它 |
| 整包 | 主包 + 全部分包 | 计划预算 20MB，微信硬上限 30MB |

### 3.4 一个会静默出坏包的坑

不要在构建参数里带 `bundleConfigs`。它不是“覆盖 Bundle 配置”，而是“只构建列出的这些 Bundle”：没列的会被整包丢掉，构建照样成功。另外命令行 `--build` 串里的每一段都是文本，数组型参数传进去会变成字符串；完整参数要写成 JSON 文件，用 `configPath` 指过去（手册《命令行发布项目》）。微信包的构建脚本就是这么做的。

## 4. 实测现状（2026-12-01，Creator 3.8.8，第一批集成后）

### 微信包（分包布局）

| 项 | 实测 | 预算 | 结论 |
|---|---|---|---|
| 主包 | 2.32MB | 平台 4MB | ✅（引擎 2.2MB 是大头） |
| 启动包 | 2.59MB | 3MB | ✅ |
| 整包 | 70.31MB | 20MB | ❌ 待量化与裁剪 |
| 其中 spine-demo | 55.46MB | — | 34 个英雄的 Spine 占 53MB，切片只用得到 9 个（13MB）；新增的 12 个怪物与 Boss 已量化，3.2MB |
| 其中 ui | 6.51MB | — | 未量化 |
| 其中 role | 2.87MB | — | 62 个目录，切片只用 12 个（0.55MB） |
| 其中 skill | 2.14MB | — | 旧技能图标，切片的新技能用不到 |
| 其中 audio | 0.75MB | 3MB | ✅ |
| 产物完整性 | 11 张配置表齐全、启动场景在 main、10 个分包登记一致 | — | ✅ |
| 禁止项扫描 | 1593 个文件零命中 | — | ✅ |

### Web 包（平铺布局）

启动包 3.04MB，整包 70.77MB。Web 包不是发布目标，仅作自检。

### 转绿路径

集成方在内存里试算过（没有改任何文件）：只留 9 个英雄与 12 个怪物的 Spine 并量化，15.6MB 降到 4.5MB；界面图集量化后 6.5MB 降到 0.9MB；头像卡面只留 12 人 0.55MB；旧技能图标不用带。**整包可以到 10MB 左右。**

归属：WorkBuddy 的第二批任务 sg2c-3（量化、裁剪、刷新登记、合并两个体积工具）。
## 5. 微信开发者工具（2026-12-01 已打通）

- 服务端口已开（安全设置 → 服务端口），端口写在 `User Data/<hash>/Default/.cli`（当前 41070）；HTTP 调用无需令牌（CLI 访问令牌留空）
- 已验证的接口（端口以 .cli 为准）：
  - `GET /v2/open?project=<url编码的项目路径>` —— 打开/聚焦项目，返回 {}
  - `GET /v2/autopreview?project=<…>` —— 自动预览。**体积达标前必然失败**：预览要把整包上传到微信服务器，平台按 30MB 硬上限拒收（实测 71954KB 拒绝）。这就是 sg2c-3 的硬理由
- 已知怪癖：CLI（cli.bat）找用户目录用的哈希与 IDE 实际写入的不一致，cli.bat 会一直报「服务端口已关闭」——不用它，直接调 HTTP
- 模拟器首跑结论：标题页整链路渲染正常，并暴露两个真环境 bug（存储读空返回空串、无 performance 全局），均已修（fd548ae）

## 6. 真机预览（等 sg2c-3 体积达标后才能用）

预览二维码走的是云上传，30MB 上限同样生效。先量化裁剪，再谈真机。

## 7. 远程资源（2026-12-01 方向确认，sg2b-6 落地）

**落地节奏（2026-12-01 用户拍板）：后续再说。第二批按代码包内方案（量化 + 裁剪进 30MB）执行；本节保留作方向记录。**

单机不等于不能联网：Spine、图集、音频等大资源构建为远程 Bundle 放 CDN/OSS，首次进入与按需下载并缓存在本地；代码包（主包 + 分包）尽量小。机制与平台前提见计划 §5.7。

- 构建：Bundle 在项目设置里标「配置为远程包」，构建参数带资源服务器地址（remoteBase），产物多出一个 `remote/` 目录，整个上传 CDN；
- 运行：`assetManager.loadBundle(name)` 自动从 remoteBase 拉取并缓存；未缓存且断网时走缺图回退，不卡启动；
- 前提：生产域名 HTTPS + 已备案 + 加进小游戏后台 downloadFile 合法域名（用户提供）；开发期在开发者工具勾选「不校验合法域名」，任意地址可联调；
- 体积门禁随之调整：代码包口径不变；远程部分另报「首载量 / 总下载量」两个数（sg2b-6 落地时加）。
