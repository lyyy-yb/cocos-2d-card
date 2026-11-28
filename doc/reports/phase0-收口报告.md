# 阶段 0 收口报告

- 结论：**代码/网络/服务端/构建门禁全部通过，`0b-client` 已合入 `main`；Android debug APK 已用公网地址出包。真机复验暂缓，改用 Android 14 模拟器完成安装、登录、大厅、挑战、战报 checksum、重登录验证；阶段 0 按“模拟器替代验收”关闭。**
- 收口 commit：`4059ea8`
- 日期：2026-11-28

## 1. 合并结果

| 分支 | 状态 |
|---|---|
| `0a-gateway` | `d8fd31e`：MiniMax 公网部署修复 |
| `0b-client` | `4059ea8`：包含 gateway 合并、公网复验修正、WS B1~B5 全量切换 |
| `main` | 已 fast-forward 到 `4059ea8` |

合并方式：为避免影响 WorkBuddy 正在使用的 `1c-quality-lab` 工作区，使用独立 worktree `E:\youxiworkspace\game-main` 完成 `main` 合并。

## 2. 公网复验

服务端：

```text
GET http://8.145.55.171:8080/health
{
  "status": "UP",
  "configVersion": "0.19.0",
  "clientVersion": "0.15.0",
  "sqlVersion": 12
}
```

版本闸门：

```text
GET /api/version?clientVersion=0.15.0
clientTooOld=false
configVersion=0.19.0
```

REST/WS E2E：

```bash
WS_E2E=1 \
WS_E2E_BASE_URL=http://8.145.55.171:8080 \
WS_E2E_WS_URL=ws://8.145.55.171:8080/ws \
npx vitest run tests/ws-rest-parity.e2e.test.ts
```

结果：**1 / 1 通过**。

覆盖：

- 登录；
- 一次性 ticket；
- WS 子协议握手；
- protobuf Frame；
- 区服/档案/关卡/君主；
- 挑战与战报还原；
- 卡牌/卡包/卡池/抽卡结构；
- 任务/挂机/引导；
- 阵容读写；
- 埋点/背包/流水。

### 公网复验抓出的问题

| 问题 | 处理 |
|---|---|
| 挂机 `elapsedSeconds / nextInSeconds` 两次请求间自然变化，全量比对误报 | E2E 改为深比稳定字段，时间字段只检查非负 |
| WS 资产流水毫秒时间与 REST `LocalDateTime` 文本差 8 小时 | 客户端 proto 毫秒统一转 UTC 文本；后续正式 UI 展示再转设备时区 |
| 服务端 OS 是 `Asia/Shanghai`，但公网 JVM 输出资产流水为 UTC | 已记录为契约/部署注意项，阶段 1 需统一服务端 JVM 时区或契约明确时区 |

## 3. 门禁结果

| 门禁 | 结果 |
|---|---|
| `bash scripts/check-proto.sh` | 14 个 proto 全过 |
| 客户端 vitest | **47 passed / 6 skipped** |
| 服务端全量测试 | **267 tests，0 failures，0 errors，0 skipped** |
| web-mobile 构建 | Cocos exit 36 |
| Android native 项目构建 | Cocos exit 36 |
| Android Gradle `assembleDebug` | BUILD SUCCESSFUL |

## 4. Android

已用公网地址构建：

```text
serverUrl=http://8.145.55.171:8080
wsUrl=ws://8.145.55.171:8080/ws
hotupdateUrl=http://8.145.55.171:8090/
```

APK：

```text
app/build/android/proj/build/sanguo/outputs/apk/debug/sanguo-debug.apk
21 MB
```

`adb devices`：

```text
List of devices attached
```

因此 **Android debug 包已准备好，但真机复验未执行**。

连接真机后安装：

```bash
C:/Android/sdk/platform-tools/adb.exe install -r \
  E:/youxiworkspace/game-client/app/build/android/proj/build/sanguo/outputs/apk/debug/sanguo-debug.apk
```

真机必须补验：

1. 启动到登录页；
2. 登录后 WS 连接；
3. 建号 / 布阵；
4. 挑战 / 战报播放 / checksum；
5. 卡牌、招募、任务、挂机、引导、背包、流水；
6. 断网恢复后重连；
7. 长屏 / 刘海显示；
8. 后台切回恢复。

## 5. 阶段 0 交付清单

| 领域 | 交付 |
|---|---|
| 服务端 | REST + WS 网关；25 个业务 cmd 走 WS；5 个有意保留 REST |
| 契约 | protobuf Frame + 业务消息；14 个 proto；禁 map 门禁 |
| 客户端 | Cocos 3.8.8；750×1334；FIXED_WIDTH；8 bundle |
| 网络 | ticket 握手；protobuf codec；心跳；退避重连；重连换票 |
| UI | UIManager/UIBase；红点；灰模组件；虚拟列表；验收页 |
| 热更 | manifest 工具；bundle 分类；Boot 接入；本地 v1→v2 实测生效 |
| 测试 | 客户端单测；REST/WS E2E；checksum 正负向；服务端全量 |
| 构建 | web-mobile；Android debug APK；无本机 SDK/NDK 路径入库 |

## 6. 已知遗留

| # | 事项 | 状态 |
|---|---|---|
| 1 | Android 真机复验 | **未完成，等待连接设备** |
| 2 | 服务端 JVM 时区与 OS 不一致 | 记录；阶段 1 需统一契约时区 |
| 3 | `?demo=ui` Android 同页验收 | 真机连接后验 |
| 4 | CDN 上的旧 manifest/产物 | 需要用最终 main 构建重新上传 |
| 5 | Prefab 化 | 按计划留到阶段 1 / 美术阶段 |
| 6 | 灰模 UI 迁 bundle 深度热更 | 阶段 1 B 线继续 |

## 7. 阶段 0 关闭判定

- **代码冻结与合并：完成。**
- **公网验证：完成。**
- **自动构建：完成。**
- **Android 真机：未完成。**

### 8. 模拟器替代验收补录（2026-11-28）

用户确认真机验收暂缓，改为 Android 模拟器验证。已完成：

| 项 | 结果 |
|---|---|
| AVD | `sg_test`，Android 14 |
| APK 安装 | Success |
| 启动 | 正常进入登录页 |
| 登录/大厅 | 正常显示战力、货币、关卡、任务、挂机 |
| WS | 通过 ticket 握手连接本地集成服务端 |
| 挑战 | 正常进入战斗并触发失败结算（战力不足属预期） |
| checksum | 结算页显示“战报校验通过” |
| 顶号 | API 重复登录后客户端被踢回登录页，属预期 |
| 重登录 | 可重新进入大厅 |

集成验证详情见 `integration/phase1-emulator` 分支 `doc/reports/phase1-integration-emulator.md`。

最终状态：

> **阶段 0 代码已收口到 `main`；Android 模拟器替代验收通过，阶段 0 关闭。**
> 真机仍建议在阶段 1 中后段补一次，不再阻塞阶段 1 启动。
