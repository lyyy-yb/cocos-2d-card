# 0a-5 proto 契约骨架 完成报告

> 分支：`0a-server` ｜ 执行：MiniMax ｜ 日期：2026-11-27
> 任务书：`doc/协作任务书-阶段0.md` §1 · 0a-5

## 结论

**完成。** 13 个 proto 文件落盘（frame / battle 按任务书原样），
Java 与 TS 两端产物都能生成，禁 map 检查接进 CI 并做了变异验证。

---

## 一、契约文件（13 个）

| 文件 | 内容 | cmd 段 |
|---|---|---|
| `protocol/frame.proto` | **任务书原样**（未改一字） | 外壳 |
| `protocol/battle.proto` | **任务书原样**（未改一字） | 1060 / 1061 |
| `protocol/error.proto` | ErrorCode 枚举（沿用服务端分段） | 通用 |
| `protocol/auth.proto` | 区服列表 / 登录 / 实名 / 档案 / 登出 | 1010-1014 |
| `protocol/player.proto` | 钱包 / 奖励 / 道具 / 卡实例 + 建号 / 卡包 / 君主 / 埋点 / 背包 / 流水 | 1100-1105 |
| `protocol/card.proto` | 卡牌列表 / 升级 | 1050-1051 |
| `protocol/formation.proto` | 阵容保存 / 读取 | 1080-1081 |
| `protocol/stage.proto` | 关卡列表 | 1070 |
| `protocol/gacha.proto` | 卡池公示 / 抽卡 | 1030-1031 |
| `protocol/task.proto` | 主线 / 领奖 | 1020-1021 |
| `protocol/idle.proto` | 挂机信息 / 领取 / 快速 | 1040-1042 |
| `protocol/guide.proto` | 引导状态 / 步骤 | 1090-1091 |
| `protocol/misc.proto` | 版本 / 健康 / 探针 | 1001-1003 |

cmd 号的**单一来源是 protocol/*.proto 的注释**，另出一份人读的表：
`doc/reports/0a-5-cmd-分配表.md`（Codex 的 0b-4 按它写客户端常量表）。

每条消息顶部都注明了对应的旧 REST 端点与 cmd 号，字段名保持 camelCase，
大整数（player_id / card_uid / 战力 / 余额）一律 int64，枚举用 int32 + 注释列值。

---

## 二、禁 map（硬性规则）

`scripts/check-proto.sh` 三道检查，任一不过 exit 1：

1. **禁 map 字段**：只认字段声明（行首 map<），注释里提到 map 不算。
2. 必须是 proto3。
3. frame.proto / battle.proto 的关键 message 必须在（防契约被误改）。

### 变异验证（不是口头保证）

往 `misc.proto` 里临时塞一个 `map<string, int32> values = 1;`：

```
/e/youxiworkspace/game/protocol/misc.proto:34:  map<string, int32> values = 1;
[proto][FAIL] proto 里出现了 map 字段：上面的行必须改成 repeated XxxEntry
mutated exit=1
```

移除后：

```
[proto][OK] 13 个 proto 文件全部通过（无 map / proto3 / 契约文件完好）
restored exit=0
```

---

## 三、双端生成

### Java（`serve/protocol` 模块）

- protobuf-maven-plugin 0.6.1 + os-maven-plugin（protoc 按平台下载）。
- 契约的唯一来源是仓库根的 `protocol/`；模块用 maven-resources-plugin
  先把契约复制进 `target/generated-proto` 再编译。
  **为什么多这一步**：protobuf 插件的目录扫描不认路径里的 `..`，
  直接指 `../protocol` 会扫不到文件（实测「No proto files to compile」），
  而用 `includes` 跨目录（`../../protocol/*.proto`）也不行。
- 产物：`serve/protocol/target/generated-sources/protobuf/java`（构建产物，不进仓库）。

### TS（`protocol/ts/`）

- pbjs `-t static-module -w commonjs` + pbts，产物：
  `protocol/ts/net.js`（1.23MB）+ `protocol/ts/net.d.ts`（386KB），**进仓库**。
- 按任务书 0a-5.5 同步了一份到 `app/assets/scripts/net/proto/`（客户端目录）。
  **这一处是跨目录边界的写入**：§0.2 里 app/** 归 Codex，
  但任务书明确要求 TS 产物放这里给 Codex 直接用；
  合并时如果 Codex 也在这个目录有改动，请 Claude 仲裁（文件是新增的 net.js / net.d.ts，
  冲突面很小）。
- `scripts/gen-proto.sh` 一条命令跑完两端。

---

## 四、验收结果（逐条对照任务书）

| 任务书验收项 | 结果 | 证据 |
|---|---|---|
| 建 13 个 proto 文件 | 通过 | `protocol/` 下 13 个 |
| frame.proto / battle.proto 按任务书原样落盘 | 通过 | 字段号与类型一字未改 |
| **禁 map**，需要键值集合用 repeated XxxEntry | 通过 | `scripts/check-proto.sh` + 变异验证 |
| 写 `scripts/check-proto.sh`，出现 map 即 exit 1 | 通过 | 变异后 exit=1 |
| 接入 ci.sh | 通过 | ci.sh / ci.ps1 都加了「proto 契约检查」这一步 |
| 其余 proto 从 27 个 REST 接口机械翻译 | 通过 | 27 个端点全部覆盖，每条消息注明对应端点 |
| 字段名 camelCase；大整数 int64；枚举 int32 + 注释 | 通过 | 逐条核对 |
| 每条消息顶部写明对应旧 REST 端点 | 通过 | 每个 message 上方都有注释 |
| Java 用 protobuf-maven-plugin | 通过 | `serve/protocol` 模块 |
| TS 用 pbjs + pbts 产出 | 通过 | `protocol/ts/net.js` + `net.d.ts` |
| 生成步骤写 `scripts/gen-proto.sh` | 通过 | 一条命令跑完两端 |
| TS 产物进 git | 通过 | `protocol/ts/` 与 `app/assets/scripts/net/proto/` 都提交 |
| **Java 侧 BattleReport 样例序列化/反序列化 round-trip** | 通过 | `BattleReportRoundTripTest` 2 项全绿 |
| **TS 产物存在且 tsc 编译通过** | 通过 | `tsc --noEmit --skipLibCheck protocol/ts/net.d.ts` → exit 0 |
| check-proto.sh 通过 | 通过 | 13 个文件全通过 |

---

## 五、已知偏差（需评审知悉）

1. **Java 类名是 protoc 的默认嵌套布局**：`battle.Battle.BattleReport`、
   `net.FrameOuterClass.Frame`（frame.proto 的消息叫 Frame，与文件同名撞了，
   protoc 自动改名）。加 `option java_multiple_files = true;` 可以摊平成顶层类，
   但那会改动任务书给定的 frame.proto / battle.proto 原文——**保持契约文件原样优先**。
   TS 侧不受影响（pbjs 按 proto package 摊平）。
2. **共享值类型集中在 player.proto**（Wallet / RewardItem / BalanceItem / ItemEntry /
   CardInstance）。原因：protobuf **不允许循环 import**——
   card.proto 要用 BalanceItem、player.proto 要用 CardInstance，放任两边各定义一份
   就会成环。集中在一处才不会成环。
3. **cmd 1060 / 1061 的请求体还没在 battle.proto 里定义**：
   本期只把 battle.proto 落成任务书给定的骨架（战报结构），
   挑战 / 扫荡的请求消息等 0b-4 定下客户端调用形态后再补。

## 六、需人工 / 客户端侧操作清单

1. **Codex（0b-4）**：按 `doc/reports/0a-5-cmd-分配表.md` 写 cmd 常量表；
   Frame 编解码直接用 `app/assets/scripts/net/proto/net.js`（`pbjs -t static-module`
   导出的是 CommonJS，`import * as net from './net/proto/net'`）。
2. **合并注意**：本次跨边界写入了 `app/assets/scripts/net/proto/`（新增两个文件），
   与 Codex 的 0b 改动大概率不冲突，但请 Claude 在合并时确认一下。

## 七、未决问题 / 需要协调的点

1. **1060 / 1061 的请求消息待补**：等 Codex 0b-4 的调用形态定了再补 battle.proto 的
   请求部分（战报部分不动）。
2. **推送号段（10000+）空着**：本期没有推送需求，等真要推的时候再分配，
   但**别临时占号**——号段一旦发出去就不能改。
3. **TS 产物 1.6MB 进仓库**：protobufjs 的 static-module 把所有消息都打进一个文件。
   如果以后嫌大，可以换 `-t static-module` 之外的拆包方式（每个 proto 一个文件），
   但那会改变 Codex 的 import 路径，**要改一起改**。
