# 阶段 1 三线集成与模拟器验证报告

- 结论：**通过**。MiniMax `origin/1a-server-battle` 与 WorkBuddy `origin/1c-quality-lab` 已合入 `integration/phase1-emulator`；服务端、客户端、质量实验室、Android 模拟器全链路均可跑通。
- 日期：2026-11-28
- 集成 commit：`bfe5649` + 本次集成修复/证据提交

## 1. 合入内容

| 线 | 分支 / commit | 内容 |
|---|---|---|
| A 线 | `origin/1a-server-battle` / `89f066b` | 战斗内核 v2、效果/触发/条件/目标扩展、战报落库、replay/recent 接口、benchmark、验收基线 |
| C 线 | `origin/1c-quality-lab` / `fc22630` | lab 实验室、Fake Gateway、checksum/parity/replay/performance/release runner |
| 集成修复 | 本分支 | 冲突合并、createdAt 修复、契约再生成、Fake Gateway 补 replay/recent、测试证据 |

两个长期分支各自实现过战报落库/replay，属于并行重叠；集成时保留 A 线更完整的战斗内核与测试实现，同时保留 C 线全部 `lab/**` 质量设施。

## 2. 集成门禁

### 服务端

```bash
cd serve
mvn test -pl game-server -am
```

结果：

```text
tests=436 failures=0 errors=0 skipped=0
```

### 客户端

```bash
cd app
npm ci
npx vitest run
```

结果：

```text
7 passed | 1 skipped
47 passed | 6 skipped
```

### WorkBuddy 实验室

```bash
node lab/runners/run-all.cjs
```

结果：**6 / 6 通过**。

| Runner | 结果 |
|---|---|
| checksum | ✅ 正向 4 个样例 + 跨语言 18 场全过 |
| negative | ✅ 篡改必失败 |
| parity | ✅ 33 / 33 |
| replay | ✅ |
| performance | ✅ 可测部分通过；客户端 B4 数据仍是 NO_DATA |
| release | ✅ 热更/整包分类正确 |

proto 门禁：

```text
14 个 proto 全过
```

## 3. Android 模拟器验证

### 构建

- Cocos Android 构建：exit 36；
- Gradle `assembleDebug`：BUILD SUCCESSFUL；
- APK：`app/build/android/proj/build/sanguo/outputs/apk/debug/sanguo-debug.apk`，约 21MB；
- APK 配置指向模拟器宿主机：

```text
serverUrl=http://10.0.2.2:8080
wsUrl=ws://10.0.2.2:8080/ws
hotupdateUrl=http://10.0.2.2:8090/
```

### 模拟器

- AVD：`sg_test`；
- Android 14；
- 安装 APK：Success；
- 启动进程：`com.sg.sanguo` 正常存活；
- 登录页正常显示；
- 进入大厅正常显示战力、货币、关卡、任务、挂机；
- 挑战 `三英战吕布` 正常进入战斗；
- 战斗跳过后结算显示“失败”，符合当前战力低于推荐战力的预期；
- 结算页显示 **战报校验通过**；
- 返回后回到登录页，重新登录可回大厅。

### 已观察提示

- 底部 `热更检查失败 · 启动游戏…`：预期。本地模拟器验证没有启动 CDN（8090），Boot 按设计降级继续启动。
- 后续 API 登录使用同一账号导致模拟器被顶号，属于安全设计预期；点“返回登录”后重新登录成功。

## 4. 集成联调抓出并修复的问题

| # | 问题 | 修复 |
|---|---|---|
| 1 | `BattleReportService.recent` 的 `createdAt=0` | JDBC 返回 `LocalDateTime`，原 `longOf` 只处理 Date/Number。新增 `millisOf()` 支持 LocalDateTime/Instant，并补测试断言 createdAt > 0。 |
| 2 | WorkBuddy suite 缺 protobuf runtime | `protocol/package.json` 增加 `protobufjs` / `long` runtime dependencies；不再要求外部 `NODE_PATH`。 |
| 3 | checksum runner 依赖不存在的 `serve/build/battle-report.json` | 改为默认使用仓库内 `doc/fixtures/battle-report-v1.json`。 |
| 4 | WS replay 1071 解码形状错 | 重新生成 Java/TS proto 产物，确保 `BattleReplayResponse.report` 是 `BattleReportV1` 扁平战报。 |
| 5 | Fake Gateway 不支持 1071 / 1072 | 补 replay/recent 响应、toRestShape 适配、cmd-table 登记。 |
| 6 | WorkBuddy cmd-table 落后于 A 线 replay 契约 | 增加 1071 / 1072，并把两者加入 WS 通道。 |
| 7 | 实验室 proto snapshot 落后 | 同步 `protocol/*.proto` 与 generated TS 到 lab snapshot。 |

## 5. 实际持久化/replay 验证

通过 REST 登录后读取真实挑战记录：

```json
{
  "battleId": "BR_654ae736-2c88-4c2d-883a-4d55d1e5b07d",
  "stageId": 203,
  "battleMode": 1,
  "result": "LOSE",
  "createdAt": 1795823500843,
  "checksum": "346e146ff8776e7",
  "rounds": 3,
  "elapsedTicks": 25888
}
```

按 `battle_id` 回查：

```json
{
  "battleId": "BR_654ae736-2c88-4c2d-883a-4d55d1e5b07d",
  "result": "LOSE",
  "checksum": "346e146ff8776e7",
  "events": 77,
  "units": 6
}
```

负向查询 `battleId + x` 返回：

```json
{
  "code": 40401,
  "msg": "战报不存在或不属于当前玩家"
}
```

客户端 `BattleChecksum.ts` 对真实持久化战报复算：

```text
server=346e146ff8776e7
client=346e146ff8776e7
ok=true
```

实际 WS 命令：

- `1071 BATTLE_REPLAY`：返回扁平战报，`found=true`；
- `1072 BATTLE_RECENT`：返回最近战报元信息，`createdAt` 为毫秒。

## 6. 结论

三线集成没有方向性冲突；A 线的战斗内核能力、B 线客户端壳、C 线质量实验室可以共同工作。

当前可进入：

1. 阶段 1 客户端回放页接入真实 `1071`；
2. 战斗表现层消费 v2 扩展事件；
3. WorkBuddy 把真实服务端 replay 纳入长期 parity；
4. MiniMax 继续补 v2 模式的表现字段和数值验收。
