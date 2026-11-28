# 1c-1 Fake Gateway MVP 完成报告

- 分支：`1c-quality-lab` ｜ 日期：2026-11-28
- 结论：**M1 完成。** REST + WS protobuf Frame 假网关可用，25 个业务 cmd 全量回包，
  票据/推送/错误场景可注入；冒烟 10/10 通过。

## 一、改动清单（仅 lab 与本报告）

```text
lab/fake-gateway/server.cjs                 进程入口；REST + WS；票据签发与一次性消费
lab/fake-gateway/lib/proto.cjs              复用 protocol/ts/net.js 的 Frame/body 编解码
lab/fake-gateway/lib/ws-server.cjs          零依赖最小 RFC6455 服务端
lab/fake-gateway/lib/router.cjs             cmd 路由、fixtures、场景注入、REST 形状换算
lab/fake-gateway/scenarios/scenarios.json   11 个场景定义
lab/fake-gateway/smoke.cjs                  端到端冒烟（进程内启动）
lab/fake-gateway/README.md                  启动与接入说明
lab/fixtures/contract-fixtures.json         30 个 cmd 的 proto 形状响应样例
lab/fixtures/generate-battle-fixtures.cjs   从服务端 dump 生成战报 fixtures
lab/fixtures/battle/*.json                  7 个战报 fixture + source-info
lab/fixtures/{auth,player,card,gacha,idle,task,guide,battle,formation,push}/  目录骨架
lab/reports/latest/gateway-smoke.json       冒烟报告
doc/reports/1c-1-fake-gateway.md
```

## 二、验收对照

| 任务书 M1 验收项 | 结果 | 证据 |
|---|---|---|
| REST mock | ✅ | `/api/auth/login`、`/api/ws/ticket`、`/api/version` 及 25 个业务 REST 路径 |
| WS protobuf Frame mock | ✅ | 二进制 `net.Frame`，body 按 cmd 用冻结产物编码 |
| ticket / subprotocol 握手 | ✅ | `sanguo-v1, ticket.<b64>`；票据 30s、用后即焚 |
| 覆盖 B1~B5 | ✅ | 25 个 WS cmd 逐个回包，冒烟断言全部 code=0 |
| 错误注入 | ✅ | 11 个场景：40100/40101/40001/50010/50100/版本不一致/慢/超时/断连 |
| 战报 fixture 播放 | ✅ | `1060` 返回完整 BattleReportV1（events 用动态字段行，checksum 来自服务端 dump） |
| 一条命令启动 | ✅ | `node lab/fake-gateway/server.cjs --port 18080` |
| 余额 push | ✅ | 战斗/扫荡/抽卡后推 10010 |
| token 过期 / 顶号分支 | ✅ | 40100+10002 / 40101+10001 |

## 三、冒烟结果（10/10）

```text
[smoke] OK  REST 登录
[smoke] OK  REST 换票
[smoke] OK  WS 5 个 cmd 全部响应
[smoke] OK  seq 配对正确
[smoke] OK  战报 fixture 可解析
[smoke] OK  战报单位阵营非空
[smoke] OK  10010 余额推送
[smoke] OK  B1~B5 全量 25 个 WS cmd 回包
[smoke] OK  票据复用被拒
[smoke] OK  顶号场景：40101 + push 10001
```

复现命令：`node lab/fake-gateway/smoke.cjs`；报告：`lab/reports/latest/gateway-smoke.json`。

## 四、负向测试

1. **票据复用**：同一 ticket 第二次握手必须失败——已验证；
2. **顶号**：`?scenario=kick` 下 1103 回 40101 且推 10001——已验证；
3. **战报阵营**：所有单位 `camp` 非空（针对 0a-7 曾把阵营写 int 的缺陷）——已验证；
4. `bad-param` / `config-mismatch` / `not-migrated` / `version-mismatch` / `timeout` / `disconnect`
   已在场景中注册，由 M2 runner 系统化复验。

## 五、已知问题 / 边界

1. REST 业务接口返回的是 `toRestShape()` 换算后的旧形状，专为 parity 对照设计；
   它与真实服务的字段级差异仍由 M2 runner 输出报告，不声称与线上逐字节相同。
2. 战报 fixture 的 `configVersion=0.2.0`（dump 口径）；版本闸门用 `version-mismatch` 场景单独测。
3. 推送目前发给发起请求的同一连接；多连接广播语义未实现（M4 扩展）。
4. `draw-v1` 是人为改结果字段的边界样例，checksum 不变，不能当作真实 DRAW 战报。

## 六、是否阻塞联调

**否。** Claude 可立即把客户端 `baseUrl` / `wsUrl` 指向 `127.0.0.1:18080` 开发页面；
MiniMax 可继续用真实服务验证，不依赖本网关。

## 七、需要对方配合的点

1. Claude：接入后如发现客户端适配层与 fixture 形状不符，把差异写进 issue，不要修改 `lab/**`；
2. MiniMax：新增/变更 proto 时知会，实验室重新生成快照与 fixtures；
3. 双方：所有"服务端是好的/客户端是好的"判断以 `lab/reports/latest/*.json` 为准。
