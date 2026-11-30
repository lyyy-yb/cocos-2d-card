# 部署清单（每次刷公网前逐项过）

> 部署口径：`main` 同源 jar + shared-config；服务器 `8.145.55.171`（`/srv/sanguo/`）。
> 详细服务器信息见 `docs/infra/服务器.md`；本地 E2E 见 `docs/infra/本地E2E.md`。

## 1. 构建前

- [ ] `git log --oneline -1` 确认 main HEAD 是要部署的提交；
- [ ] `cd serve && mvn -q test` 全量绿（当前 404+）；
- [ ] `cd app && npx vitest run` 绿；
- [ ] shared-config 与 main 一致（`git status shared-config/` 干净）——**const.xlsx 里 def_const 必须是 6000**（曾漂移到 20000，重导表会回退数值、打挂 checksum 基线，见 wave2b-integration §二）；
- [ ] **shared-config 用 `git archive` 干净导出**，不要直接拷工作树——本地 E2E 把防沉迷上限改成 600 分钟且不提交，拷工作树会把它带上公网（wave3c 起的规矩）。

## 2. 服务器侧

- [ ] 备份：`cp -r /srv/sanguo/app/shared-config /srv/sanguo/app/shared-config.bak-<旧版本号>`；jar 同理；
- [ ] 上传 jar + shared-config（scp）；
- [ ] **容器时区必须是 Asia/Shanghai**（compose `environment` 里 `TZ: Asia/Shanghai` + `JAVA_TOOL_OPTIONS: -Duser.timezone=Asia/Shanghai`）——
  2026-12-01 实测：容器默认 UTC 而 JDBC `serverTimezone=Asia/Shanghai`，活动窗口 `00:00+08:00` 被存成 `08:00`，
  签到活动 state=0「未开始」要晚 8 小时才开。所有时间窗功能（活动/签到切天/每日任务周期）都受影响。
  重建容器后 `docker exec sanguo-game-server date` 必须显示 CST；
- [ ] **`.env` 注入两个新变量**（首次/变更时）：
  - `GAME_OPS_TOKEN=<随机长串>`——运营令牌，`/api/mail/send` 需要它，未配置=发信关闭；
  - `REDIS_PASSWORD` 已在（Redis 部署时加过）；
- [ ] `docker compose restart game-server`；
- [ ] `/health` 检查：`configVersion` 与 shared-config 一致、`sqlVersion` 与 Flyway 一致（**不一致 = 版本闸门会拦服务**）；
- [ ] Flyway 迁移日志确认（当前到 **V26 wave5**：V20 商业化骨架 / V21 活动框架 / V22 guest 设备去重 / V23 商业化领取记录 / V24 活动三模板 / V25 装备实例与 equip.* 搬迁 / V26 聊天两表）；
- [ ] **`shared-config/version.json` 的 `sqlVersion` 必须等于本次最大迁移号**（当前 **26**）——`SqlVersionChecker` 启动期就比对，不一致会直接拦服务启动。

## 2.5 随配置一起生效、容易漏刷的三样

- [ ] **敏感词库 `shared-config/dict/sensitive-words.txt`**（225 条真词，wave5b）跟着 config 目录走——只换 jar 不换 config，聊天拦截还是旧词库；
- [ ] **`GAME_OPS_TOKEN`**：未配置 = 发信与模拟发货关闭（默认安全）；GM 角色鉴权上线前它是唯一的运营鉴权；
- [ ] **活动模板 `activity-template.json`**：SIGNIN 已随波 6 翻 `enabled=1`（签到合并落地，窗口 `SIGNIN_202612` 从 2026-12-01 起）；累充 / 兑换保持 0。**发布前核对一次** `SELECT COUNT(*) FROM activity_signin_record;`——预期 0（生产从未开过活动版签到，迁移是 no-op）；若非 0，按 `wave5-signin-merge-plan.md` §3.2 折叠规则单独处理，不要裸奔上线。

## 3. 部署后（必做，否则热榜是空的）

- [ ] **`POST /api/rank/rebuild`（cmd 1212 / REST `/api/rank/rebuild`，带运营身份）**——热榜只含"战力变动过"的玩家，上线瞬间老玩家都不在 Redis 里，榜会显示成"只有刚动过的人"（MiniMax 真 Redis 实测发现的）；
- [ ] 服务器 Redis 只绑 127.0.0.1：Java 进程同机直连 OK；Redis 不可用时排行榜**自动降级读 MySQL**（`source=MYSQL`，不挂服）；
- [ ] **聊天冷却 / 频控走 Redis**（wave5）：Redis 不通时按契约降级放行（不拦发言）——刷完发一条世界消息确认没有被误拦，再核 `chat_message` 落库；
- [ ] **部署后只做一次健康确认**，不做分钟级探测（2G 小机被探测与扫描吃穿内存的教训，见 `tools/ops/harden-server.sh`）。

## 3.5 商业化上线前（这一节的作用是「别把支付打开」）

- [ ] **`const.payment.enabled` 必须保持 `0`（关闭）**。关闭期间 `POST /api/commercial/order` 一律拒绝、`/api/commercial/mock-pay` 不生效，游戏**完整可玩**（不影响养成与主线）；
- [ ] 商业化**领取**接口（首充 / 月卡每日领 / 成长基金按等级 / VIP 权益 / 限时礼包）**不受这个开关限制**——开关管的是「买」，不是「领已买的」；已购玩家的权益必须能领；
- [ ] 权益奖励表 `commercial-benefit.json` 上线前必须由内容线填实 `dropId`：`dropId = 0` 的权益服务端会**明确拒绝领取**（不静默发空包）；
- [ ] 真接支付渠道前还要补：回调端的**金额字段与签名校验**、渠道订单号、`/api/commercial/mock-pay` 的运营令牌（`X-Ops-Token`）；当前 mock-pay 只供内测；
- [ ] 活动三模板（签到 / 累充 / 兑换）在 `activity-template.json` 里 `enabled=0` → **不注册活动实例**，客户端看不到入口。启用前先确认模板参数与内容线一致。

## 4. 客户端冒烟（模拟器或真机，直连公网）

- [ ] 登录 → 建号（或旧号）→ 大厅；
- [ ] 征战：主线挑战一场 → 「战报校验通过」；
- [ ] 征战：副本/试炼塔/世界Boss 各进一次（次数/等级锁按表）；
- [ ] 「任」任务中心四子页能开；「榜」排行榜能开；「邮」邮件能开；
- [ ] 客户端 term 显示无 `[词条N]` 占位。

## 5. 回滚

```bash
cd /srv/sanguo
cp app/game-server.jar.bak-<旧版本> app/game-server.jar   # 如配置也回滚：cp -r app/shared-config.bak-<旧版本> app/shared-config
docker compose restart game-server
curl http://127.0.0.1:8080/health   # 确认旧版本起来
```

> 数据库迁移是单向的：Flyway 回退**不自动**——若新迁移有数据破坏，需要手工恢复（部署前备份全库：`mysqldump sanguo > backup.sql`，容器内执行）。

## 6. 版本口径备忘

| 文件 | 含义 | 谁推进 |
|---|---|---|
| `configVersion`（shared-config/version.json） | 配置表版本——内容线每次出表 +1（如 0.20.0） | WorkBuddy |
| `sqlVersion`（同文件） | 必须等于 Flyway 最新迁移号（V26 → sqlVersion 26）——**每加一个迁移 +1**，否则服务起不来（SqlVersionChecker 拦） | 加迁移的一方（v2.2 起：Claude / WorkBuddy；MiniMax 已退出） |
| `clientVersion`（同文件） | 客户端资源包版本——热更清单比对用 | Claude |
