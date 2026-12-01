# sg-2c 第二批交付报告：数值重做、领域修复、资源达标

> 分支 `sg-2c-balance-fix`，工作树 `E:/youxiworkspace/game-sg-2c`。只本地提交，未推送、未合并。
> 本次交付的权威提示词是 `docs/三国模拟城池-任务书.md` 第二批；产品基线是 `docs/三国模拟城池-微信单机版改造计划.md`。

## 1. 做了什么

| 项 | 结论 | 提交 |
|---|---|---|
| sg2c-1 领域与数据修复 | B1~B12 落地：经验表封级修复、生产零头与 v2 迁移、读档内容对账、锻造三把锁、酒馆招募位、摘要自洽、settlements 裁剪；新增 13 项专项回归 | `2250b34`、`e95b66e` |
| sg2c-2 数值重做 | 真表 + 真引擎 + 真存档测量；三条哨兵转正；手动通关 22 步/12 战/0 败，通关 Lv13；全自动 40 步/24 战/6 败 | `8be8ff6` |
| sg2c-2 Boss 机制核对 | 测量表 3 改成按事件类型计数，断言张角蓄力被打断、华雄点名、周瑜切阶段并释放范围蓄力技 | `ab76535` |
| sg2c-3 资源达标 | 9 英雄 Spine 13.67MB→2.02MB；UI 图集 6.82MB→0.90MB；裁剪 25+50+137 个目录；12 怪物去武器件；第二图标改方形；registry 全量刷新 | `3c7a8d2` |

### 资源结果

- 源 bundle：67.74MB → **6.72MB**（预算 20MB）。
- 微信整包：70.31MB → **9.27MB**（预算 20MB，平台上限 30MB）。
- 微信启动包：**2.59MB**（预算 3MB）；微信口径主包 **2.32MB**（平台上限 4MB）。
- 原件归档与目视验收见 `doc/assets/sg2c-3-quantize.md`，逐文件数据见同目录两份 `*-quantize.json`。
- 体积工具合并：`check-sgcity-size.cjs` 是唯一实现；`check-size-budget.cjs` 保留为参数翻译入口。前者已接入 `npm run check:size`，且源/产物双口径都认微信 `subpackages/` 布局。
- `validate-assets.cjs` 从 4 项历史失败降到 **0 失败**；顺带修复 fallback 语义键与槽位名不映射、怪物 Spine 未被扫描两个旧问题。

### 构建环境注意

本机环境注入了 `ELECTRON_RUN_AS_NODE=1`，会让 `CocosCreator.exe` 被当成 Node 解析 `--project`，首次构建报 `bad option: --project`。本次用
`env -u ELECTRON_RUN_AS_NODE -u NODE_OPTIONS -u NODE_EXTRA_CA_CERTS npm run build:wechat`
绕过；构建成功后已 `git checkout -- app/settings/v2/packages/engine.json` 还原行尾。

## 2. 命令输出原文

### npm run check


``````text

> check
> npm run check:parse && npm run check:deps && npm run check:types && npm run test


> check:parse
> node tools/check-ts-parse.cjs

[check-ts-parse] 48 个文件，0 条解析诊断

> check:deps
> node tools/check-standalone-deps.cjs

依赖方向门禁通过：48 个文件，0 违规

> check:types
> node tools/check-standalone-types.cjs

类型门禁通过（standalone/contract|domain|save|data：tsc --noEmit 0 错）

> test
> vitest run

(!) Your Vite config uses features that are unsupported by `configLoader: 'native'`, which is planned to become the default in a future major version of Vite:
  - ESM syntax in a file loaded as CommonJS (vitest.config.ts:1:1). Use a `.mjs` extension or set `"type": "module"` in the closest package.json
Set `VITE_CONFIG_NATIVE_IGNORE_WARNING=true` to suppress this warning.

 RUN  v5.1.2 E:/youxiworkspace/game-sg-2c/app

 ✓ tests/sg-save-store.test.ts (9 tests) 12ms
 ✓ tests/sg-battle-baseline.test.ts (1 test) 18ms
 ✓ tests/sg-data-config.test.ts (8 tests) 29ms
 ✓ tests/sg-battle-manual.test.ts (4 tests) 46ms
 ✓ tests/reddot-tree.test.ts (10 tests) 15ms
 ✓ tests/sg-data-skill.test.ts (10 tests) 32ms
 ✓ tests/sg-battle-perf.test.ts (1 test) 121ms
 ✓ tests/event-bus.test.ts (5 tests) 10ms
 ✓ tests/sg-integration-save.test.ts (6 tests) 16ms
 ✓ tests/sg-contract-storage.test.ts (4 tests) 9ms
 ✓ tests/asset-paths.test.ts (5 tests) 7ms
 ✓ tests/sg-domain-repair.test.ts (13 tests) 252ms
 ✓ tests/sg-integration-adapter.test.ts (7 tests) 161ms
 ✓ tests/sg-domain-session.test.ts (12 tests) 315ms
stdout | tests/sg-integration-headless.test.ts > 集成 · 无头机器人从新档玩通切片全程 > 真实表 + 真实引擎 + 真实存档：三张图全部首通，全程不违反不变量
[无头机器人] {"steps":22,"battles":12,"losses":0,"waits":0,"waitedHours":0,"restarts":2,"eventStuck":0,"forged":6,"promoted":2,"recruited":2,"finalLevels":["Lv13+1","Lv13+1","Lv13+0","Lv13+0"]} 资源 {"silver":20,"food":102,"wood":389,"iron":234,"blueprint":6}

 ✓ tests/sg-battle-engine.test.ts (10 tests) 437ms
   ✓ sgcity 战斗核心 (10)
     ✓ 校验和：删、改、加任意一条事件都会让 checksum 变化 337ms
 ✓ tests/perf-sampler.test.ts (1 test) 5ms
stdout | tests/sg-data-balance.test.ts > sg2c-2 · 数值测量表 > 推荐等级下每个战斗节点的时长与操作次数
[测量表 1 · 节点时长] [{"map":"map-01","level":2,"nodes":[{"node":"n01","kind":"battle","seconds":15.9,"outcome":"win","manuals":6},{"node":"n03","kind":"battle","seconds":21.7,"outcome":"win","manuals":8},{"node":"n05","kind":"elite","seconds":25,"outcome":"win","manuals":8},{"node":"n07","kind":"boss","seconds":41.7,"outcome":"win","manuals":15}]},{"map":"map-02","level":8,"nodes":[{"node":"n01","kind":"battle","seconds":30.7,"outcome":"win","manuals":10},{"node":"n03","kind":"battle","seconds":23.8,"outcome":"win","manuals":8},{"node":"n05","kind":"elite","seconds":32.4,"outcome":"win","manuals":12},{"node":"n07","kind":"boss","seconds":52.9,"outcome":"win","manuals":15}]},{"map":"map-03","level":13,"nodes":[{"node":"n01","kind":"battle","seconds":22.8,"outcome":"win","manuals":8},{"node":"n03","kind":"battle","seconds":29.4,"outcome":"win","manuals":10},{"node":"n05","kind":"elite","seconds":26.7,"outcome":"win","manuals":10},{"node":"n07","kind":"boss","seconds":91.7,"outcome":"win","manuals":22}]}]

stdout | tests/sg-integration-headless.test.ts > 集成 · 无头机器人从新档玩通切片全程 > 全自动也能玩通：说明进程本身不依赖任何手动操作
[无头机器人·全自动] {"steps":40,"battles":24,"losses":6,"waits":2,"waitedHours":2,"restarts":4,"eventStuck":0,"forged":6,"promoted":4,"recruited":2,"finalLevels":["Lv14+1","Lv14+1","Lv14+1","Lv14+1"]}

 ✓ tests/sg-integration-headless.test.ts (5 tests) 444ms
stdout | tests/sg-data-balance.test.ts > sg2c-2 · 数值测量表 > 三个 Boss 初始阵容全自动各打 12 次的胜场数
[测量表 2 · Boss 自动胜场] [{"boss":"e0190","wins":0,"of":12,"avgSeconds":48.3},{"boss":"e0290","wins":0,"of":12,"avgSeconds":24.2},{"boss":"e0390","wins":0,"of":12,"avgSeconds":25.9}]

stdout | tests/sg-data-balance.test.ts > sg2c-2 · 数值测量表 > Boss 机制在实战里出现，手动操作能改变结果
[测量表 3 · Boss 机制] [{"boss":"e0190","auto":{"ticks":1605,"timeline":0,"events":494,"chargeStart":4,"chargeInterrupt":0,"chargeRelease":4,"phase":0,"mark":0,"aoe":4},"manual":{"ticks":2237,"timeline":17,"events":7051,"chargeStart":6,"chargeInterrupt":3,"chargeRelease":2,"phase":1,"mark":0,"aoe":6}},{"boss":"e0290","auto":{"ticks":1376,"timeline":0,"events":500,"chargeStart":0,"chargeInterrupt":0,"chargeRelease":0,"phase":0,"mark":4,"aoe":0},"manual":{"ticks":2076,"timeline":16,"events":6181,"chargeStart":0,"chargeInterrupt":0,"chargeRelease":0,"phase":1,"mark":6,"aoe":0}},{"boss":"e0390","auto":{"ticks":1616,"timeline":0,"events":706,"chargeStart":3,"chargeInterrupt":0,"chargeRelease":3,"phase":1,"mark":0,"aoe":3},"manual":{"ticks":2751,"timeline":22,"events":8902,"chargeStart":4,"chargeInterrupt":1,"chargeRelease":3,"phase":2,"mark":0,"aoe":4}}]

 ✓ tests/sg-data-balance.test.ts (3 tests) 608ms
   ✓ sg2c-2 · 数值测量表 (3)
     ✓ 推荐等级下每个战斗节点的时长与操作次数 329ms

 Test Files  18 passed (18)
      Tests  114 passed (114)
   Start at  13:52:52
   Duration  2.24s (transform 45%, tests 38%, import 15%, worker 2%)
``````


### npm run build:wechat


``````text

> build:wechat
> node tools/creator-build.cjs wechatgame

[build] Creator: C:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe
[build] project: E:/youxiworkspace/game-sg-2c/app
[build] params : configPath=E:/youxiworkspace/game-sg-2c/app/build/wechatgame.build-config.json
已同步 11 个 sgcity 配置文件到 E:\youxiworkspace\game-sg-2c\app\assets\resources\config\sgcity

init **** success
Arguments:
  C:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe: true
  project: E:/youxiworkspace/game-sg-2c/app
  build: configPath=E:/youxiworkspace/game-sg-2c/app/build/wechatgame.build-config.json
  dev: false
  home: C:\Users\叶\.CocosCreator
 
[Package] metrics@1.0.0 enable
[Package] menu@1.0.0 enable
[Package] profile@1.0.0 enable
[Package] project@1.0.6 enable
[Package] messages@1.0.0 enable
[Package] utils@1.0.0 enable
[Package] program@1.0.4 enable
[Package] tester@1.0.0 enable
[Package] information@1.0.1 enable
[Package] preferences@1.0.0 enable
[EditorQuickCompiler]Version information looks good.
Note, quick compiler does not get launched.
engine:compile-builtin-engine-success (170ms)
Load engine in C:\ProgramData\cocos\editors\Creator\3.8.8\resources\resources\3d\engine
Register native engine in C:\ProgramData\cocos\editors\Creator\3.8.8\resources\resources\3d\engine\native
[Package] engine@1.0.12 enable
[Package] programming@1.0.0 enable
[Package] window@1.0.0 enable
Request namespace: device-list
[Package] Profile migrateLocal: device(0.0.0)...
[Package] device@1.0.1 enable
[Package] ui-kit@1.0.1 enable
[Package] asset-db@1.0.0 enable
[Package] scene@1.0.3 enable
[Package] server@1.0.0 enable
[Package] preview@1.0.1 enable
Preview import map: {
  "imports": {
    "cc": "cce:/internal/x/cc",
    "cc/env": "cc/editor/populate-internal-constants",
    "cce.env": "cc/editor/populate-internal-constants",
    "cc/userland/macro": "./userland/macro"
  }
}
[Package] animator@1.0.0 enable
[Build] internalRegister pkg(scene) in android platform success!
[Package] builder@1.3.9 enable
[Build] internalRegister pkg(scene) in google-play platform success!
[Build] internalRegister pkg(scene) in ohos platform success!
[Build] internalRegister pkg(scene) in harmonyos-next platform success!
[Build] internalRegister pkg(scene) in huawei-agc platform success!
[Build] internalRegister pkg(scene) in ios platform success!
[Build] internalRegister pkg(scene) in windows platform success!
[Build] internalRegister pkg(scene) in mac platform success!
平台 linux 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(scene) in openpaas platform success!
[Build] internalRegister pkg(scene) in gi-bytedance platform success!
[Build] internalRegister pkg(scene) in gi-yalla platform success!
[Build] internalRegister pkg(scene) in playable platform success!
[Build] internalRegister pkg(scene) in alipay-mini-game platform success!
平台 taobao-creative-app 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(scene) in taobao-mini-game platform success!
[Build] internalRegister pkg(scene) in bytedance-mini-game platform success!
[Build] internalRegister pkg(scene) in oppo-mini-game platform success!
[Build] internalRegister pkg(scene) in huawei-quick-game platform success!
平台 migu-mini-game 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(scene) in honor-mini-game platform success!
[Build] internalRegister pkg(scene) in vivo-mini-game platform success!
平台 xiaomi-quick-game 不存在，不支持向该平台注册任何内容
平台 baidu-mini-game 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(scene) in wechatgame platform success!
平台 wechatprogram 不存在，不支持向该平台注册任何内容
平台 link-sure 不存在，不支持向该平台注册任何内容
平台 qtt 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(scene) in fb-instant-games platform success!
[Build] internalRegister pkg(scene) in web-desktop platform success!
[Build] internalRegister pkg(scene) in web-mobile platform success!
[Build] internalRegister pkg(scene) in cocos-runtime platform success!
[Build] internalRegister pkg(scene) in platform-example platform success!
[Build] internalRegister pkg(scene) in online platform success!
[Build] internalRegister pkg(scene) in xr-meta platform success!
[Build] internalRegister pkg(scene) in xr-huaweivr platform success!
[Build] internalRegister pkg(scene) in xr-pico platform success!
[Build] internalRegister pkg(scene) in xr-rokid platform success!
[Build] internalRegister pkg(scene) in xr-monado platform success!
[Build] internalRegister pkg(scene) in xr-spaces platform success!
[Build] internalRegister pkg(scene) in xr-seed platform success!
[Build] internalRegister pkg(scene) in ar-android platform success!
[Build] internalRegister pkg(scene) in ar-ios platform success!
[Build] internalRegister pkg(scene) in xr-gsxr platform success!
[Build] internalRegister pkg(scene) in xr-yvr platform success!
[Build] internalRegister pkg(scene) in xr-htc platform success!
[Build] internalRegister pkg(scene) in xr-iqiyi platform success!
[Build] internalRegister pkg(scene) in xr-skyworth platform success!
[Build] internalRegister pkg(scene) in xr-ffalcon platform success!
[Build] internalRegister pkg(scene) in xr-nreal platform success!
[Build] internalRegister pkg(scene) in xr-inmo platform success!
[Build] internalRegister pkg(scene) in xr-lenovo platform success!
平台 android-hmi 不存在，不支持向该平台注册任何内容
[Build-plugin] register pkg scene: 53ms
Builder PluginManager init: 54ms
[Package] shortcuts@1.0.1 enable
[Package] animation-graph@1.0.0 enable
[Package] about@1.0.0 enable
[Package] assets@1.0.0 enable
[Package] console@1.0.0 enable
[Package] crash-reporter@1.0.0 enable
[Package] extension@3.1.4 enable
[Package] feedback@1.0.0 enable
[Package] hierarchy@1.0.0 enable
[Package] inspector@1.0.0 enable
[Package] light-probe@1.0.4 enable
[Package] lightmap@1.0.4 enable
[Package] node-library@1.0.1 enable
[Package] package-asset@1.0.3 enable
[Package] process@1.0.0 enable
[Package] reference-image@1.0.0 enable
[Package] reflection-probe@1.0.4 enable
[Package] engine-extends@1.0.0 enable
[Package] adsense-h5g-plugin@1.0.1 enable
[Build] internalRegister pkg(adsense-h5g-plugin) in android platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in google-play platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in ohos platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in harmonyos-next platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in huawei-agc platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in ios platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in windows platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in mac platform success!
平台 linux 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(adsense-h5g-plugin) in openpaas platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in gi-bytedance platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in gi-yalla platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in playable platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in alipay-mini-game platform success!
平台 taobao-creative-app 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(adsense-h5g-plugin) in taobao-mini-game platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in bytedance-mini-game platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in oppo-mini-game platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in huawei-quick-game platform success!
平台 migu-mini-game 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(adsense-h5g-plugin) in honor-mini-game platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in vivo-mini-game platform success!
平台 xiaomi-quick-game 不存在，不支持向该平台注册任何内容
平台 baidu-mini-game 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(adsense-h5g-plugin) in wechatgame platform success!
平台 wechatprogram 不存在，不支持向该平台注册任何内容
平台 link-sure 不存在，不支持向该平台注册任何内容
平台 qtt 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(adsense-h5g-plugin) in fb-instant-games platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in web-desktop platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in web-mobile platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in cocos-runtime platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in platform-example platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in online platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in xr-meta platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in xr-huaweivr platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in xr-pico platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in xr-rokid platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in xr-monado platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in xr-spaces platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in xr-seed platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in ar-android platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in ar-ios platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in xr-gsxr platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in xr-yvr platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in xr-htc platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in xr-iqiyi platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in xr-skyworth platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in xr-ffalcon platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in xr-nreal platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in xr-inmo platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in xr-lenovo platform success!
平台 android-hmi 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(adsense-h5g-plugin) in web-desktop platform success!
[Build] internalRegister pkg(adsense-h5g-plugin) in web-mobile platform success!
[Build-plugin] register pkg adsense-h5g-plugin: 8ms
[Package] alipay-mini-game@1.0.2 enable
[Build] internalRegister pkg(alipay-mini-game) in alipay-mini-game platform success!
[Build-plugin] register pkg alipay-mini-game: 18ms
[Package] android@1.0.1 enable
[Build] internalRegister pkg(android) in android platform success!
[Build] internalRegister pkg(android) in huawei-agc platform success!
[Build-plugin] register pkg android: 12ms
[Package] bytedance-mini-game@1.0.3 enable
[Build] internalRegister pkg(bytedance-mini-game) in bytedance-mini-game platform success!
[Build-plugin] register pkg bytedance-mini-game: 8ms
[Package] certificate@1.0.0 enable
[Package] channel-upload-tools@1.0.0 enable
[Package] fb-instant-games@1.0.0 enable
[Build] internalRegister pkg(fb-instant-games) in fb-instant-games platform success!
[Build-plugin] register pkg fb-instant-games: 8ms
[Package] google-play@1.0.1 enable
[Build] internalRegister pkg(google-play) in google-play platform success!
[Build-plugin] register pkg google-play: 7ms
[Package] harmonyos-next@1.0.0 enable
[Build] internalRegister pkg(harmonyos-next) in harmonyos-next platform success!
[Build-plugin] register pkg harmonyos-next: 8ms
[Package] honor-mini-game@1.0.0 enable
[Build] internalRegister pkg(honor-mini-game) in honor-mini-game platform success!
[Build-plugin] register pkg honor-mini-game: 8ms
[Package] huawei-agc@1.0.0 enable
[Build] internalRegister pkg(huawei-agc) in huawei-agc platform success!
[Build-plugin] register pkg huawei-agc: 4ms
[Package] huawei-quick-game@1.0.3 enable
[Build] internalRegister pkg(huawei-quick-game) in huawei-quick-game platform success!
[Build-plugin] register pkg huawei-quick-game: 8ms
[Package] ios@1.0.1 enable
[Build-plugin] register pkg ios: 7ms
[Package] linux@1.0.0 enable
平台 linux 不存在，无法添加该平台
[Package] mac@1.0.0 enable
[Build-plugin] register pkg mac: 8ms
[Package] migu-mini-game@1.0.0 enable
平台 migu-mini-game 不存在，无法添加该平台
[Package] native@1.0.2 enable
[Build] internalRegister pkg(native) in ios platform success!
[Build] internalRegister pkg(native) in android platform success!
[Build] internalRegister pkg(native) in huawei-agc platform success!
[Build] internalRegister pkg(native) in windows platform success!
[Build] internalRegister pkg(native) in mac platform success!
[Build] internalRegister pkg(native) in google-play platform success!
[Build] internalRegister pkg(native) in ohos platform success!
[Build] internalRegister pkg(native) in harmonyos-next platform success!
平台 linux 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(native) in xr-huaweivr platform success!
[Build] internalRegister pkg(native) in xr-meta platform success!
[Build] internalRegister pkg(native) in xr-pico platform success!
[Build] internalRegister pkg(native) in xr-rokid platform success!
[Build] internalRegister pkg(native) in xr-monado platform success!
[Build] internalRegister pkg(native) in ar-android platform success!
[Build] internalRegister pkg(native) in ar-ios platform success!
[Build] internalRegister pkg(native) in xr-spaces platform success!
[Build] internalRegister pkg(native) in xr-seed platform success!
[Build] internalRegister pkg(native) in xr-gsxr platform success!
[Build] internalRegister pkg(native) in xr-yvr platform success!
[Build] internalRegister pkg(native) in xr-htc platform success!
[Build] internalRegister pkg(native) in xr-iqiyi platform success!
[Build] internalRegister pkg(native) in xr-skyworth platform success!
[Build] internalRegister pkg(native) in xr-ffalcon platform success!
[Build] internalRegister pkg(native) in xr-nreal platform success!
[Build] internalRegister pkg(native) in xr-inmo platform success!
[Build] internalRegister pkg(native) in xr-lenovo platform success!
[Build-plugin] register pkg native: 14ms
[Package] ohos@1.0.0 enable
[Build] internalRegister pkg(ohos) in ohos platform success!
[Build-plugin] register pkg ohos: 6ms
[Package] oppo-mini-game@1.0.3 enable
[Build] internalRegister pkg(oppo-mini-game) in oppo-mini-game platform success!
[Build-plugin] register pkg oppo-mini-game: 9ms
[Package] runtime-dev-tools@1.0.0 enable
[Package] taobao-mini-game@1.0.1 enable
[Build] internalRegister pkg(taobao-mini-game) in taobao-mini-game platform success!
[Build-plugin] register pkg taobao-mini-game: 6ms
[Package] vivo-mini-game@1.0.3 enable
[Build] internalRegister pkg(vivo-mini-game) in vivo-mini-game platform success!
[Build-plugin] register pkg vivo-mini-game: 8ms
[Package] web-desktop@1.0.1 enable
[Build] internalRegister pkg(web-desktop) in web-desktop platform success!
[Build-plugin] register pkg web-desktop: 9ms
[Package] web-mobile@1.0.1 enable
[Build] internalRegister pkg(web-mobile) in web-mobile platform success!
[Build-plugin] register pkg web-mobile: 6ms
[Package] wechatgame@1.0.4 enable
[Build] internalRegister pkg(wechatgame) in wechatgame platform success!
[Build-plugin] register pkg wechatgame: 7ms
[Package] wechatprogram@1.0.2 enable
平台 wechatprogram 不存在，无法添加该平台
[Package] windows@1.0.1 enable
[Build] internalRegister pkg(windows) in windows platform success!
[Build-plugin] register pkg windows: 7ms
[Package] xiaomi-quick-game@1.0.2 enable
平台 xiaomi-quick-game 不存在，无法添加该平台
[RB] extension loaded v0.1.17 sha256=2b29a44cdea974847be961a22b003fbf17f92c42f0a20d16cda76b9eab7a88a1 path=C:\Users\叶\.CocosCreator\builtin-extensions\3.8.8\runtime-bridge
[Package] runtime-bridge@0.1.17 enable
[Build] internalRegister pkg(runtime-bridge) in android platform success!
[Build] internalRegister pkg(runtime-bridge) in google-play platform success!
[Build] internalRegister pkg(runtime-bridge) in ohos platform success!
[Build] internalRegister pkg(runtime-bridge) in harmonyos-next platform success!
[Build] internalRegister pkg(runtime-bridge) in huawei-agc platform success!
[Build] internalRegister pkg(runtime-bridge) in ios platform success!
[Build] internalRegister pkg(runtime-bridge) in windows platform success!
[Build] internalRegister pkg(runtime-bridge) in mac platform success!
平台 linux 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(runtime-bridge) in openpaas platform success!
[Build] internalRegister pkg(runtime-bridge) in gi-bytedance platform success!
[Build] internalRegister pkg(runtime-bridge) in gi-yalla platform success!
[Build] internalRegister pkg(runtime-bridge) in playable platform success!
[Build] internalRegister pkg(runtime-bridge) in alipay-mini-game platform success!
平台 taobao-creative-app 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(runtime-bridge) in taobao-mini-game platform success!
[Build] internalRegister pkg(runtime-bridge) in bytedance-mini-game platform success!
[Build] internalRegister pkg(runtime-bridge) in oppo-mini-game platform success!
[Build] internalRegister pkg(runtime-bridge) in huawei-quick-game platform success!
平台 migu-mini-game 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(runtime-bridge) in honor-mini-game platform success!
[Build] internalRegister pkg(runtime-bridge) in vivo-mini-game platform success!
平台 xiaomi-quick-game 不存在，不支持向该平台注册任何内容
平台 baidu-mini-game 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(runtime-bridge) in wechatgame platform success!
平台 wechatprogram 不存在，不支持向该平台注册任何内容
平台 link-sure 不存在，不支持向该平台注册任何内容
平台 qtt 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(runtime-bridge) in fb-instant-games platform success!
[Build] internalRegister pkg(runtime-bridge) in web-desktop platform success!
[Build] internalRegister pkg(runtime-bridge) in web-mobile platform success!
[Build] internalRegister pkg(runtime-bridge) in cocos-runtime platform success!
[Build] internalRegister pkg(runtime-bridge) in platform-example platform success!
[Build] internalRegister pkg(runtime-bridge) in online platform success!
[Build] internalRegister pkg(runtime-bridge) in xr-meta platform success!
[Build] internalRegister pkg(runtime-bridge) in xr-huaweivr platform success!
[Build] internalRegister pkg(runtime-bridge) in xr-pico platform success!
[Build] internalRegister pkg(runtime-bridge) in xr-rokid platform success!
[Build] internalRegister pkg(runtime-bridge) in xr-monado platform success!
[Build] internalRegister pkg(runtime-bridge) in xr-spaces platform success!
[Build] internalRegister pkg(runtime-bridge) in xr-seed platform success!
[Build] internalRegister pkg(runtime-bridge) in ar-android platform success!
[Build] internalRegister pkg(runtime-bridge) in ar-ios platform success!
[Build] internalRegister pkg(runtime-bridge) in xr-gsxr platform success!
[Build] internalRegister pkg(runtime-bridge) in xr-yvr platform success!
[Build] internalRegister pkg(runtime-bridge) in xr-htc platform success!
[Build] internalRegister pkg(runtime-bridge) in xr-iqiyi platform success!
[Build] internalRegister pkg(runtime-bridge) in xr-skyworth platform success!
[Build] internalRegister pkg(runtime-bridge) in xr-ffalcon platform success!
[Build] internalRegister pkg(runtime-bridge) in xr-nreal platform success!
[Build] internalRegister pkg(runtime-bridge) in xr-inmo platform success!
[Build] internalRegister pkg(runtime-bridge) in xr-lenovo platform success!
平台 android-hmi 不存在，不支持向该平台注册任何内容
[Build-plugin] register pkg runtime-bridge: 10ms
[builder-ui] card-page 本地服务已启动: http://127.0.0.1:61825/builder-home/
[builder-ui][ota] {"stage":"schedule","status":"started","env":"prod","intervalMs":3600000,"id":1,"at":"2026-12-01T13:47:03.840+08:00"}
[Package] builder-ui@1.1.64 enable
[Package] cocos-service@3.0.9 enable
[Build] internalRegister pkg(cocos-service) in android platform success!
[Build] internalRegister pkg(cocos-service) in google-play platform success!
[Build] internalRegister pkg(cocos-service) in ohos platform success!
[Build] internalRegister pkg(cocos-service) in harmonyos-next platform success!
[Build] internalRegister pkg(cocos-service) in huawei-agc platform success!
[Build] internalRegister pkg(cocos-service) in ios platform success!
[Build] internalRegister pkg(cocos-service) in windows platform success!
[Build] internalRegister pkg(cocos-service) in mac platform success!
平台 linux 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(cocos-service) in openpaas platform success!
[Build] internalRegister pkg(cocos-service) in gi-bytedance platform success!
[Build] internalRegister pkg(cocos-service) in gi-yalla platform success!
[Build] internalRegister pkg(cocos-service) in playable platform success!
[Build] internalRegister pkg(cocos-service) in alipay-mini-game platform success!
平台 taobao-creative-app 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(cocos-service) in taobao-mini-game platform success!
[Build] internalRegister pkg(cocos-service) in bytedance-mini-game platform success!
[Build] internalRegister pkg(cocos-service) in oppo-mini-game platform success!
[Build] internalRegister pkg(cocos-service) in huawei-quick-game platform success!
平台 migu-mini-game 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(cocos-service) in honor-mini-game platform success!
[Build] internalRegister pkg(cocos-service) in vivo-mini-game platform success!
平台 xiaomi-quick-game 不存在，不支持向该平台注册任何内容
平台 baidu-mini-game 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(cocos-service) in wechatgame platform success!
平台 wechatprogram 不存在，不支持向该平台注册任何内容
平台 link-sure 不存在，不支持向该平台注册任何内容
平台 qtt 不存在，不支持向该平台注册任何内容
[Build] internalRegister pkg(cocos-service) in fb-instant-games platform success!
[Build] internalRegister pkg(cocos-service) in web-desktop platform success!
[Build] internalRegister pkg(cocos-service) in web-mobile platform success!
[Build] internalRegister pkg(cocos-service) in cocos-runtime platform success!
[Build] internalRegister pkg(cocos-service) in platform-example platform success!
[Build] internalRegister pkg(cocos-service) in online platform success!
[Build] internalRegister pkg(cocos-service) in xr-meta platform success!
[Build] internalRegister pkg(cocos-service) in xr-huaweivr platform success!
[Build] internalRegister pkg(cocos-service) in xr-pico platform success!
[Build] internalRegister pkg(cocos-service) in xr-rokid platform success!
[Build] internalRegister pkg(cocos-service) in xr-monado platform success!
[Build] internalRegister pkg(cocos-service) in xr-spaces platform success!
[Build] internalRegister pkg(cocos-service) in xr-seed platform success!
[Build] internalRegister pkg(cocos-service) in ar-android platform success!
[Build] internalRegister pkg(cocos-service) in ar-ios platform success!
[Build] internalRegister pkg(cocos-service) in xr-gsxr platform success!
[Build] internalRegister pkg(cocos-service) in xr-yvr platform success!
[Build] internalRegister pkg(cocos-service) in xr-htc platform success!
[Build] internalRegister pkg(cocos-service) in xr-iqiyi platform success!
[Build] internalRegister pkg(cocos-service) in xr-skyworth platform success!
[Build] internalRegister pkg(cocos-service) in xr-ffalcon platform success!
[Build] internalRegister pkg(cocos-service) in xr-nreal platform success!
[Build] internalRegister pkg(cocos-service) in xr-inmo platform success!
[Build] internalRegister pkg(cocos-service) in xr-lenovo platform success!
平台 android-hmi 不存在，不支持向该平台注册任何内容
[Build-plugin] register pkg cocos-service: 5ms
[Package] gi-bytedance@1.0.1 enable
[Build] internalRegister pkg(gi-bytedance) in gi-bytedance platform success!
[Build-plugin] register pkg gi-bytedance: 6ms
[Package] gi-yalla@1.0.1 enable
[Build] internalRegister pkg(gi-yalla) in gi-yalla platform success!
[Build-plugin] register pkg gi-yalla: 7ms
[Package] im-plugin@3.0.14 enable
[Package] openpaas@1.0.1 enable
[Build] internalRegister pkg(openpaas) in openpaas platform success!
[Build-plugin] register pkg openpaas: 8ms
[openpaas-debugger] runtime {"adapter":"electron31-chromium126","electron":"31.3.1","chromium":"126.0.6478.185","node":"20.15.1","devToolsBundle":"modern91","verification":"pending-creator-verification"}
[Package] openpaas-debugger@0.1.6 enable
[Package] placeholder@1.0.0 enable
[builder-ui][ota] {"stage":"check","status":"started","env":"prod","dataEnvironment":"prod","dataVersion":"R023","reason":"data-check","id":2,"at":"2026-12-01T13:47:05.521+08:00"}
AxiosError: Request failed with status code 400
    at settle (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\node_modules\@editor\extension-sdk\node_modules\axios\lib\core\settle.js:19:12)
    at IncomingMessage.handleStreamEnd (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\node_modules\@editor\extension-sdk\node_modules\axios\lib\adapters\http.js:589:11)
    at IncomingMessage.emit (node:events:531:35)
    at IncomingMessage.emit (node:domain:488:12)
    at endReadableNT (node:internal/streams/readable:1696:12)
    at processTicksAndRejections (node:internal/process/task_queues:82:21)
    at Axios.request (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\node_modules\@editor\extension-sdk\node_modules\axios\lib\core\Axios.js:45:41)
    at processTicksAndRejections (node:internal/process/task_queues:95:5)
    at apiQueryExtensionList (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\node_modules\@editor\extension-sdk\sdk\manager\api\extension.js:6:20)
    at forceUpdate (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\modules\editor-extensions\extensions\extension\dist\browser\force-update.ccc:1:1351) {
  code: 'ERR_BAD_REQUEST',
  config: {
    transitional: {
      silentJSONParsing: true,
      forcedJSONParsing: true,
      clarifyTimeoutError: false
    },
    adapter: [ 'xhr', 'http' ],
    transformRequest: [ [Function: transformRequest] ],
    transformResponse: [ [Function: transformResponse] ],
    timeout: 300000,
    xsrfCookieName: 'XSRF-TOKEN',
    xsrfHeaderName: 'X-XSRF-TOKEN',
    maxContentLength: -1,
    maxBodyLength: -1,
    env: { FormData: [Function], Blob: [class Blob] },
    validateStatus: [Function: validateStatus],
    headers: Object [AxiosHeaders] {
      Accept: 'application/json, text/plain, */*',
      'Content-Type': undefined,
      'User-Agent': 'axios/1.6.8',
      'Accept-Encoding': 'gzip, compress, deflate, br'
    },
    baseURL: 'https://extension-manager.cocos.com',
    params: { e: '3.8.8', label: 'hard_update', lang: 'zh' },
    method: 'get',
    url: '/module/list',
    data: undefined
  },
  request: <ref *1> ClientRequest {
    _events: [Object: null prototype] {
      abort: [Function (anonymous)],
      aborted: [Function (anonymous)],
      connect: [Function (anonymous)],
      error: [Function (anonymous)],
      socket: [Function (anonymous)],
      timeout: [Function (anonymous)],
      finish: [Function: requestOnFinish]
    },
    _eventsCount: 7,
    _maxListeners: undefined,
    outputData: [],
    outputSize: 0,
    writable: true,
    destroyed: false,
    _last: true,
    chunkedEncoding: false,
    shouldKeepAlive: false,
    maxRequestsOnConnectionReached: false,
    _defaultKeepAlive: true,
    useChunkedEncodingByDefault: false,
    sendDate: false,
    _removedConnection: false,
    _removedContLen: false,
    _removedTE: false,
    strictContentLength: false,
    _contentLength: 0,
    _hasBody: true,
    _trailer: '',
    finished: true,
    _headerSent: true,
    _closed: false,
    socket: Socket {
      connecting: false,
      _hadError: false,
      _parent: null,
      _host: null,
      _closeAfterHandlingError: false,
      _events: [Object],
      _readableState: [ReadableState],
      _writableState: [WritableState],
      allowHalfOpen: false,
      _maxListeners: undefined,
      _eventsCount: 7,
      _sockname: null,
      _pendingData: null,
      _pendingEncoding: '',
      server: null,
      _server: null,
      timeout: 300000,
      parser: null,
      _httpMessage: [Circular *1],
      [Symbol(async_id_symbol)]: 5391,
      [Symbol(kHandle)]: [TCP],
      [Symbol(lastWriteQueueSize)]: 0,
      [Symbol(timeout)]: Timeout {
        _idleTimeout: 300000,
        _idlePrev: [TimersList],
        _idleNext: [TimersList],
        _idleStart: 15102,
        _onTimeout: [Function: bound ],
        _timerArgs: undefined,
        _repeat: null,
        _destroyed: false,
        [Symbol(refed)]: false,
        [Symbol(kHasPrimitive)]: false,
        [Symbol(asyncId)]: 5399,
        [Symbol(triggerId)]: 5393
      },
      [Symbol(kBuffer)]: null,
      [Symbol(kBufferCb)]: null,
      [Symbol(kBufferGen)]: null,
      [Symbol(shapeMode)]: true,
      [Symbol(kCapture)]: false,
      [Symbol(kSetNoDelay)]: true,
      [Symbol(kSetKeepAlive)]: true,
      [Symbol(kSetKeepAliveInitialDelay)]: 60,
      [Symbol(kBytesRead)]: 0,
      [Symbol(kBytesWritten)]: 0
    },
    _header: 'GET https://extension-manager.cocos.com/module/list?e=3.8.8&label=hard_update&lang=zh HTTP/1.1\r\n' +
      'Accept: application/json, text/plain, */*\r\n' +
      'User-Agent: axios/1.6.8\r\n' +
      'Accept-Encoding: gzip, compress, deflate, br\r\n' +
      'host: extension-manager.cocos.com\r\n' +
      'Connection: keep-alive\r\n' +
      '\r\n',
    _keepAliveTimeout: 0,
    _onPendingData: [Function: nop],
    agent: Agent {
      _events: [Object: null prototype],
      _eventsCount: 2,
      _maxListeners: undefined,
      defaultPort: 80,
      protocol: 'http:',
      options: [Object: null prototype],
      requests: [Object: null prototype] {},
      sockets: [Object: null prototype],
      freeSockets: [Object: null prototype] {},
      keepAliveMsecs: 1000,
      keepAlive: true,
      maxSockets: Infinity,
      maxFreeSockets: 256,
      scheduling: 'lifo',
      maxTotalSockets: Infinity,
      totalSocketCount: 1,
      [Symbol(shapeMode)]: false,
      [Symbol(kCapture)]: false
    },
    socketPath: undefined,
    method: 'GET',
    maxHeaderSize: undefined,
    insecureHTTPParser: undefined,
    joinDuplicateHeaders: undefined,
    path: 'https://extension-manager.cocos.com/module/list?e=3.8.8&label=hard_update&lang=zh',
    _ended: true,
    res: IncomingMessage {
      _events: [Object],
      _readableState: [ReadableState],
      _maxListeners: undefined,
      socket: [Socket],
      httpVersionMajor: 1,
      httpVersionMinor: 1,
      httpVersion: '1.1',
      complete: true,
      rawHeaders: [Array],
      rawTrailers: [],
      joinDuplicateHeaders: undefined,
      aborted: false,
      upgrade: false,
      url: '',
      method: null,
      statusCode: 400,
      statusMessage: 'Bad Request',
      client: [Socket],
      _consuming: false,
      _dumped: false,
      req: [Circular *1],
      _eventsCount: 4,
      responseUrl: 'https://extension-manager.cocos.com/module/list?e=3.8.8&label=hard_update&lang=zh',
      redirects: [],
      [Symbol(shapeMode)]: true,
      [Symbol(kCapture)]: false,
      [Symbol(kHeaders)]: [Object],
      [Symbol(kHeadersCount)]: 8,
      [Symbol(kTrailers)]: null,
      [Symbol(kTrailersCount)]: 0
    },
    aborted: false,
    timeoutCb: [Function: emitRequestTimeout],
    upgradeOrConnect: false,
    parser: null,
    maxHeadersCount: null,
    reusedSocket: false,
    host: '127.0.0.1',
    protocol: 'http:',
    _redirectable: Writable {
      _events: [Object],
      _writableState: [WritableState],
      _maxListeners: undefined,
      _options: [Object],
      _ended: true,
      _ending: true,
      _redirectCount: 0,
      _redirects: [],
      _requestBodyLength: 0,
      _requestBodyBuffers: [],
      _eventsCount: 3,
      _onNativeResponse: [Function (anonymous)],
      _currentRequest: [Circular *1],
      _currentUrl: 'https://extension-manager.cocos.com/module/list?e=3.8.8&label=hard_update&lang=zh',
      _timeout: null,
      [Symbol(shapeMode)]: true,
      [Symbol(kCapture)]: false
    },
    [Symbol(shapeMode)]: false,
    [Symbol(kCapture)]: false,
    [Symbol(kBytesWritten)]: 0,
    [Symbol(kNeedDrain)]: false,
    [Symbol(corked)]: 0,
    [Symbol(kOutHeaders)]: [Object: null prototype] {
      accept: [Array],
      'user-agent': [Array],
      'accept-encoding': [Array],
      host: [Array]
    },
    [Symbol(errored)]: null,
    [Symbol(kHighWaterMark)]: 16384,
    [Symbol(kRejectNonStandardBodyWrites)]: false,
    [Symbol(kUniqueHeaders)]: null
  },
  response: {
    status: 400,
    statusText: 'Bad Request',
    headers: Object [AxiosHeaders] {
      date: 'Tue, 01 Dec 2026 05:47:05 GMT',
      'content-type': 'text/html',
      'content-length': '248',
      connection: 'close'
    },
    config: {
      transitional: [Object],
      adapter: [Array],
      transformRequest: [Array],
      transformResponse: [Array],
      timeout: 300000,
      xsrfCookieName: 'XSRF-TOKEN',
      xsrfHeaderName: 'X-XSRF-TOKEN',
      maxContentLength: -1,
      maxBodyLength: -1,
      env: [Object],
      validateStatus: [Function: validateStatus],
      headers: [Object [AxiosHeaders]],
      baseURL: 'https://extension-manager.cocos.com',
      params: [Object],
      method: 'get',
      url: '/module/list',
      data: undefined
    },
    request: <ref *1> ClientRequest {
      _events: [Object: null prototype],
      _eventsCount: 7,
      _maxListeners: undefined,
      outputData: [],
      outputSize: 0,
      writable: true,
      destroyed: false,
      _last: true,
      chunkedEncoding: false,
      shouldKeepAlive: false,
      maxRequestsOnConnectionReached: false,
      _defaultKeepAlive: true,
      useChunkedEncodingByDefault: false,
      sendDate: false,
      _removedConnection: false,
      _removedContLen: false,
      _removedTE: false,
      strictContentLength: false,
      _contentLength: 0,
      _hasBody: true,
      _trailer: '',
      finished: true,
      _headerSent: true,
      _closed: false,
      socket: [Socket],
      _header: 'GET https://extension-manager.cocos.com/module/list?e=3.8.8&label=hard_update&lang=zh HTTP/1.1\r\n' +
        'Accept: application/json, text/plain, */*\r\n' +
        'User-Agent: axios/1.6.8\r\n' +
        'Accept-Encoding: gzip, compress, deflate, br\r\n' +
        'host: extension-manager.cocos.com\r\n' +
        'Connection: keep-alive\r\n' +
        '\r\n',
      _keepAliveTimeout: 0,
      _onPendingData: [Function: nop],
      agent: [Agent],
      socketPath: undefined,
      method: 'GET',
      maxHeaderSize: undefined,
      insecureHTTPParser: undefined,
      joinDuplicateHeaders: undefined,
      path: 'https://extension-manager.cocos.com/module/list?e=3.8.8&label=hard_update&lang=zh',
      _ended: true,
      res: [IncomingMessage],
      aborted: false,
      timeoutCb: [Function: emitRequestTimeout],
      upgradeOrConnect: false,
      parser: null,
      maxHeadersCount: null,
      reusedSocket: false,
      host: '127.0.0.1',
      protocol: 'http:',
      _redirectable: [Writable],
      [Symbol(shapeMode)]: false,
      [Symbol(kCapture)]: false,
      [Symbol(kBytesWritten)]: 0,
      [Symbol(kNeedDrain)]: false,
      [Symbol(corked)]: 0,
      [Symbol(kOutHeaders)]: [Object: null prototype],
      [Symbol(errored)]: null,
      [Symbol(kHighWaterMark)]: 16384,
      [Symbol(kRejectNonStandardBodyWrites)]: false,
      [Symbol(kUniqueHeaders)]: null
    },
    data: '<html>\r\n' +
      '<head><title>400 The plain HTTP request was sent to HTTPS port</title></head>\r\n' +
      '<body>\r\n' +
      '<center><h1>400 Bad Request</h1></center>\r\n' +
      '<center>The plain HTTP request was sent to HTTPS port</center>\r\n' +
      '<hr><center>nginx</center>\r\n' +
      '</body>\r\n' +
      '</html>\r\n'
  }
}
[builder-ui][ota] {"stage":"check","status":"success","url":"https://download.sudden.ltd/restricted-assets/pink-ide-web/prod/R029/builder-home-0.1.101.zip","version":"1.0.28","channel":"stable","durationMs":1853,"id":3,"at":"2026-12-01T13:47:05.696+08:00"}
[builder-ui][ota] {"stage":"download","status":"started","url":"https://download.sudden.ltd/restricted-assets/pink-ide-web/prod/R029/builder-home-0.1.101.zip","version":"1.0.28","channel":"stable","id":4,"at":"2026-12-01T13:47:05.723+08:00"}
[builder-ui][ota] {"stage":"download","status":"success","url":"https://download.sudden.ltd/restricted-assets/pink-ide-web/prod/R029/builder-home-0.1.101.zip","version":"1.0.28","channel":"stable","durationMs":131,"bytes":2081663,"id":5,"at":"2026-12-01T13:47:05.852+08:00"}
[builder-ui][ota] {"stage":"verify","status":"success","version":"1.0.28","channel":"stable","id":6,"at":"2026-12-01T13:47:05.860+08:00"}
[builder-ui][ota] {"stage":"activate","status":"success","version":"1.0.28","channel":"stable","durationMs":1843,"pluginVersion":"1.1.64","hostTarget":"creator3/3.8.8","hostCompatibilityId":"a51045d55a4cee735884a0116b147681c3674e35d4094283a61f4e7f91dea648","currentCodeVersion":"0.1.101","candidateCodeVersion":"0.1.101","dataContractId":"90ef7c81b197cc1d93fc662dc9a6926bef431cf8435a3eaa270dac4edd3ea888","dataContractVersion":"1.0.0","updateKind":"full","dataEnvironment":"prod","dataVersion":"R029","id":7,"at":"2026-12-01T13:47:07.564+08:00"}
Start enter command build with options {"configPath":"E:/youxiworkspace/game-sg-2c/app/build/wechatgame.build-config.json"}
Read config from path E:/youxiworkspace/game-sg-2c/app/build/wechatgame.build-config.json...
wechatgame 插件构建配置无版本号，将跳过数据迁移
init builder manager success
[[Facet.reload]], before lock, count: 1
[[Facet.reload]], after lock, count: 1
[[Facet.reload]], before unlock, count: 1
[[Facet.reload]], after unlock, count: 1
auto refresh because script compiled or scene changed
trackTimeEnd failed! Can not find the track time asset-db:worker-startup-database[internal] start
trackTimeEnd failed! Can not find the track time asset-db:worker-startup-database[assets] start
asset-db is ready!
Check and complete build options {
  name: 'sanguo',
  platform: 'wechatgame',
  debug: false,
  mainBundleCompressionType: 'subpackage',
  packages: {
    wechatgame: { appid: 'wxea588bc5fcf49e94', orientation: 'portrait' }
  },
  outputName: 'wechatgame',
  taskName: 'wechatgame',
  buildMode: 'normal'
}
start preview settings manager
2026-12-1 13:47:53 - debug: =================================== build Task (wechatgame) Start ================================

2026-12-1 13:47:53 - debug: Start build task, options:
{"name":"sanguo","platform":"wechatgame","debug":false,"mainBundleCompressionType":"subpackage","packages":{"wechatgame":{"appid":"wxea588bc5fcf49e94","orientation":"portrait","buildOpenDataContextTemplate":"","separateEngine":false,"highPerformanceMode":false}},"outputName":"wechatgame","taskName":"wechatgame","buildMode":"normal","server":"","engineModulesConfigKey":"defaultConfig","buildPath":"project://build","mangleProperties":false,"md5Cache":false,"skipCompressTexture":false,"sourceMaps":false,"overwriteProjectSettings":{"macroConfig":{"cleanupImageCache":"on"},"includeModules":{"physics":"inherit-project-setting","physics-2d":"inherit-project-setting","gfx-webgl2":"off"}},"nativeCodeBundleMode":"wasm","polyfills":{"asyncFunctions":false},"experimentalEraseModules":false,"startSceneAssetBundle":false,"bundleConfigs":[],"inlineEnum":true,"useBuiltinServer":false,"md5CacheOptions":{"excludes":[],"includes":[],"replaceOnly":[],"handleTemplateMd5Link":true},"mainBundleIsRemote":false,"useSplashScreen":true,"bundleCommonChunk":false,"packAutoAtlas":true,"startScene":"417b1139-b32d-4f35-8662-74ec1e15096d","scenes":[{"url":"db://assets/scene/boot.scene","uuid":"417b1139-b32d-4f35-8662-74ec1e15096d"}],"wasmCompressionMode":false,"binGroupConfig":{"threshold":16,"enable":false},"logDest":"project://temp/builder/log/wechatgame2026-12-1 13-47.log"}

2026-12-1 13:47:53 - debug: Build with Cocos Creator 3.8.8

2026-12-1 13:47:53 - debug: wechatgame:(onBeforeBuild) start..., progress: 0%

2026-12-1 13:47:53 - debug: // ---- build task wechatgame：onBeforeBuild ----

2026-12-1 13:47:53 - debug: // ---- build task wechatgame：onBeforeBuild ---- (-1ms)

2026-12-1 13:47:53 - debug: wechatgame:(onBeforeBuild) in -1 ms ✓, progress: 2%

2026-12-1 13:47:53 - debug: cocos-service:(onBeforeBuild) start..., progress: 2%

2026-12-1 13:47:53 - debug: // ---- build task cocos-service：onBeforeBuild ----

2026-12-1 13:47:53 - debug: // ---- build task cocos-service：onBeforeBuild ---- (4ms)

2026-12-1 13:47:53 - debug: cocos-service:(onBeforeBuild) in 4 ms ✓, progress: 4%

2026-12-1 13:47:53 - debug: scene:(onBeforeBuild) start..., progress: 4%

2026-12-1 13:47:53 - debug: // ---- build task scene：onBeforeBuild ----

2026-12-1 13:47:53 - debug: // ---- build task scene：onBeforeBuild ---- (-1ms)

2026-12-1 13:47:53 - debug: scene:(onBeforeBuild) in -1 ms ✓, progress: 5%

2026-12-1 13:47:53 - debug: runtime-bridge:(onBeforeBuild) start..., progress: 5%

2026-12-1 13:47:53 - debug: // ---- build task runtime-bridge：onBeforeBuild ----

2026-12-1 13:47:53 - debug: // ---- build task runtime-bridge：onBeforeBuild ---- (107ms)

2026-12-1 13:47:53 - debug: runtime-bridge:(onBeforeBuild) in 107 ms ✓, progress: 7%

2026-12-1 13:47:53 - debug: Start lock asset db..., progress: 7%

2026-12-1 13:47:53 - log: Asset DB is paused with build!

2026-12-1 13:47:53 - debug: Query all assets info in project

2026-12-1 13:47:53 - debug: init custom config: keepNodeUuid: false, useCache: true

2026-12-1 13:47:53 - debug: wechatgame:(onAfterInit) start..., progress: 7%

2026-12-1 13:47:53 - debug: // ---- build task wechatgame：onAfterInit ----

2026-12-1 13:47:53 - debug: wechatgame:(onAfterInit) in 0 ms ✓, progress: 9%

2026-12-1 13:47:53 - debug: cocos-service:(onAfterInit) start..., progress: 9%

2026-12-1 13:47:53 - debug: // ---- build task cocos-service：onAfterInit ----

2026-12-1 13:47:53 - debug: // ---- build task cocos-service：onAfterInit ---- (1ms)

2026-12-1 13:47:53 - debug: cocos-service:(onAfterInit) in 1 ms ✓, progress: 11%

2026-12-1 13:47:53 - debug: Skip compress image, progress: 0%

2026-12-1 13:47:53 - debug: wechatgame:(onBeforeBundleInit) start..., progress: 11%

2026-12-1 13:47:53 - debug: wechatgame:(onBeforeBundleInit) start..., progress: 0%

2026-12-1 13:47:53 - debug: // ---- build task wechatgame：onBeforeBundleInit ----

2026-12-1 13:47:53 - debug: // ---- build task wechatgame：onBeforeBundleInit ---- (-1ms)

2026-12-1 13:47:53 - debug: wechatgame:(onBeforeBundleInit) in -1 ms ✓, progress: 11%

2026-12-1 13:47:53 - debug: wechatgame:(onBeforeBundleInit) in -1 ms ✓, progress: 7%

2026-12-1 13:47:53 - debug: adsense-h5g-plugin:(onBeforeBundleInit) start..., progress: 11%

2026-12-1 13:47:53 - debug: adsense-h5g-plugin:(onBeforeBundleInit) start..., progress: 7%

2026-12-1 13:47:53 - debug: // ---- build task adsense-h5g-plugin：onBeforeBundleInit ----

2026-12-1 13:47:53 - debug: [adsense-h5g-plugin] remove script success

2026-12-1 13:47:53 - debug: // ---- build task adsense-h5g-plugin：onBeforeBundleInit ---- (2ms)

2026-12-1 13:47:53 - debug: adsense-h5g-plugin:(onBeforeBundleInit) in 2 ms ✓, progress: 11%

2026-12-1 13:47:53 - debug: adsense-h5g-plugin:(onBeforeBundleInit) in 2 ms ✓, progress: 13%

2026-12-1 13:47:53 - debug: Init all bundles start..., progress: 11%

2026-12-1 13:47:53 - debug: Init all bundles start..., progress: 13%

2026-12-1 13:47:53 - debug: Num of bundles: 11..., progress: 11%

2026-12-1 13:47:53 - debug: Num of bundles: 11..., progress: 13%

2026-12-1 13:47:53 - debug: 查询 Asset Bundle start, progress: 11%

2026-12-1 13:47:53 - debug: // ---- build task 查询 Asset Bundle ----

2026-12-1 13:47:53 - debug: Init bundle root assets start..., progress: 11%

2026-12-1 13:47:53 - debug: Init bundle root assets start..., progress: 13%

2026-12-1 13:47:53 - debug: Query preload assets/scripts from cc.config.json: 60f7195c-ec2a-45eb-ba94-8955f60e81d0,1c02ae6f-4492-4915-b8f8-7492a3b1e4cd,810e96e4-e456-4468-9b59-f4e8f39732c0,efe8e2a3-eace-427b-b4f1-cb8a937ec77d,e9aa9a3e-5b2b-4ac7-a2c7-073de2b2b24f,8bbdbcdd-5cd4-4100-b6d5-b7c9625b6107,50f4348b-c883-4e2f-8f11-ce233b859fa1,fda095cb-831d-4601-ad94-846013963de8,f92806d7-1768-443f-afe8-12bcde84d0f0,dd3a144d-ab7f-41f0-82b8-2e43a090d496,f0416e68-0200-4b77-a926-4f9d16e494da,970b0598-bcb0-4714-91fb-2e81440dccd8,bcd64cc6-2dd9-43f6-abbe-66318d332032,d930590d-bb92-4cc8-8bd1-23cd027f9edf,a3cd009f-0ab0-420d-9278-b9fdab939bbc,6a2d0734-bd9e-4ddf-946e-caa52498cb75,c27215d8-6835-4b68-bfbb-bdeac6100c04,b5d6115f-0370-4d7c-aad3-c194cc71cf98,ff9b0199-ce04-4cfe-86cc-6c719f08d6e4,de1c2107-70c8-4021-8459-6399f24d01c6,cbf30902-517f-40dc-af90-a550bac27cf1,5c601d96-e4c7-4698-991b-7ee674b11079

2026-12-1 13:47:53 - debug:   Number of all scenes: 1

2026-12-1 13:47:53 - debug:   Number of all scripts: 55

2026-12-1 13:47:53 - debug:   Number of other assets: 661

2026-12-1 13:47:53 - debug: Init bundle root assets success..., progress: 11%

2026-12-1 13:47:53 - debug: Init bundle root assets success..., progress: 13%

2026-12-1 13:47:53 - debug: reload all scripts.

2026-12-1 13:47:53 - log: creating executor ...

2026-12-1 13:47:53 - debug: [[Executor]] reload before lock

[[Facet.reload]], before lock, count: 2
[[Facet.reload]], after lock, count: 2
[[Facet.reload]], before unlock, count: 2
[[Facet.reload]], after unlock, count: 2
auto refresh because script compiled or scene changed
2026-12-1 13:47:54 - debug: Set detail map pack:///resolution-detail-map.json: {}

2026-12-1 13:47:54 - groupCollapsed: Invalidate all modules

Warn: [Assets] 'BaseNode' is deprecated since v3.7.0, please use 'Node' instead.
    at console.warn (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\node_modules\@sentry\core\src\utils-hoist\instrument\console.ts:40:14)
    at NewConsole.warn (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\builtin\asset-db\dist\worker\console.ccc:1:1637)
    at warn (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\resources\3d\engine\bin\.cache\dev\editor\bundled\index.js:162864:12)
    at warnID (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\resources\3d\engine\bin\.cache\dev\editor\bundled\index.js:163052:5)
    at _checkObsoleteByName (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\resources\3d\engine\bin\.cache\dev\editor\bundled\index.js:168465:7)
    at __checkObsolete__ (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\resources\3d\engine\bin\.cache\dev\editor\bundled\index.js:168484:7)
    at Object.execute (file:///E:/youxiworkspace/game-sg-2c/app/temp/programming/packer-driver/targets/editor/chunks/51/51017c8fb8309e51d06327d4c8a8fe47ec5bd2fc.js:66:7)
    at doExec (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\node_modules\@editor\lib-programming\static\executor\systemjs-bridge\out\index.js:517:30)
    at postOrderExec (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\node_modules\@editor\lib-programming\static\executor\systemjs-bridge\out\index.js:508:21)
    at C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\node_modules\@editor\lib-programming\static\executor\systemjs-bridge\out\index.js:440:12
    at file:///E:/youxiworkspace/game-sg-2c/app/temp/programming/packer-driver/targets/editor/chunks/6d/cce:/internal/x/prerequisite-imports:8:13
    at Object.execute (file:///E:/youxiworkspace/game-sg-2c/app/temp/programming/packer-driver/targets/editor/chunks/6d/cce:/internal/x/prerequisite-imports:4:1)
    at Executor._importPrerequisiteModules (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\node_modules\@editor\lib-programming\src\executor\index.ts:358:13)
    at Executor.reload (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\node_modules\@editor\lib-programming\src\executor\index.ts:235:13)
    at C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\builtin\builder\dist\worker\builder\asset-handler\script\load-script.ccc:1:2605
    at C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\builtin\builder\dist\worker\builder\asset-handler\script\load-script.ccc:1:1309
    at GlobalEnv.processQueue (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\builtin\builder\dist\worker\builder\asset-handler\script\load-script.ccc:1:1706)
    at GlobalEnv.record (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\builtin\builder\dist\worker\builder\asset-handler\script\load-script.ccc:1:1477)
    at loadScript (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\builtin\builder\dist\worker\builder\asset-handler\script\load-script.ccc:1:1858)
    at BundleManager.loadScript (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\builtin\builder\dist\worker\builder\asset-handler\bundle\index.ccc:1:3083)
    at BundleManager.initAsset (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\builtin\builder\dist\worker\builder\asset-handler\bundle\index.ccc:1:4524)
    at BuildTask.handle (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\builtin\builder\dist\worker\builder\tasks\data-task\asset.ccc:1:43)
    at BuildTask.runBuildTask (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\builtin\builder\dist\worker\builder\index.ccc:1:13628)
    at BuildTask.run (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\builtin\builder\dist\worker\builder\index.ccc:1:4127)
    at build (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\builtin\builder\dist\worker\index.ccc:1:4763)
    at Ipc.<anonymous> (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\builtin\builder\dist\worker\msg-util.ccc:1:210)
2026-12-1 13:47:54 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\93\93ba276ea7b26ffcdc433fab14afc1ed6f05647b.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\93\93ba276ea7b26ffcdc433fab14afc1ed6f05647b.js is not in module cache!

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/base" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/gfx-webgl" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/gfx-webgl2" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/gfx-empty" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/gfx-webgpu" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/3d" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/animation" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/skeletal-animation" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/2d" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/sorting" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/rich-text" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/mask" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/graphics" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/ui-skew" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/ui" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/affine-transform" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/sorting-2d" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/particle" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/particle-2d" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/physics-framework" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/physics-cannon" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/physics-physx" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/physics-ammo" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/physics-builtin" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/physics-2d-framework" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/physics-2d-box2d-jsb" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/physics-2d-box2d" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/physics-2d-builtin" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/physics-2d-box2d-wasm" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/intersection-2d" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/primitive" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/profiler" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/geometry-renderer" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/audio" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/video" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/xr" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/light-probe" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/terrain" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/webview" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/tween" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/tiled-map" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/vendor-google" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/spine" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/dragon-bones" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/custom-pipeline" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/custom-pipeline-post-process" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/legacy-pipeline" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/base" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/gfx-webgl" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/gfx-webgl2" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/gfx-empty" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/gfx-webgpu" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/3d" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/animation" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/skeletal-animation" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/2d" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/sorting" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/rich-text" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/mask" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/graphics" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/ui-skew" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/ui" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/affine-transform" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/sorting-2d" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/particle" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/particle-2d" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/physics-framework" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/physics-cannon" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/physics-physx" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/physics-ammo" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/physics-builtin" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/physics-2d-framework" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/physics-2d-box2d" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/physics-2d-builtin" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/physics-2d-box2d-wasm" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/intersection-2d" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/primitive" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/profiler" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/geometry-renderer" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/audio" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/video" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/xr" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/light-probe" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/terrain" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/webview" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/tween" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/tiled-map" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/spine" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/dragon-bones" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/custom-pipeline" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/custom-pipeline-post-process" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/legacy-pipeline" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/vendor-google" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "cce:/internal/x/cc-fu/physics-2d-box2d-jsb" loaded.

2026-12-1 13:47:54 - debug: [[Executor]] Module "pack:///chunks/93/93ba276ea7b26ffcdc433fab14afc1ed6f05647b.js" loaded.

2026-12-1 13:47:54 - debug: Invalidating 'pack:///chunks/93/93ba276ea7b26ffcdc433fab14afc1ed6f05647b.js'

2026-12-1 13:47:54 - groupEnd: Invalidate all modules

2026-12-1 13:47:54 - groupCollapsed: Imports all modules

2026-12-1 13:47:54 - debug: [[Executor]] Module "pack:///chunks/93/93ba276ea7b26ffcdc433fab14afc1ed6f05647b.js" loaded.

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\6d\6d8fd2b0177941b032ddc0733af48a561fb60657.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\6d\6d8fd2b0177941b032ddc0733af48a561fb60657.js is not in module cache!

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/6d/6d8fd2b0177941b032ddc0733af48a561fb60657.js" loaded.

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\50\50ec684ab28702df18cf262b25c26ec6d899c3a5.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\50\50ec684ab28702df18cf262b25c26ec6d899c3a5.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\6a\6a5019a719a9014c047e67aa1cf34453ab8392ce.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\6a\6a5019a719a9014c047e67aa1cf34453ab8392ce.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\e2\e2831fde95d58c09916d0f882742b7597544b8d1.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\e2\e2831fde95d58c09916d0f882742b7597544b8d1.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\b1\b18130d786bcadd1d0cb653401afdf2ede79b799.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\b1\b18130d786bcadd1d0cb653401afdf2ede79b799.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\fd\fd74c742a972dbbcd3691d204a338b19a4515b62.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\fd\fd74c742a972dbbcd3691d204a338b19a4515b62.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\7d\7dd5f1b51da4ae6cb44c6f9d41d8fc719b109223.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\7d\7dd5f1b51da4ae6cb44c6f9d41d8fc719b109223.js is not in module cache!

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/6a/6a5019a719a9014c047e67aa1cf34453ab8392ce.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "cce:/internal/x/engine-export-to-editor/cc/editor/populate-internal-constants" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/7d/7dd5f1b51da4ae6cb44c6f9d41d8fc719b109223.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "cce:/internal/x/engine-export-to-editor/cc/editor/populate-internal-constants" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Register BuiltinPipelineSettings

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/e2/e2831fde95d58c09916d0f882742b7597544b8d1.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/fd/fd74c742a972dbbcd3691d204a338b19a4515b62.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Register BuiltinPipelinePassBuilder

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/b1/b18130d786bcadd1d0cb653401afdf2ede79b799.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Register BuiltinDepthOfFieldPass

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/50/50ec684ab28702df18cf262b25c26ec6d899c3a5.js" loaded.

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\62\621a159ce4a7bac550092546e00c97e12458f12b.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\62\621a159ce4a7bac550092546e00c97e12458f12b.js is not in module cache!

2026-12-1 13:47:55 - debug: [[Executor]] Register DebugViewRuntimeControl

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/62/621a159ce4a7bac550092546e00c97e12458f12b.js" loaded.

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\51\51017c8fb8309e51d06327d4c8a8fe47ec5bd2fc.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\51\51017c8fb8309e51d06327d4c8a8fe47ec5bd2fc.js is not in module cache!

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/51/51017c8fb8309e51d06327d4c8a8fe47ec5bd2fc.js" loaded.

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\79\7990a3795fd7465ecf1440afd6bb507e9cacaf98.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\79\7990a3795fd7465ecf1440afd6bb507e9cacaf98.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\3e\3ead8f8cde8ec223f84f6ed35a09c26bd5465c4d.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\3e\3ead8f8cde8ec223f84f6ed35a09c26bd5465c4d.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\61\610b2dc3087e1149babbc5c208ec268e90894878.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\61\610b2dc3087e1149babbc5c208ec268e90894878.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\54\540be8bfda76f59a0f1d1035b30b95141cf4d081.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\54\540be8bfda76f59a0f1d1035b30b95141cf4d081.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\c8\c844b0945ba3541566fe780a3ef8954a41fac1e6.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\c8\c844b0945ba3541566fe780a3ef8954a41fac1e6.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\d7\d70b1d6b1797b169c7b900819a2a7d500d66d033.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\d7\d70b1d6b1797b169c7b900819a2a7d500d66d033.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\53\5395040ebc048cf7a1e1694d4072401f34379b96.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\53\5395040ebc048cf7a1e1694d4072401f34379b96.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\7e\7e4d3d9389922fcb2a6da0fb9481459793b4d953.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\7e\7e4d3d9389922fcb2a6da0fb9481459793b4d953.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\b7\b78f4fe3a9d7077969c0e9e0467d95a895124564.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\b7\b78f4fe3a9d7077969c0e9e0467d95a895124564.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\d7\d7e8d8f3a1a0cf41e886655718d4ce2eb7c66632.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\d7\d7e8d8f3a1a0cf41e886655718d4ce2eb7c66632.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\e5\e53edfd8cde2cff58612d94531e29565dbdbdfe4.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\e5\e53edfd8cde2cff58612d94531e29565dbdbdfe4.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\90\90d15ca4c54f30c3a70839c5656ae764e4dc94e3.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\90\90d15ca4c54f30c3a70839c5656ae764e4dc94e3.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\f1\f14a1b14d94526b1df248e8085632f6e8e0cd166.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\f1\f14a1b14d94526b1df248e8085632f6e8e0cd166.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\c2\c23c0d372c25b0340cd4b98e442273ec85c1f5f4.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\c2\c23c0d372c25b0340cd4b98e442273ec85c1f5f4.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\9b\9bc3e6762b05170a932d992998e0995d46e96fb7.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\9b\9bc3e6762b05170a932d992998e0995d46e96fb7.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\d4\d4dbbd7a1442a265da31d72d8b446c45e5619cb4.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\d4\d4dbbd7a1442a265da31d72d8b446c45e5619cb4.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\2f\2f592184008bef4a1616f488bdd369ba7c950983.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\2f\2f592184008bef4a1616f488bdd369ba7c950983.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\12\129f4d92461cccf8e2e0938d3183c350b988baa4.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\12\129f4d92461cccf8e2e0938d3183c350b988baa4.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\cb\cba9d0422facafef926b848187696d333f71317d.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\cb\cba9d0422facafef926b848187696d333f71317d.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\04\04d34c4e6cb0c711d9c8f284491fd45cbd9f6ccf.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\04\04d34c4e6cb0c711d9c8f284491fd45cbd9f6ccf.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\93\93e2df3eaf9f852aca5b34f6e668591dd3a9a40b.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\93\93e2df3eaf9f852aca5b34f6e668591dd3a9a40b.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\05\057b2b35d4864af01e85cb7d1da2998eddf79648.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\05\057b2b35d4864af01e85cb7d1da2998eddf79648.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\b7\b78bcf43e5fddeffa8743ef2819a25270aa27ef3.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\b7\b78bcf43e5fddeffa8743ef2819a25270aa27ef3.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\9e\9ecf30643063e99ba51790236190debdd8df41db.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\9e\9ecf30643063e99ba51790236190debdd8df41db.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\da\da647a1d0f41a24d82472990cc231b6c9f24e8ff.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\da\da647a1d0f41a24d82472990cc231b6c9f24e8ff.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\c6\c66c48bc24b433da4d767f54515b7248153792af.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\c6\c66c48bc24b433da4d767f54515b7248153792af.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\23\23990d10b6bf2fc2e3df801d3e93e8a02269a8ef.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\23\23990d10b6bf2fc2e3df801d3e93e8a02269a8ef.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\c4\c4e9309938f4bc5ef7c3fdacf357372303717b89.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\c4\c4e9309938f4bc5ef7c3fdacf357372303717b89.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\be\be5e99ac180f517e8e5158ff6312a2ab2253dfca.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\be\be5e99ac180f517e8e5158ff6312a2ab2253dfca.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\10\106f19f5e99b5c88f0744918415352292cd93560.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\10\106f19f5e99b5c88f0744918415352292cd93560.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\4b\4b83ac92df1a08e8c5d6b4b732b9876b26c23c66.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\4b\4b83ac92df1a08e8c5d6b4b732b9876b26c23c66.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\3f\3fd752ceedc50b09262964b39f2eb5597e108a64.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\3f\3fd752ceedc50b09262964b39f2eb5597e108a64.js is not in module cache!

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\b4\b4caa2b941f1e2ef1b8700ab211de5b59537d02f.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\b4\b4caa2b941f1e2ef1b8700ab211de5b59537d02f.js is not in module cache!

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/61/610b2dc3087e1149babbc5c208ec268e90894878.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/54/540be8bfda76f59a0f1d1035b30b95141cf4d081.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/9e/9ecf30643063e99ba51790236190debdd8df41db.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/f1/f14a1b14d94526b1df248e8085632f6e8e0cd166.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/d7/d70b1d6b1797b169c7b900819a2a7d500d66d033.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/90/90d15ca4c54f30c3a70839c5656ae764e4dc94e3.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/c8/c844b0945ba3541566fe780a3ef8954a41fac1e6.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/53/5395040ebc048cf7a1e1694d4072401f34379b96.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/da/da647a1d0f41a24d82472990cc231b6c9f24e8ff.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/9b/9bc3e6762b05170a932d992998e0995d46e96fb7.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/b4/b4caa2b941f1e2ef1b8700ab211de5b59537d02f.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/23/23990d10b6bf2fc2e3df801d3e93e8a02269a8ef.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/c4/c4e9309938f4bc5ef7c3fdacf357372303717b89.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/c6/c66c48bc24b433da4d767f54515b7248153792af.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/c2/c23c0d372c25b0340cd4b98e442273ec85c1f5f4.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/7e/7e4d3d9389922fcb2a6da0fb9481459793b4d953.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/10/106f19f5e99b5c88f0744918415352292cd93560.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/2f/2f592184008bef4a1616f488bdd369ba7c950983.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/be/be5e99ac180f517e8e5158ff6312a2ab2253dfca.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/12/129f4d92461cccf8e2e0938d3183c350b988baa4.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/d4/d4dbbd7a1442a265da31d72d8b446c45e5619cb4.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/b7/b78bcf43e5fddeffa8743ef2819a25270aa27ef3.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/cb/cba9d0422facafef926b848187696d333f71317d.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/b7/b78f4fe3a9d7077969c0e9e0467d95a895124564.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/93/93e2df3eaf9f852aca5b34f6e668591dd3a9a40b.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/04/04d34c4e6cb0c711d9c8f284491fd45cbd9f6ccf.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/d7/d7e8d8f3a1a0cf41e886655718d4ce2eb7c66632.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/4b/4b83ac92df1a08e8c5d6b4b732b9876b26c23c66.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/3f/3fd752ceedc50b09262964b39f2eb5597e108a64.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/05/057b2b35d4864af01e85cb7d1da2998eddf79648.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/e5/e53edfd8cde2cff58612d94531e29565dbdbdfe4.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/3e/3ead8f8cde8ec223f84f6ed35a09c26bd5465c4d.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Register Boot

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/79/7990a3795fd7465ecf1440afd6bb507e9cacaf98.js" loaded.

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\76\76fe3c9aa0c8dd77e197ab0cf306befd6dee0729.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\76\76fe3c9aa0c8dd77e197ab0cf306befd6dee0729.js is not in module cache!

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/76/76fe3c9aa0c8dd77e197ab0cf306befd6dee0729.js" loaded.

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\ef\efec4f3cd1e6e64444ffea8c0c4c7176d5518138.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\ef\efec4f3cd1e6e64444ffea8c0c4c7176d5518138.js is not in module cache!

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/ef/efec4f3cd1e6e64444ffea8c0c4c7176d5518138.js" loaded.

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\55\554dcf5569f204cf5b71c3c8c837368ef1dc2503.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\55\554dcf5569f204cf5b71c3c8c837368ef1dc2503.js is not in module cache!

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/55/554dcf5569f204cf5b71c3c8c837368ef1dc2503.js" loaded.

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\92\928f42041003bf06051cccab3da622fccea243ad.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\92\928f42041003bf06051cccab3da622fccea243ad.js is not in module cache!

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/92/928f42041003bf06051cccab3da622fccea243ad.js" loaded.

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\96\96551987b03d53a4d2b943576ade98863bef949e.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\96\96551987b03d53a4d2b943576ade98863bef949e.js is not in module cache!

2026-12-1 13:47:55 - debug: [[Executor]] Register PerfFrameProbe

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/96/96551987b03d53a4d2b943576ade98863bef949e.js" loaded.

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\96\960a18897fd1144fa53d46854dc92576b7c12c5a.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\96\960a18897fd1144fa53d46854dc92576b7c12c5a.js is not in module cache!

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/96/960a18897fd1144fa53d46854dc92576b7c12c5a.js" loaded.

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\b3\b3bbd4485cfc189fba92a307a44ca4856fd15ad9.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\b3\b3bbd4485cfc189fba92a307a44ca4856fd15ad9.js is not in module cache!

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/b3/b3bbd4485cfc189fba92a307a44ca4856fd15ad9.js" loaded.

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\3d\3ddfabd0867b67733b04a8952576815e802ca2b2.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\3d\3ddfabd0867b67733b04a8952576815e802ca2b2.js is not in module cache!

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/3d/3ddfabd0867b67733b04a8952576815e802ca2b2.js" loaded.

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\f7\f7893ebc38bc4d28cf528c617d6f07ad013a76f9.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\f7\f7893ebc38bc4d28cf528c617d6f07ad013a76f9.js is not in module cache!

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/f7/f7893ebc38bc4d28cf528c617d6f07ad013a76f9.js" loaded.

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\6f\6fc90ff4aceb916d8ab0f26b1a81e26aed611b16.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\6f\6fc90ff4aceb916d8ab0f26b1a81e26aed611b16.js is not in module cache!

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/6f/6fc90ff4aceb916d8ab0f26b1a81e26aed611b16.js" loaded.

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\41\41a42d972118791686ec340080617c882ed4376a.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\41\41a42d972118791686ec340080617c882ed4376a.js is not in module cache!

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/41/41a42d972118791686ec340080617c882ed4376a.js" loaded.

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\dc\dc79e16bf3a955d568195f2af41a63a7248f8a1f.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\dc\dc79e16bf3a955d568195f2af41a63a7248f8a1f.js is not in module cache!

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/dc/dc79e16bf3a955d568195f2af41a63a7248f8a1f.js" loaded.

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\59\59076c9514c8efb723e3ace8dd8d910d1f3057c6.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\59\59076c9514c8efb723e3ace8dd8d910d1f3057c6.js is not in module cache!

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/59/59076c9514c8efb723e3ace8dd8d910d1f3057c6.js" loaded.

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\4b\4bfdb7dabde8665c8673aa5bc105da1d7f4eab36.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\4b\4bfdb7dabde8665c8673aa5bc105da1d7f4eab36.js is not in module cache!

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/4b/4bfdb7dabde8665c8673aa5bc105da1d7f4eab36.js" loaded.

2026-12-1 13:47:55 - debug: E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\b4\b4ec042ec6fae86a401c24adbadab281ea7daba7.js resolved to E:\youxiworkspace\game-sg-2c\app\temp\programming\packer-driver\targets\editor\chunks\b4\b4ec042ec6fae86a401c24adbadab281ea7daba7.js is not in module cache!

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/b4/b4ec042ec6fae86a401c24adbadab281ea7daba7.js" loaded.

2026-12-1 13:47:55 - debug: [[Executor]] Module "pack:///chunks/6d/6d8fd2b0177941b032ddc0733af48a561fb60657.js" loaded.

2026-12-1 13:47:55 - groupEnd: Imports all modules

2026-12-1 13:47:55 - debug: [[Executor]] after unlock

2026-12-1 13:47:55 - debug: Incremental keys: regeneratorRuntime,b2jsb

2026-12-1 13:47:55 - debug: Init bundle share assets start..., progress: 11%

2026-12-1 13:47:55 - debug: Init bundle share assets start..., progress: 13%

2026-12-1 13:47:55 - debug: Init bundle share assets success..., progress: 11%

2026-12-1 13:47:55 - debug: Init bundle share assets success..., progress: 13%

2026-12-1 13:47:55 - debug: handle json group in bundle internal

2026-12-1 13:47:55 - debug: handle json group in bundle resources

2026-12-1 13:47:55 - debug: handle json group in bundle main

2026-12-1 13:47:55 - debug: handle json group in bundle audio

2026-12-1 13:47:55 - debug: handle json group in bundle common

2026-12-1 13:47:55 - debug: handle json group in bundle preload

2026-12-1 13:47:55 - debug: handle json group in bundle role

2026-12-1 13:47:55 - debug: handle json group in bundle skill

2026-12-1 13:47:55 - debug: handle json group in bundle spine-demo

2026-12-1 13:47:55 - debug: handle json group in bundle stage

2026-12-1 13:47:55 - debug: handle json group in bundle ui

2026-12-1 13:47:55 - debug: handle json group in bundle common success

2026-12-1 13:47:55 - debug: handle json group in bundle preload success

2026-12-1 13:47:55 - debug: handle json group in bundle stage success

2026-12-1 13:47:55 - debug: init image compress task 0 in bundle common

2026-12-1 13:47:55 - debug: init image compress task 0 in bundle preload

2026-12-1 13:47:55 - debug: init image compress task 0 in bundle stage

2026-12-1 13:47:55 - debug: handle json group in bundle main success

2026-12-1 13:47:55 - debug: handle json group in bundle skill success

2026-12-1 13:47:55 - debug: init image compress task 0 in bundle main

2026-12-1 13:47:55 - debug: init image compress task 0 in bundle skill

2026-12-1 13:47:55 - debug: handle json group in bundle resources success

2026-12-1 13:47:55 - debug: init image compress task 0 in bundle resources

2026-12-1 13:47:55 - debug: handle json group in bundle audio success

2026-12-1 13:47:55 - debug: init image compress task 0 in bundle audio

2026-12-1 13:47:55 - debug: handle json group in bundle ui success

2026-12-1 13:47:55 - debug: init image compress task 0 in bundle ui

2026-12-1 13:47:55 - debug: handle json group in bundle internal success

2026-12-1 13:47:55 - debug: init image compress task 0 in bundle internal

2026-12-1 13:47:55 - debug: handle json group in bundle role success

2026-12-1 13:47:55 - debug: init image compress task 0 in bundle role

2026-12-1 13:47:55 - debug: handle json group in bundle spine-demo success

2026-12-1 13:47:55 - debug: init image compress task 0 in bundle spine-demo

2026-12-1 13:47:55 - debug: // ---- build task 查询 Asset Bundle ---- (1883ms)

2026-12-1 13:47:55 - log: run build task 查询 Asset Bundle success in 1 s√, progress: 16%

2026-12-1 13:47:55 - debug: [Build Memory track]: 查询 Asset Bundle start:263.65MB, end 295.47MB, increase: 31.82MB

2026-12-1 13:47:55 - debug: 查询 Asset Bundle start, progress: 16%

2026-12-1 13:47:55 - debug: // ---- build task 查询 Asset Bundle ----

2026-12-1 13:47:55 - debug: // ---- build task 查询 Asset Bundle ---- (1ms)

2026-12-1 13:47:55 - log: run build task 查询 Asset Bundle success in 1 ms√, progress: 21%

2026-12-1 13:47:55 - debug: [Build Memory track]: 查询 Asset Bundle start:295.51MB, end 295.70MB, increase: 198.01KB

2026-12-1 13:47:55 - debug: 打包脚本 start, progress: 21%

2026-12-1 13:47:55 - debug: // ---- build task 打包脚本 ----

2026-12-1 13:47:56 - log: [buildPolyfillsCommand]enter sub process 12972, 9229, see: chrome://inspect/#devices



2026-12-1 13:47:59 - debug: execute-script-end with buildPolyfillsCommand 3878ms

2026-12-1 13:47:59 - debug: Generate systemJs..., progress: 21%

2026-12-1 13:48:04 - debug: execute-script-end with buildSystemJsCommand 5439ms

2026-12-1 13:48:04 - debug: 构建项目脚本 start..., progress: 21%

2026-12-1 13:48:04 - debug: 构建项目脚本 start..., progress: 13%

2026-12-1 13:48:14 - log: [buildScriptCommand]Number of non-entry chunks: 11



2026-12-1 13:48:14 - debug: execute-script-end with buildScriptCommand 9857ms

2026-12-1 13:48:14 - debug: Copy externalScripts success!

2026-12-1 13:48:14 - debug: 构建项目脚本 in (9910 ms) √, progress: 21%

2026-12-1 13:48:14 - debug: 构建项目脚本 in (9910 ms) √, progress: 13%

2026-12-1 13:48:14 - debug: 构建引擎脚本 start..., progress: 21%

2026-12-1 13:48:14 - debug: mangleProperties is enabled, found engine-mangle-config.json, use it

2026-12-1 13:48:15 - debug: Use cache engine: {link(C:\Users\叶\AppData\Local\Temp\CocosCreator\3.8.8\builder\engine\7c28445c64f81351e80dbdf25f1d14dc)}

2026-12-1 13:48:15 - debug: Use cache, md5String: debug=false,
sourceMaps=false,
includeModules=["2d",
"affine-transform",
"animation",
"audio",
"base",
"custom-pipeline",
"gfx-webgl",
"graphics",
"intersection-2d",
"mask",
"physics-2d-box2d",
"rich-text",
"spine-3.8",
"tween",
"ui",
"websocket",
"custom-pipeline-builtin-scripts"],
engineVersion="3.8.8",
platformType="WECHAT",
split=undefined,
nativeCodeBundleMode="wasm",
targets=undefined,
entry="C:\\ProgramData\\cocos\\editors\\Creator\\3.8.8\\resources\\resources\\3d\\engine",
noDeprecatedFeatures=undefined,
loose=true,
assetURLFormat="relative-from-out",
flags={"DEBUG":false,
"LOAD_BULLET_MANUALLY":false,
"LOAD_SPINE_MANUALLY":false},
preserveType=undefined,
wasmCompressionMode=false,
enableNamedRegisterForSystemJSModuleFormat=undefined,
mangleProperties=false,
inlineEnum=true,



2026-12-1 13:48:15 - debug: Use cache, options: {
  "entry": "C:\\ProgramData\\cocos\\editors\\Creator\\3.8.8\\resources\\resources\\3d\\engine",
  "debug": false,
  "mangleProperties": false,
  "inlineEnum": true,
  "sourceMaps": false,
  "includeModules": [
    "2d",
    "affine-transform",
    "animation",
    "audio",
    "base",
    "custom-pipeline",
    "gfx-webgl",
    "graphics",
    "intersection-2d",
    "mask",
    "physics-2d-box2d",
    "rich-text",
    "spine-3.8",
    "tween",
    "ui",
    "websocket",
    "custom-pipeline-builtin-scripts"
  ],
  "engineVersion": "3.8.8",
  "md5Map": [],
  "engineName": "cocos-js",
  "output": "E:\\youxiworkspace\\game-sg-2c\\app\\build\\wechatgame\\cocos-js",
  "platformType": "WECHAT",
  "useCache": true,
  "nativeCodeBundleMode": "wasm",
  "wasmCompressionMode": false,
  "assetURLFormat": "relative-from-out",
  "flags": {
    "DEBUG": false,
    "LOAD_BULLET_MANUALLY": false,
    "LOAD_SPINE_MANUALLY": false
  }
}


2026-12-1 13:48:15 - debug: 构建引擎脚本 in (591 ms) √, progress: 21%

2026-12-1 13:48:15 - debug: Copy plugin script ..., progress: 21%

2026-12-1 13:48:15 - debug: Generate import-map..., progress: 21%

2026-12-1 13:48:15 - debug: // ---- build task 打包脚本 ---- (19990ms)

2026-12-1 13:48:15 - log: run build task 打包脚本 success in 19 s√, progress: 26%

2026-12-1 13:48:15 - debug: [Build Memory track]: 打包脚本 start:295.89MB, end 266.72MB, increase: -29867.35KB

2026-12-1 13:48:15 - debug: Build Assets start, progress: 26%

2026-12-1 13:48:15 - debug: // ---- build task Build Assets ----

2026-12-1 13:48:15 - debug: Build bundles..., progress: 26%

2026-12-1 13:48:15 - debug: Pack Images start, progress: 26%

2026-12-1 13:48:15 - debug: Pack Images start, progress: 13%

2026-12-1 13:48:15 - debug: Number of pac assets: 1

2026-12-1 13:48:15 - debug: No pack results

2026-12-1 13:48:15 - debug: Compress image start..., progress: 26%

2026-12-1 13:48:15 - debug: Compress image start..., progress: 13%

2026-12-1 13:48:15 - group: Compress image...

2026-12-1 13:48:15 - debug: sort compress task {}

2026-12-1 13:48:15 - debug: Num of all image compress task 0, really: 0, configTasks: 0

2026-12-1 13:48:15 - debug: No image need to compress

2026-12-1 13:48:15 - groupEnd: Compress image...

2026-12-1 13:48:15 - debug: Compress image success..., progress: 26%

2026-12-1 13:48:15 - debug: Compress image success..., progress: 13%

2026-12-1 13:48:15 - debug: Output asset in bundles start, progress: 26%

2026-12-1 13:48:15 - debug: Output asset in bundles start, progress: 13%

2026-12-1 13:48:15 - debug: Handle all json groups in bundle internal

2026-12-1 13:48:15 - debug: handle json group

2026-12-1 13:48:15 - debug: Handle all json groups in bundle resources

2026-12-1 13:48:15 - debug: handle json group

2026-12-1 13:48:15 - debug: handle single json

2026-12-1 13:48:15 - debug: Handle all json groups in bundle main

2026-12-1 13:48:15 - debug: handle json group

2026-12-1 13:48:15 - debug: handle single json

2026-12-1 13:48:15 - debug: Handle all json groups in bundle audio

2026-12-1 13:48:15 - debug: handle json group

2026-12-1 13:48:15 - debug: handle single json

2026-12-1 13:48:15 - debug: Handle all json groups in bundle common

2026-12-1 13:48:15 - debug: handle json group

2026-12-1 13:48:15 - debug: handle single json

2026-12-1 13:48:15 - debug: Handle all json groups in bundle preload

2026-12-1 13:48:15 - debug: handle json group

2026-12-1 13:48:15 - debug: handle single json

2026-12-1 13:48:15 - debug: Handle all json groups in bundle role

2026-12-1 13:48:15 - debug: handle json group

2026-12-1 13:48:15 - debug: Handle all json groups in bundle skill

2026-12-1 13:48:15 - debug: handle json group

2026-12-1 13:48:15 - debug: Handle all json groups in bundle spine-demo

2026-12-1 13:48:15 - debug: handle json group

2026-12-1 13:48:15 - debug: Handle all json groups in bundle stage

2026-12-1 13:48:15 - debug: handle json group

2026-12-1 13:48:15 - debug: handle single json

2026-12-1 13:48:15 - debug: Handle all json groups in bundle ui

2026-12-1 13:48:15 - debug: handle json group

2026-12-1 13:48:16 - debug: handle single json

2026-12-1 13:48:16 - debug(3): handle single json

2026-12-1 13:48:16 - debug: Json group(05de040c9) compile success，json number: 6

2026-12-1 13:48:17 - debug: Json group(0dfe1b9d0) compile success，json number: 6

2026-12-1 13:48:17 - debug: Json group(0c8148d7f) compile success，json number: 6

2026-12-1 13:48:17 - debug: Json group(0ba503733) compile success，json number: 6

2026-12-1 13:48:17 - debug: Json group(0e7a008af) compile success，json number: 6

2026-12-1 13:48:17 - debug: handle single json

2026-12-1 13:48:19 - debug: Error: Exit process with code:null, signal:SIGTERM in task build-script
    at ChildProcess.<anonymous> (C:\ProgramData\cocos\editors\Creator\3.8.8\resources\app.asar\builtin\builder\dist\worker\worker-pools\sub-process-manager.ccc:1:2409)
    at ChildProcess.emit (node:events:519:28)
    at Process.ChildProcess._handle.onexit (node:internal/child_process:294:12)


2026-12-1 13:48:20 - debug: Output asset in bundles success, progress: 26%

2026-12-1 13:48:20 - debug: Output asset in bundles success, progress: 13%

2026-12-1 13:48:20 - debug: Output asset in bundles start, progress: 26%

2026-12-1 13:48:20 - debug: Output asset in bundles start, progress: 13%

2026-12-1 13:48:20 - debug: compress config of bundle internal...

2026-12-1 13:48:20 - debug: compress config of bundle internal success

2026-12-1 13:48:20 - debug: compress config of bundle resources...

2026-12-1 13:48:20 - debug: compress config of bundle resources success

2026-12-1 13:48:20 - debug: compress config of bundle main...

2026-12-1 13:48:20 - debug: compress config of bundle main success

2026-12-1 13:48:20 - debug: compress config of bundle audio...

2026-12-1 13:48:20 - debug: compress config of bundle audio success

2026-12-1 13:48:21 - debug: compress config of bundle common...

2026-12-1 13:48:21 - debug: compress config of bundle common success

2026-12-1 13:48:21 - debug: compress config of bundle preload...

2026-12-1 13:48:21 - debug: compress config of bundle preload success

2026-12-1 13:48:21 - debug: compress config of bundle role...

2026-12-1 13:48:21 - debug: compress config of bundle role success

2026-12-1 13:48:21 - debug: compress config of bundle skill...

2026-12-1 13:48:21 - debug: compress config of bundle skill success

2026-12-1 13:48:21 - debug: compress config of bundle spine-demo...

2026-12-1 13:48:21 - debug: compress config of bundle spine-demo success

2026-12-1 13:48:21 - debug: compress config of bundle stage...

2026-12-1 13:48:21 - debug: compress config of bundle stage success

2026-12-1 13:48:21 - debug: compress config of bundle ui...

2026-12-1 13:48:21 - debug: compress config of bundle ui success

2026-12-1 13:48:21 - debug: output config of bundle internal

2026-12-1 13:48:21 - debug: output config of bundle internal success

2026-12-1 13:48:21 - debug: output config of bundle resources

2026-12-1 13:48:21 - debug: output config of bundle resources success

2026-12-1 13:48:21 - debug: output config of bundle main

2026-12-1 13:48:21 - debug: output config of bundle main success

2026-12-1 13:48:21 - debug: output config of bundle audio

2026-12-1 13:48:21 - debug: output config of bundle audio success

2026-12-1 13:48:21 - debug: output config of bundle common

2026-12-1 13:48:21 - debug: output config of bundle common success

2026-12-1 13:48:21 - debug: output config of bundle preload

2026-12-1 13:48:21 - debug: output config of bundle preload success

2026-12-1 13:48:21 - debug: output config of bundle role

2026-12-1 13:48:21 - debug: output config of bundle role success

2026-12-1 13:48:21 - debug: output config of bundle skill

2026-12-1 13:48:21 - debug: output config of bundle skill success

2026-12-1 13:48:21 - debug: output config of bundle spine-demo

2026-12-1 13:48:21 - debug: output config of bundle spine-demo success

2026-12-1 13:48:21 - debug: output config of bundle stage

2026-12-1 13:48:21 - debug: output config of bundle stage success

2026-12-1 13:48:21 - debug: output config of bundle ui

2026-12-1 13:48:21 - debug: output config of bundle ui success

2026-12-1 13:48:21 - debug: Output asset in bundles success, progress: 26%

2026-12-1 13:48:21 - debug: Output asset in bundles success, progress: 13%

2026-12-1 13:48:21 - debug: // ---- build task Build Assets ---- (5557ms)

2026-12-1 13:48:21 - log: run build task Build Assets success in 5 s√, progress: 31%

2026-12-1 13:48:21 - debug: [Build Memory track]: Build Assets start:266.76MB, end 268.20MB, increase: 1.44MB

2026-12-1 13:48:21 - debug: wechatgame:(onAfterBundleBuildTask) start..., progress: 31%

2026-12-1 13:48:21 - debug: wechatgame:(onAfterBundleBuildTask) start..., progress: 13%

2026-12-1 13:48:21 - debug: // ---- build task wechatgame：onAfterBundleBuildTask ----

2026-12-1 13:48:21 - debug: // ---- build task wechatgame：onAfterBundleBuildTask ---- (71ms)

2026-12-1 13:48:21 - debug: wechatgame:(onAfterBundleBuildTask) in 71 ms ✓, progress: 31%

2026-12-1 13:48:21 - debug: wechatgame:(onAfterBundleBuildTask) in 71 ms ✓, progress: 20%

2026-12-1 13:48:21 - debug: wechatgame:(onAfterBuildAssets) start..., progress: 31%

2026-12-1 13:48:21 - debug: // ---- build task wechatgame：onAfterBuildAssets ----

2026-12-1 13:48:21 - debug: // ---- build task wechatgame：onAfterBuildAssets ---- (4ms)

2026-12-1 13:48:21 - debug: wechatgame:(onAfterBuildAssets) in 4 ms ✓, progress: 33%

2026-12-1 13:48:21 - debug: 整理部分构建选项内数据到 settings.json start, progress: 33%

2026-12-1 13:48:21 - debug: // ---- build task 整理部分构建选项内数据到 settings.json ----

2026-12-1 13:48:21 - debug: // ---- build task 整理部分构建选项内数据到 settings.json ---- (3ms)

2026-12-1 13:48:21 - log: run build task 整理部分构建选项内数据到 settings.json success in 3 ms√, progress: 34%

2026-12-1 13:48:21 - debug: [Build Memory track]: 整理部分构建选项内数据到 settings.json start:268.49MB, end 268.53MB, increase: 38.37KB

2026-12-1 13:48:21 - debug: 填充脚本数据到 settings.json start, progress: 34%

2026-12-1 13:48:21 - debug: // ---- build task 填充脚本数据到 settings.json ----

2026-12-1 13:48:21 - debug: // ---- build task 填充脚本数据到 settings.json ---- (3ms)

2026-12-1 13:48:21 - log: run build task 填充脚本数据到 settings.json success in 3 ms√, progress: 36%

2026-12-1 13:48:21 - debug: [Build Memory track]: 填充脚本数据到 settings.json start:268.57MB, end 268.60MB, increase: 33.29KB

2026-12-1 13:48:21 - debug: 整理部分构建选项内数据到 settings.json start, progress: 36%

2026-12-1 13:48:21 - debug: // ---- build task 整理部分构建选项内数据到 settings.json ----

2026-12-1 13:48:21 - debug: // ---- build task 整理部分构建选项内数据到 settings.json ---- (18ms)

2026-12-1 13:48:21 - log: run build task 整理部分构建选项内数据到 settings.json success in 18 ms√, progress: 38%

2026-12-1 13:48:21 - debug: [Build Memory track]: 整理部分构建选项内数据到 settings.json start:268.65MB, end 268.80MB, increase: 160.09KB

2026-12-1 13:48:21 - debug: wechatgame:(onBeforeCompressSettings) start..., progress: 38%

2026-12-1 13:48:21 - debug: // ---- build task wechatgame：onBeforeCompressSettings ----

2026-12-1 13:48:21 - debug: // ---- build task wechatgame：onBeforeCompressSettings ---- (4ms)

2026-12-1 13:48:21 - debug: wechatgame:(onBeforeCompressSettings) in 4 ms ✓, progress: 40%

2026-12-1 13:48:21 - debug: cocos-service:(onBeforeCompressSettings) start..., progress: 40%

2026-12-1 13:48:21 - debug: // ---- build task cocos-service：onBeforeCompressSettings ----

2026-12-1 13:48:21 - debug: // ---- build task cocos-service：onBeforeCompressSettings ---- (6ms)

2026-12-1 13:48:21 - debug: cocos-service:(onBeforeCompressSettings) in 6 ms ✓, progress: 41%

2026-12-1 13:48:21 - debug: 整理静态模板文件 start, progress: 41%

2026-12-1 13:48:21 - debug: // ---- build task 整理静态模板文件 ----

2026-12-1 13:48:21 - debug: // ---- build task 整理静态模板文件 ---- (86ms)

2026-12-1 13:48:21 - log: run build task 整理静态模板文件 success in 86 ms√, progress: 46%

2026-12-1 13:48:21 - debug: [Build Memory track]: 整理静态模板文件 start:269.01MB, end 271.20MB, increase: 2.19MB

2026-12-1 13:48:21 - debug: cocos-service:(onAfterCompressSettings) start..., progress: 46%

2026-12-1 13:48:21 - debug: // ---- build task cocos-service：onAfterCompressSettings ----

2026-12-1 13:48:21 - debug: // ---- build task cocos-service：onAfterCompressSettings ---- (7ms)

2026-12-1 13:48:21 - debug: cocos-service:(onAfterCompressSettings) in 7 ms ✓, progress: 48%

2026-12-1 13:48:21 - debug: wechatgame:(onBeforeCopyBuildTemplate) start..., progress: 48%

2026-12-1 13:48:21 - debug: // ---- build task wechatgame：onBeforeCopyBuildTemplate ----

2026-12-1 13:48:21 - debug: // ---- build task wechatgame：onBeforeCopyBuildTemplate ---- (49ms)

2026-12-1 13:48:21 - debug: wechatgame:(onBeforeCopyBuildTemplate) in 49 ms ✓, progress: 50%

2026-12-1 13:48:21 - debug: wechatgame:(onAfterCopyBuildTemplate) start..., progress: 50%

2026-12-1 13:48:21 - debug: // ---- build task wechatgame：onAfterCopyBuildTemplate ----

2026-12-1 13:48:21 - debug: // ---- build task wechatgame：onAfterCopyBuildTemplate ---- (19ms)

2026-12-1 13:48:21 - debug: wechatgame:(onAfterCopyBuildTemplate) in 19 ms ✓, progress: 52%

2026-12-1 13:48:21 - debug: 给所有的资源加上 MD5 后缀 start, progress: 52%

2026-12-1 13:48:21 - debug: // ---- build task 给所有的资源加上 MD5 后缀 ----

2026-12-1 13:48:21 - debug: // ---- build task 给所有的资源加上 MD5 后缀 ---- (3ms)

2026-12-1 13:48:21 - log: run build task 给所有的资源加上 MD5 后缀 success in 3 ms√, progress: 62%

2026-12-1 13:48:21 - debug: [Build Memory track]: 给所有的资源加上 MD5 后缀 start:271.77MB, end 271.80MB, increase: 32.79KB

2026-12-1 13:48:21 - debug: wechatgame:(onAfterBuild) start..., progress: 62%

2026-12-1 13:48:21 - debug: // ---- build task wechatgame：onAfterBuild ----

2026-12-1 13:48:21 - debug: // ---- build task wechatgame：onAfterBuild ---- (328ms)

2026-12-1 13:48:21 - debug: wechatgame:(onAfterBuild) in 328 ms ✓, progress: 64%

2026-12-1 13:48:21 - debug: cocos-service:(onAfterBuild) start..., progress: 64%

2026-12-1 13:48:21 - debug: // ---- build task cocos-service：onAfterBuild ----

2026-12-1 13:48:21 - debug: // ---- build task cocos-service：onAfterBuild ---- (8ms)

2026-12-1 13:48:21 - debug: cocos-service:(onAfterBuild) in 8 ms ✓, progress: 65%

2026-12-1 13:48:21 - debug: adsense-h5g-plugin:(onAfterBuild) start..., progress: 65%

2026-12-1 13:48:21 - debug: // ---- build task adsense-h5g-plugin：onAfterBuild ----

2026-12-1 13:48:21 - debug: // ---- build task adsense-h5g-plugin：onAfterBuild ---- (3ms)

2026-12-1 13:48:21 - debug: adsense-h5g-plugin:(onAfterBuild) in 3 ms ✓, progress: 67%

2026-12-1 13:48:21 - debug: runtime-bridge:(onAfterBuild) start..., progress: 67%

2026-12-1 13:48:21 - debug: // ---- build task runtime-bridge：onAfterBuild ----

2026-12-1 13:48:22 - debug: // ---- build task runtime-bridge：onAfterBuild ---- (966ms)

2026-12-1 13:48:22 - debug: runtime-bridge:(onAfterBuild) in 966 ms ✓, progress: 69%

2026-12-1 13:48:22 - log: Asset DB is resume!

2026-12-1 13:48:22 - debug: builder:build-project-total (29245ms)

2026-12-1 13:48:22 - debug: build task(wechatgame) in 29245!

2026-12-1 13:48:23 - debug: [Build Memory track]: builder:build-project-total start:260.79MB, end 273.36MB, increase: 12.57MB

2026-12-1 13:48:23 - debug: ================================ build Task (wechatgame) Finished in (29 s)ms ================================

libpng warning: iCCP: cHRM chunk does not match sRGB
[build] 构建完成 exit=36，用时 96s，产物在 app/build/wechatgame
[产物][OK] wechatgame：11 张配置表齐全且导入文件在、启动场景在 main、分包登记一致、AppID 合法
``````


### npm run check:release


``````text

> check:release
> node ../tools/asset-pipeline/check-sgcity-release.cjs build/wechatgame

[禁止项][OK] 446 个文件（文本匹配 292 个）零命中，新入口特征在包内
``````


### npm run check:size


``````text

> check:size
> node ../tools/asset-pipeline/check-sgcity-size.cjs build/wechatgame

[体积][产物口径] 分包布局：主包 2.32MB（平台上限 4.00MB）；启动包 2.59MB / 预算 3.00MB；整包 9.27MB / 预算 20.00MB
  audio            754.5KB    25 个文件
  common             1.1KB     3 个文件
  internal         163.7KB    16 个文件 启动必需
  main             111.5KB     5 个文件 启动必需
  preload            1.1KB     3 个文件
  role             579.0KB    82 个文件
  skill              4.2KB     8 个文件
  spine-demo        4.50MB   216 个文件
  stage              1.1KB     3 个文件
  ui               886.9KB    50 个文件
[体积][OK] 全部在预算内
``````


### 附加：node tools/asset-pipeline/validate-assets.cjs


``````text
契约来源：doc\assets\content-asset-contract.json（正式）
spine 10001：spine=3.8.75 bones=15 slots=4 anims=idle/attack/skill/hit atlas 页=4
spine 10002：spine=3.8.75 bones=15 slots=4 anims=idle/attack/skill/hit atlas 页=4
spine 10004：spine=3.8.75 bones=16 slots=4 anims=idle/attack/skill/hit atlas 页=4
spine 10007：spine=3.8.75 bones=16 slots=4 anims=idle/attack/skill/hit atlas 页=4
spine 10011：spine=3.8.75 bones=16 slots=4 anims=idle/attack/skill/hit atlas 页=4
spine 10014：spine=3.8.75 bones=15 slots=4 anims=idle/attack/skill/hit atlas 页=4
spine 10022：spine=3.8.75 bones=15 slots=4 anims=idle/attack/skill/hit atlas 页=4
spine 10027：spine=3.8.75 bones=15 slots=4 anims=idle/attack/skill/hit atlas 页=4
spine 10031：spine=3.8.75 bones=16 slots=4 anims=idle/attack/skill/hit atlas 页=4
spine sgc0101：spine=3.8.75 bones=14 slots=3 anims=idle/attack/skill/hit atlas 页=3
spine sgc0102：spine=3.8.75 bones=15 slots=3 anims=idle/attack/skill/hit atlas 页=3
spine sgc0103：spine=3.8.75 bones=14 slots=3 anims=idle/attack/skill/hit atlas 页=3
spine sgc0190：spine=3.8.75 bones=15 slots=3 anims=idle/attack/skill/hit atlas 页=3
spine sgc0201：spine=3.8.75 bones=14 slots=3 anims=idle/attack/skill/hit atlas 页=3
spine sgc0202：spine=3.8.75 bones=14 slots=3 anims=idle/attack/skill/hit atlas 页=3
spine sgc0203：spine=3.8.75 bones=14 slots=3 anims=idle/attack/skill/hit atlas 页=3
spine sgc0290：spine=3.8.75 bones=14 slots=3 anims=idle/attack/skill/hit atlas 页=3
spine sgc0301：spine=3.8.75 bones=14 slots=3 anims=idle/attack/skill/hit atlas 页=3
spine sgc0302：spine=3.8.75 bones=15 slots=3 anims=idle/attack/skill/hit atlas 页=3
spine sgc0303：spine=3.8.75 bones=14 slots=3 anims=idle/attack/skill/hit atlas 页=3
spine sgc0390：spine=3.8.75 bones=15 slots=3 anims=idle/attack/skill/hit atlas 页=3
=== 资产校验 ===
bundle 体积：role 569.0KB（39 个文件） / skill 2.6KB（2 个文件）

[OK] 七项检查全部通过。
``````


## 3. 未决项

| 项 | 状态与影响 | Owner |
|---|---|---|
| A14 被拒指令进 checksum | 战斗线尚未合入。内容线 `settleBattle()` 目前只做 `rounds === ceil(ticks/tickRate)` 结构自洽，不重算 checksum。A14 落地后需集成方复跑 `sg-integration-*` 并决定是否收紧 | MiniMax（sg2a-2）/ 集成方 |
| 单位级能量参数未接到装配 | `hero.json` / `enemy.json` 已写 `startEnergy`、`energyGainPermille`，但 `battle-adapter.ts` 尚未传这两字段；当前测量不依赖它们。sg2a-3 合入后需补装配并复测 | 集成方（sg2b-5） |
| 终局 Boss 时长 | 推荐打法实测 91.7s，比 90s 目标高 1.7s；首图 Boss 41.7s，比 45s 下限低 3.3s。性质门禁通过，若视为硬指标需再微调 2~4% 并重跑测量 | 内容线（后续批次） |
| 正式 BGM | 当前仍是程序化占位音乐，授权干净但未定稿 | 用户定方向 / Claude（sg2b-2） |
| 微信开发者工具与真机 | 需用户开服务端口后做模拟器与真机验证；本次只做到命令行产物门禁 | 用户 / Claude（sg2b-3） |
| skill bundle 残留 fallback | 旧 137 组技能图标已全删，只留 2 张通用 fallback 供旧 `AssetRepo` 缺图兜底。要整包删除需同步改契约、manifest 与 `AssetPaths` | 集成方 |
| 构建环境变量 | 需把 `ELECTRON_RUN_AS_NODE` 的绕过写进公共构建脚本或 CI，否则换环境仍会复现 `bad option: --project` | 集成方 |

## 4. 给其他线的须知

### 数值测量表

| 表 | 结果 |
|---|---|
| 节点时长（推荐等级 + 手动操作） | 普通 15.9~30.7s；精英 25.0~32.4s；Boss 41.7~91.7s。全部节点 `win` |
| Boss 自动 12 场 | 张角 0/12（均 48.3s）、华雄 0/12（24.2s）、周瑜 0/12（25.9s），均满足至多 1 胜 |
| 通关画像 | 手动 22 步 / 12 战 / 0 败 / 锻造 6 / 进阶 2 / 终级 Lv13；全自动 40 步 / 24 战 / 6 败 / Lv14 |
| 主动时长 | 以步数与战斗场数作为代理指标；未测墙钟时间。60~120 分钟是设计目标，不是本报告的实测结论 |

### Boss 机制是否真的出现

测量表 3 现在按事件类型给出证据（推荐等级 + 第一轮锻造口径）：

- **张角**：自动 4 次 `chargeStart`、4 次 `chargeRelease`、0 次打断；手动 6 次蓄力、3 次 `chargeInterrupt`、2 次释放，阶段切换 1 次。蓄力确实被打断，打断不是纸面机制。
- **华雄**：自动 4 次、手动 6 次 `skill-e0290-mark` 点名；手动还进入 1 次二阶段。
- **周瑜**：自动 3 次、手动 4 次范围蓄力技；阶段切换自动 1 次、手动 2 次。范围与阶段都在实战里出现。

### 表结构与存档

- `saveVersion` 从 1 升到 2，迁移表 `{1: migrate1to2}` 补 `productionRemainder`；旧档不会丢资源，生产零头用百万分之一精度。
- 读档执行 `reconcileState()`：补新增地图、结束悬空远征、清理悬空蓝图/装备，并保留玩家已解锁地图。
- `map.recommendedLevel` 是新增必填字段；`hero` / `enemy` 新增可选 `startEnergy`、`energyGainPermille`，单位均为千分比。
- `blueprintIds` 改为必填数组；有事件节点的图至少要有一个事件；`xpPerLevel` 除末项外必须大于 0。

### 资源键变化

- `app/assets/bundles/config/sgcity-assets.json` 升到 v2：每个怪物的 `pieces` 只含 `head/torso/lower`，`spineBytes` 按实际文件重算。
- 英雄 Spine 仅保留 9 个 ID：`10001 10002 10004 10007 10011 10014 10022 10027 10031`；`role` 只保留 12 个 artId；怪物仍为 12 个 `sgc*` 单位。
- 客户端加载怪物 Spine 时不要再请求 `weapon.png`；资源键与 atlas 页已同步删除。图标候选二已改为 512×512 满幅方形。

## 5. Git log


``````text
ab76535 test(sg2c-2): 测量表 3 核对 Boss 机制事件
3c7a8d2 feat(sg2c-3): 资源量化裁剪与体积门禁达标
e95b66e fix(sg2c-2): 内容对账保留已解锁地图，避免旧档被重新锁上
8be8ff6 feat(sg2c-2): 数值重做与无头测量门禁
2250b34 feat(sg2c-1): 领域与数据修复及存档 v2 迁移
``````
