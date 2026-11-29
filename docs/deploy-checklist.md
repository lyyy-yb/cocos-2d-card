# 部署清单（每次刷公网前逐项过）

> 部署口径：`main` 同源 jar + shared-config；服务器 `8.145.55.171`（`/srv/sanguo/`）。
> 详细服务器信息见 `docs/infra/服务器.md`；本地 E2E 见 `docs/infra/本地E2E.md`。

## 1. 构建前

- [ ] `git log --oneline -1` 确认 main HEAD 是要部署的提交；
- [ ] `cd serve && mvn -q test` 全量绿（当前 594+）；
- [ ] `cd app && npx vitest run` 绿；
- [ ] shared-config 与 main 一致（`git status shared-config/` 干净）——**const.xlsx 里 def_const 必须是 6000**（曾漂移到 20000，重导表会回退数值、打挂 checksum 基线，见 wave2b-integration §二）。

## 2. 服务器侧

- [ ] 备份：`cp -r /srv/sanguo/app/shared-config /srv/sanguo/app/shared-config.bak-<旧版本号>`；jar 同理；
- [ ] 上传 jar + shared-config（scp）；
- [ ] **`.env` 注入两个新变量**（首次/变更时）：
  - `GAME_OPS_TOKEN=<随机长串>`——运营令牌，`/api/mail/send` 需要它，未配置=发信关闭；
  - `REDIS_PASSWORD` 已在（Redis 部署时加过）；
- [ ] `docker compose restart game-server`；
- [ ] `/health` 检查：`configVersion` 与 shared-config 一致、`sqlVersion` 与 Flyway 一致（**不一致 = 版本闸门会拦服务**）；
- [ ] Flyway 迁移日志确认（当前到 V18 wave1_align / V19 wave2 arena mail）。

## 3. 部署后（必做，否则热榜是空的）

- [ ] **`POST /api/rank/rebuild`（cmd 1212 / REST `/api/rank/rebuild`，带运营身份）**——热榜只含"战力变动过"的玩家，上线瞬间老玩家都不在 Redis 里，榜会显示成"只有刚动过的人"（MiniMax 真 Redis 实测发现的）；
- [ ] 服务器 Redis 只绑 127.0.0.1：Java 进程同机直连 OK；Redis 不可用时排行榜**自动降级读 MySQL**（`source=MYSQL`，不挂服）。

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
| `sqlVersion`（同文件） | 必须等于 Flyway 最新迁移号（V17 → sqlVersion 17）——**每加一个迁移 +1**，否则服务起不来（SqlVersionChecker 拦） | 加迁移的一方（MiniMax） |
| `clientVersion`（同文件） | 客户端资源包版本——热更清单比对用 | Claude |
