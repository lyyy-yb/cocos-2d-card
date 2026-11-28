# 质量与联调实验室（C 线）

长期分支：`1c-quality-lab`　基线：`origin/0b-client` @ `74f3396`　Owner：WorkBuddy

## 定位

本目录是**质量与联调基础设施**，不实现游戏玩法：

- `contracts/`：冻结契约快照、cmd/错误码/推送表、SHA256 漂移检测；
- `fixtures/`：请求/响应与战报样例（单一真相源，A/B 线消费）；
- `fake-gateway/`：独立 REST + WS protobuf Frame 假网关，客户端不依赖真实服务端即可开发；
- `runners/`：checksum / parity / replay / negative / performance / release 可复跑校验器；
- `reports/`：机器可读的最新结果与历史归档。

## 边界（验收红线）

1. 只在 `lab/**` 与 `doc/reports/1c-*` 下交付；
2. 不修改 `app/**`、`serve/**`、`protocol/**`、`shared-config/**` 的业务内容；
3. 不把战斗/数值/资产规则复制进实验室——fixtures 是样例，不是第二份逻辑；
4. 不等待 A/B 线完成；用当前可用快照先建基础设施，新能力到位后纳入交叉验证。

## 常用命令（在仓库根目录 `E:/youxiworkspace/game` 执行）

```bash
# M0 契约漂移检测
node lab/contracts/verify-snapshot.cjs

# 重新生成指纹（仅在确认契约合法变更后执行）
node lab/contracts/generate-manifest.cjs

# 现有业务门禁（只读运行）
bash scripts/check-proto.sh
cd app && npm test
cd ../serve && mvn clean test

# 实验室全套（M1 完成后可用）
node lab/fake-gateway/server.cjs --port 18080
node lab/runners/run-all.cjs
```

## 目录约定

- `contracts/proto-snapshot/`：14 个 `.proto` 的不可变副本；
- `contracts/generated/ts/`：protobufjs 静态产物副本（`net.js` / `net.d.ts`）；
- `contracts/manifest.json`：全部契约源与快照的 SHA256；
- `reports/latest/`：最近一次运行结果（覆盖写）；
- `reports/history/`：按时间戳归档的证据。

## 基线事实

见 `doc/reports/1c-0-实验室基线.md`。关键事实：`game` 的 `origin` 实际指向只读旧项目，
`origin/0b-client` 引用是从 `E:/youxiworkspace/game-client` 显式 fetch 得到；禁止向该 origin 推送。
