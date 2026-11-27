# 0a/0b 集成与仲裁报告（2026-11-27）

- 结论：**0a-server 已并入 0b-client**（merge `66ff2dd`），六项待拍板全部有结论；客户端已按 0a 新契约强制对齐，自动门禁通过。
- 执行：Claude（0b + C3 合并仲裁）；上游：MiniMax `0a-server bd9bea5`，0b 基线 `0b-5 e478d4a`。

## 拍板结论

| # | 事项 | 结论 | 客户端动作 |
|---|---|---|---|
| 1 | token 从 URL 改为请求头 | **接受，强制对齐**；URL token 会进 access log/代理日志，服务端升级导致旧客户端登出是预期行为 | `GameApi` 所有业务接口移除 query/body 里的 `token`；只保留 `HttpClient.send` 注入 `X-Auth-Token`。新增负向单测：URL 不含 `token=`、header 正确 |
| 2 | 新配置包 `configVersion 0.18.0 → 0.19.0`、`clientVersion 0.14.0 → 0.15.0` | **接受**；旧包被 `50010` 拒绝开打是版本闸门，不是缺陷 | 已跑 `app/tools/sync-config.cjs`，随包资源为 0.19.0/0.15.0；相关测试样例同步到新版本（不一致用例改为 0.20.0） |
| 3 | 幂等主键改为 `(player_id, rid)` | **接受**；同 rid 跨接口按同一请求处理，所以客户端每个新请求必须全新 rid | `nextRid()` 收敛为纯 UUID v4；`HttpClient.post` 每次新请求新 rid、超时重试复用同 rid。新增单测覆盖两条规则 |
| 4 | 0a 跨目录写入 `app/assets/scripts/net/proto/` | **仲裁通过**：任务书 0a-5.5 明确要求 TS 产物放这里，且与 0b 无实际内容冲突（只新增两个产物） | 保留产物并补 `README.md`：`protocol/*.proto` 是唯一契约源，`app/.../proto` 只消费/再生成，禁止手改；cmd 常量表已按 0a 分配表对齐到 1xxx |
| 5 | `term.json` 74 行空白变更 | **接受**：`JSON.stringify(main/term) === JSON.stringify(0a/term)` 语义完全相等，只是导表管线统一 `{ ... }` 行内排版 | 无客户端改动；后续以导表产物为准，不再手工排版 |
| 6 | 8090 公网仍被阿里云安全组拦住；本机无 Docker，Testcontainers 跳过 | **接受现状**：开发用 SSH 隧道/内网继续；Testcontainers 在无 Docker 机器上按任务书跳过是合理的 | 不阻塞 0b。后续对外热更建议走 80/443 反代；CI/集成环境需要 Docker 或真实 MySQL 再启用容器化测试 |

## 客户端改动

| 文件 | 内容 |
|---|---|
| `app/assets/scripts/net/GameApi.ts` | 移除所有业务接口 query 中的 `token`；`formation` 只保留 `type=MAIN`；登录后只写 `AuthToken` 请求头 |
| `app/assets/scripts/net/HttpClient.ts` | `nextRid()` 改为纯 UUID v4；注释改为“token 只走 header、新请求新 rid、重试复用 rid” |
| `app/assets/scripts/net/protocol/Cmd.ts` | 从临时 1xx/2xx 号段改为 0a-5 的 canonical 1xxx 号段；推送仍 >=10000 |
| `app/package.json` / `package-lock.json` | 新增运行时依赖 `protobufjs@8.8.1`、`long@5.3.2`（proto static-module 产物需要） |
| `app/assets/scripts/net/proto/` + meta | 保留 0a 同步的 `net.js/net.d.ts`，生成 Cocos meta；新增 README 说明生成物归属 |
| `app/assets/scripts/ui/demo/UiDemo.ts` | 浏览器实测抓出 `Label is not defined`，补回 import |
| `app/tests/net-envelope.test.ts` | 新增 HTTP 契约负向测试：token 不进 URL、header 正确、新请求 rid 不同、重试 rid 相同 |
| `app/tests/{config-service,net-codec,battle-checksum}.test.ts` | 版本样例同步 0.19.0/0.15.0 |
| `doc/reports/0b-5-UI框架.md` | 补充浏览器渲染实测结果与发现的运行时缺陷 |

## 验证结果

- `cd app && node tools/sync-config.cjs` → `configVersion=0.19.0，serverUrl=http://127.0.0.1:8080`。
- `cd app && npx vitest run` → **6 个测试文件通过（1 个 CDN E2E 默认跳过），41 passed / 5 skipped**。
- `bash scripts/check-proto.sh` → **[proto][OK] 13 个 proto 文件全部通过**。
- Cocos web-mobile 构建 → **exit 36**；构建产物含 `UiDemo/GList/proto` 模块。
- 浏览器实测 `http://localhost:8099/?demo=ui`（375×812）→ 页面渲染通过，红点=2、页签“邮件”高亮、倒计时、66% 进度条、虚拟列表第 1~4 项、底部路由按钮可见；无新运行时报错。桌面 4:3 视口因 `FIXED_WIDTH` 只显示设计高度中段，属适配预期。

## 构建注意（重要）

1. Cocos 编辑器热编译阶段会打印 `host defined require('protobufjs/minimal')` 警告；web-mobile 构建仍成功（exit 36），运行时依赖会被打主包公共 chunk。
2. `protobufjs/minimal` 位于 `src/chunks/bundle.js` 这类**主包公共 chunk**，不参与 bundle 热更；升级 protobufjs 运行时版本必须整包发布，不能指望 bundle 热更。
3. 当前 proto 产物虽然还没被业务 import，但 Cocos 会编译 assets 下脚本，因此主包体积会增加（本轮 `assets/main/index.js` 约 1.5MB）。proto 正式接入后如需瘦身，再评估拆 bundle/按需加载。

## 未决问题 / 后续

- 浏览器 demo 的手势逐项点验（层级栈、遮罩、缓存复显）仍待人工确认；Android 同页等 0b-6。
- `Boot → HotUpdater.check` 仍待接，完成“改一行 bundle → CDN 热更生效”的最后一环。
- 8090 对外不可用只影响远端 CDN 实测；开发可用 SSH 隧道，发布前决定走 80/443 反代还是重新放行端口。
- 服务端 Testcontainers 后续需要 Docker 化 CI 环境再启用；本机无 Docker 时按任务书跳过。
