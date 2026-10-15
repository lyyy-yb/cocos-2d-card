# app —— Cocos 客户端

Cocos Creator **3.8.8**，TypeScript，竖屏 750×1334。`app/` 本身就是工程根目录，用 Cocos Dashboard「添加 → 选 app 目录」即可打开。

## 当前状态（2026-10-15）

- ✅ 工程可导入、可构建（web-mobile 已实测），`tsc --noEmit` 编译门禁通过
- ✅ 登录 → 首次建君主（选职业 / 阵营）→ 大厅五 Tab → 关卡列表 → 挑战 → 战报播放（1x / 2x / 跳过）→ 结算
- ✅ 战报播完重算 checksum 与服务端比对（浏览器实测「战报校验通过」）
- ✅ 全部界面为代码搭建的占位色块（决策 #9），美术就绪后按同名资源替换
- ✅ Android 构建：调试包 arm64-v8a + x86_64（45 MB；x86_64 给模拟器用，正式包只留 arm64 约 22 MB），minSdk 21 / targetSdk 36
- ✅ Android 14 模拟器实测：登录 → 建君主 → 大厅 → 推关 → 战报播放 → 结算全通，60 FPS、约 150 MB 内存、战报校验通过；真机待补测
- ⬜ 布阵拖拽、背包、商店（M2 / M4）

## 目录

```
app/
├─ assets/
│  ├─ scene/boot.scene        启动场景：只有一个挂 Boot 组件的空节点
│  ├─ scripts/
│  │  ├─ Boot.ts              建相机 / Canvas，启动 App（其 .meta 的 uuid 被场景引用，勿删）
│  │  ├─ ui/                  App（流程）/ LobbyScreen / BattleScreen / Ui（占位控件）
│  │  ├─ net/                 HttpClient（REST + rid 幂等重试）/ GameApi（全部接口）/ ApiEnvelope（错误码）
│  │  ├─ config/              ConfigService：读 shared-config 的唯一入口
│  │  ├─ battle/              BattleChecksum（与 Java 逐字节一致）/ BattleReport（播放器）
│  │  └─ core/EventBus.ts
│  └─ resources/config/       ← 由 tools/sync-config.cjs 从 shared-config 同步，不进 git
├─ tools/
│  ├─ sync-config.cjs         同步配置表
│  └─ check-ts.cjs            TypeScript 编译门禁（用编辑器自带 tsc）
├─ native/engine/            原生工程模板（AndroidManifest、Activity、图标；改应用名/权限在这里，进 git）
└─ settings/                  工程设置（进 git）；profiles/ 是个人偏好（不进 git）
```

## 常用命令

```bash
# 1. 同步配置（每次 shared-config 改动后、构建前都要跑；版本不一致客户端会拒绝进游戏）
node app/tools/sync-config.cjs

# 2. 编译门禁（需先用编辑器打开过一次工程，生成 temp/）
node app/tools/check-ts.cjs

# 3. 命令行构建 web-mobile（退出码 36 表示构建成功）
"C:/ProgramData/cocos/editors/Creator/3.8.8/CocosCreator.exe" --project E:/youxi/sanguo/app --build "platform=web-mobile;debug=true;orientation=portrait"
```

## Android 出包

环境（2026-10-15 已装在本机 `C:\Android\sdk`）：platform-tools、platforms;android-36、build-tools;36.0.0、
cmake;3.22.1、ndk;23.2.8568313（r23c）；JDK 17。版本取自 Cocos 3.8.8 自带 Android 模板（compile/target SDK 36、AGP 8.10.1、Gradle 8.11.1）。

```bash
# 1. 同步配置，并把服务端地址写进包里（真机不能用 127.0.0.1——那是手机自己；填电脑的局域网 IP）
SG_SERVER_URL=http://192.168.1.47:8080 node app/tools/sync-config.cjs

# 2. 生成原生工程（stage=build）后编译 APK（stage=make）；参数在 tools/android-build.json（含本机 SDK/NDK 路径）
"C:/ProgramData/cocos/editors/Creator/3.8.8/CocosCreator.exe" --project E:/youxi/sanguo/app --build "configPath=E:/youxi/sanguo/app/tools/android-build.json;stage=build"
"C:/ProgramData/cocos/editors/Creator/3.8.8/CocosCreator.exe" --project E:/youxi/sanguo/app --build "configPath=E:/youxi/sanguo/app/tools/android-build.json;stage=make"
```

产物：`app/build/android/publish/debug/sanguo-debug.apk`。

模拟器（已装：emulator 37.3 + `system-images;android-34;google_apis;x86_64`，AVD 名 `sg_test`；需开启 Windows「虚拟机监控程序平台」）：

```bash
C:/Android/sdk/emulator/emulator.exe -avd sg_test -no-snapshot-save
C:/Android/sdk/platform-tools/adb.exe install -r app/build/android/publish/debug/sanguo-debug.apk
C:/Android/sdk/platform-tools/adb.exe shell am start -n com.sg.sanguo/com.cocos.game.AppActivity
```

模拟器访问电脑上的服务端：用电脑的局域网地址即可（也可用模拟器专用的 `10.0.2.2`）。
注意 MySQL 服务是「手动」启动类型，电脑重启后要先 `Start-Service MySQL` 再起服务端。真机联调还需要：手机与电脑在同一局域网；
服务端以 `db` profile 启动；Windows 防火墙放行 8080 入站（首次启动 java 时系统会弹窗询问）。

> 坑：若环境变量里有 `NoDefaultCurrentDirectoryInExePath=1`（某些自动化终端会设），
> Cocos 的 make 阶段会报「'gradlew.bat' 不是内部或外部命令」——cmd 不再搜当前目录。
> 去掉该变量再执行，或进 `build/android/proj` 用 `.\gradlew.bat sanguo:assembleDebug` 手动编译。

本地联调：服务端用 `db` profile 启动（它允许 `localhost` / `127.0.0.1` 任意端口跨域），
再用任意静态服务器托管 `app/build/web-mobile`，或直接用编辑器的「预览」。服务端地址在 `net/HttpClient.ts` 的 `NetworkConfig.baseUrl`。

开发期账号：首次进入随机生成一个手机号存在 localStorage，之后一直用它登录（游客登录每次新建账号，不适合开发）。

## 客户端的铁律（写代码前先读）

1. **不做任何战斗数值计算。** 血条跳到事件的 `hpAfter`，飘字用 `value`，掉落看结算结果。
2. **配置只有一个入口。** 业务代码只通过 `configService` 读表，表数据只来自 `shared-config` 的同步。
3. **战报必须校验 checksum。** 不一致时照常播完（服务端已结算），但必须上报并在结算面板显示。
4. **开打请求必须带 `configVersion`。** 服务端不一致直接拒绝（50010），不静默降级。

## 踩过的坑

1. **事件里的 `t` 不是毫秒**：它是模拟器的 CTB 逻辑时间（速度 100 的单位每 10 个单位出手一次）。
   早先按毫秒播，一整场战斗不到半秒放完；现在按"每次出手一拍"推进。
2. **不能用 BigInt**：Cocos 编译目标低于 ES2020，BigInt 字面量直接编译失败；部分移动端 JS 引擎也不支持。
   FNV-1a 64 改用两个 32 位半字实现，跨语言对拍 9 场一致。
3. **类型重导出必须写 `export type`**：Cocos 按单文件编译，混在值导出里会在构建期报"not exported"。
4. **代码 new 的节点默认在 DEFAULT 层**，UI 相机看不见，表现为一片空白但不报错——一律经 `Ui.make` 创建。
5. 旧版网络层按 `POST /api {cmd, rid, body}` 写，而服务端是 REST 路径——客户端与服务端此前从未接通过。
