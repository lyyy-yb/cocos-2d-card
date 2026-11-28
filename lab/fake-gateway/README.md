# Fake Gateway（C 线资产）

独立 REST + WS protobuf Frame 假网关。客户端不依赖真实服务端即可完成登录、建号、大厅、
关卡、挑战/回放、卡牌、招募、任务、挂机、引导、背包、流水全流程开发。

## 启动

```bash
cd E:/youxiworkspace/game
node lab/fake-gateway/server.cjs --port 18080 --host 127.0.0.1 --scenario default
```

一条命令，零新增依赖：`protobufjs/long` 从 `protocol/node_modules` 解析，WebSocket 用 Node 全局实现。

客户端配置（`client.json` / `SG_SERVER_URL` / `SG_WS_URL`）：

```json
{
  "baseUrl": "http://127.0.0.1:18080",
  "wsUrl": "ws://127.0.0.1:18080/ws"
}
```

## 端点与契约

- REST：`GET /api/version`、`GET /health`、`POST /api/auth/login`、`POST /api/auth/realname`、
  `POST /api/auth/logout`、`POST /api/ws/ticket`，以及 cmd 表中的 25 个业务 REST 端点。
- WS：`ws://host:port/ws`，二进制 `net.Frame`；子协议
  `Sec-WebSocket-Protocol: sanguo-v1, ticket.<b64>`，票据 30 秒有效、用后即焚。
- 推送：`10001` 顶号 / `10002` 会话过期 / `10010` 余额变更（seq=0）。

响应数据来自 `lab/fixtures/contract-fixtures.json` 与 `lab/fixtures/battle/*.json`。
网关不实现战斗、掉落、概率或资产规则；`toRestShape()` 只做已文档化的形状换算。

## 场景注入

两种方式：

1. 进程级：`--scenario <name>`；
2. 连接级：`ws://host:port/ws?scenario=<name>`，REST 侧用 `X-Lab-Scenario: <name>` 头。

| 场景 | 行为 |
|---|---|
| `default` | 全部成功；战斗/扫荡/抽卡后推 10010 |
| `token-expired` | 业务帧 40100 + 推 10002 |
| `kick` | 业务帧 40101 + 推 10001 |
| `bad-param` | 40001 |
| `config-mismatch` | 50010 |
| `not-migrated` | REST-only cmd 走 WS 回 50100 |
| `version-mismatch` | 版本接口回旧 configVersion 0.18.0 |
| `slow` | 延迟 1200ms 回包 |
| `timeout` | 不回包（客户端 8s 超时） |
| `disconnect` | 收帧后断开 |
| `balance-push` | 强制推余额 |

## 冒烟与报告

```bash
node lab/fake-gateway/smoke.cjs
# 结果：lab/reports/latest/gateway-smoke.json
```

冒烟覆盖 REST 登录/换票、票据一次性、25 个 WS cmd 全量回包、seq 配对、
战报 fixture 解析、阵营非空、10010 推送、顶号场景。

## 目录

- `lib/proto.cjs`：复用冻结产物的 Frame/body 编解码；
- `lib/ws-server.cjs`：最小 RFC6455 服务端（无第三方依赖）；
- `lib/router.cjs`：cmd 路由、场景注入、REST 形状换算；
- `server.cjs`：进程入口，暴露 `start()` 供 runner 在进程内启动；
- `scenarios/scenarios.json`：场景定义；
- `smoke.cjs`：端到端冒烟。
