# 波 4 集成报告

- 结论：**通过**。MiniMax `2a-wave4`（5 提交）与 WorkBuddy `2c-wave4`（1 提交）合入 main 零冲突；合并态 711 测试绿、lab 16 runner、契约 25/25、客户端 58；**验收机器人四墙位 12/12 全绿**（1003 数值定稿后，之前 30 天卡死的极端非酋号 9.0 天过关）。
- 日期：2026-11-30　main：`cd6ef5c`

## 1. 合入内容

| 线 | 交付 | 验证 |
|---|---|---|
| MiniMax `2a-wave4` | **卡牌养成服务端**（升星/突破/碎片合成/分解/锁定，schema 先行 `schema-card-growth.md`）+ **装备系统服务端**（注册表/穿戴/强化/套装，`schema-equipment.md`，**V25 迁移**搬迁存量 equip.*）+ 测试卫生（固定主键测试 @AfterEach 自清理）+ **服务器 Aegis 根因与加固脚本**（`tools/ops/harden-server.sh` / `watch-memory.sh` / `capture-aegis-scene.sh`） | 新增 22 测试；schema 两单已评审 |
| WorkBuddy `2c-wave4` | **Spine 30 将量产**（AI 整图 60 张 0 失败 24.8 分钟；切件/建骨/校验/装包 30 将 2 分 12 秒；Creator 构建 exit 36；不装编辑器路线沿用）+ **1003 数值定稿**（`card.max_level` 1→106，1003 六怪 106 级）+ descTerm 联调 + lab `check-descterm` runner | 量产 EXIT=0；1003 自验 |

## 2. 合并态门禁

| 门禁 | 结果 |
|---|---|
| serve 全量 | **711/711**（+22；3 跳过 = RankRedis 守卫） |
| 验收机器人四墙位 | **203 ✓ 403 ✓ 703 ✓ 1003 ✓（12/12）**——1003 定稿后 12 号全部先卡住、9.0~12.6 天过关（号 11 从"30 天卡死"→9.0 天） |
| lab `run-all` | 16/16（新增 check-descterm） |
| 契约 `verify-snapshot` | 25/25（baseline→合并态，version.json sqlVersion 25 合法演进） |
| 客户端 `npm test` | 58 绿 |
| 版本对齐 | sqlVersion=25 = 最大迁移 V25 ✓ |

## 3. 合并态特有修复（集成方）

| 问题 | 根因 | 处置 |
|---|---|---|
| 商城列表永远为空（合并态） | 服务端 `/api/commercial/products` 返回 `{items, paymentEnabled}`，客户端 `CommerceApi.list` 读 `.rows`——WorkBuddy 交接项点名；两线各自绿（客户端对 40300 路径测过，服务端字段测试过），合起来形状不齐 | `CommerceApi` 读 `items`（保留 `rows` 别名）+ 40300 显式映射 `paymentEnabled=false/locked`；`ShopView` 以 `paymentEnabled===false` 判锁定态（`cd6ef5c`） |
| 单模块跑 AcceptanceTest 起不来 | `NoClassDefFoundError: CardGrowthDef`——MiniMax 在 config-loader 加了新 Def，`-pl game-server` 单模块跑用的是旧 config-loader jar | `mvn -pl config-loader install` 后全绿；**集成/验收脚本注意：有 config-loader 改动时须 `-am` 或先 install** |
| 本地 E2E 防沉迷改值挡住合并 | 工作树 const.json 有本地测试态 | 带标签 stash 合并后放弃恢复（合并态 const 为权威值，本地测试时再临时改） |

## 4. 运维结论修正

demo 复验报告 §3 原判「阿里云防护对本机 IP 连接级拦截」**撤回**——MiniMax `2a-wave4-5` 以内核日志（`cpuset=aegisMonitor` OOM）+ 内存看门狗实跑锁定：**Aegis 扫描容器单次 1.27GB 吃穿 2G 内存**，重启后 34 分钟复发，手关容器后 agent 再拉起。处置脚本已入库（看门狗 + agent slice MemoryMax=300M + sshd OOM 保护），**待用户授权后上服务器执行**（`tools/ops/harden-server.sh`，先 scp `watch-memory.sh` 到 /root/）。

## 5. 部署阻断项（MiniMax §7.2，下次刷公网必查）

- B1 部署包 `version.json` 必须 `sqlVersion=25`（V25 迁移随 jar 走）
- B2 jar 与 shared-config **必须同刷**（迁移与版本号同进，否则 SqlVersionChecker 拒启）
- B3 V25 自动搬迁存量 `player_item` 的 `equip.*`；搬迁后装备走 `/api/equip/list`，**客户端配套未做**（波 4 客户端任务）

## 6. 待内容线拍板（MiniMax §7.3 → WorkBuddy）

C1 星级上限（const=5 vs 注释 0~6）；C2 突破是否提等级上限（缺 const）；C3 装备第 4 部位 HELMET；C4 装备分解口径（本波不做）；C5 碎片/突破石/强化石 key 约定（`shard.card<roleId>` / `item.breakthrough.stone` / `item.enhance.stone`）——内容线出表前服务端返回「未开放」不 500（R1）。

## 7. 交接

| 方 | 下一步 |
|---|---|
| Claude（波 4 客户端） | ① 卡牌养成 UI（升星/突破/合成/分解）接 MiniMax 接口；② 装备页（4 部位/穿戴/强化）接 `/api/equip/*`；③ BattleView 单位槽切 `sp.Skeleton`（30 将已量产，保留静态图 fallback）；④ 商城页在公网开支付开关的测试环境复验 items 形状 |
| WorkBuddy | ① C1~C5 拍板后出表（碎片/突破石/强化石/装备属性）；② Spine 4 层 rig 局限（仅躯干/头/武器）——肢体动画需补分层件或装编辑器，触发条件见样品报告 |
| MiniMax | ① 服务器加固执行（等用户授权）；② 聊天/好友（MVP 社交剩余）波 5 |
| 用户 | ① 授权 `harden-server.sh` 上服务器；② 下次刷公网按 B1/B2/B3 |
