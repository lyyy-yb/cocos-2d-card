# 波 4b 集成报告

- 结论：**通过**。WorkBuddy `2c-wave4b`（C1~C5 出表）+ MiniMax `2a-wave4` 追加（服务器根治 + 契约/断言）+ Claude `1b-client-shell`（养成/装备/Spine/返回键）三线合入 main 零冲突；合并态 21 errors 全部为 MiniMax 测试临时表与 WorkBuddy 真表的撞车，已修；全门禁绿，四墙 12/12；**公网已刷到 `5d317e2`**（V25 上线，波 4 接口公网验证通过）。
- 日期：2026-11-30　main：`5d317e2`　MiniMax 本波后额度暂停，转两线制。

## 1. 合入内容

| 线 | 交付 |
|---|---|
| WorkBuddy `2c-wave4b` | **C1~C5 出表定案**：`card.max_star` 5→6；突破不提等级上限（const 文案修正）；装备第 4 部位 HELMET；装备分解口径表；40 张卡碎片 + 突破石 + 强化石进 item 表（12→58 行）；装备属性表（3 部位 × 3 阶）；词条 748→792；Spine 肢体分层 PoC（关羽） |
| MiniMax `2a-wave4` 追加 10 提交 | **服务器根治**：`hermes-agent` 即 Aegis 扫描引擎容器（2.74GB 镜像）——用户在控制台关定时扫描任务后，42 分钟越过复发窗口零异常（load 0.00 / health 3.6ms）；OOM 保护矩阵（业务 -500 / agent +500 / sshd -1000）；`schema-chat-friends.md` 聊天好友契约；products 形状断言；`verify-wave4-migration.sh` |
| Claude `1b-client-shell` | 卡牌养成面板（升星/突破/锁定/合成/分解，`available` 态正确）；装备页（四槽位含 HELMET / 套装 / 加成）；**BattleView 切 sp.Skeleton**（30 将骨架渲染 + 未量产静态 fallback 同屏验证）；剧情持久化；**安卓返回键**（根因：引擎把 KEYCODE_BACK 映射成 keyCode=8，9 轮出包钉死；1b-5 以来功能页内返回键一直无效） |

## 2. 合并态特有问题（已修，`36bba37`）

| # | 问题 | 根因 | 处置 |
|---|---|---|---|
| 1 | 21 errors：`配置表存在重复 key: shard.card10001` / `item.enhance.stone` | MiniMax 的 Equipment/CardGrowth 测试在 `prepareConfig()` 里**自造** item 行（写测试时内容线表还没有）；WorkBuddy C5 把同 key 出进真表 | 注入改幂等：真表已有的 key 跳过 |
| 2 | `card-growth starCost 有 5 项，应与 card.max_star=6 等长` | 测试自造 card-growth 5 档，但拷贝的真 const 已是 max_star=6（C1） | 测试表补第 6 档（断言只用第 1 档，不受影响） |
| 3 | `道具注册表应加载 12 件装备，实际 58` / `不该有草案以外的行` | ItemRegistry 测试把 item 行数写死 12、且排斥非装备行——与 C5 冲突 | 行数改为与 version.json 对齐；「草案 12 件全部在册」子集断言 |

**教训**：测试自造临时表是双刃剑——内容线未出表时能跑，出表后必撞。规矩：**测试注入必须幂等**（按 key 查存在），**不要把内容规模写死**（读 version.json 或用子集断言）。

## 3. 门禁终态

| 门禁 | 结果 |
|---|---|
| serve 全量 | **386/386**（+4：products 形状断言等） |
| 验收机器人四墙位 | **12/12 全绿**（C1 出表后墙位未漂） |
| lab `run-all` | **17/17**（新增 check-wave4b-content） |
| 契约 `verify-snapshot` | 25/25（baseline→`5d317e2`） |
| 客户端 `npm test` | 58 绿 |

## 4. 公网部署（`5d317e2`，2026-11-30 13:58）

| 项 | 结果 |
|---|---|
| Flyway | V25 `wave4_equip` 0.09s 零失败，now at v25 |
| `/health` | sql25 / 62 / 139 / 748→**792 词条** |
| 权益表 | `source=shared-config rows=7` |
| rank/rebuild | POWER/LEVEL/TOWER redis=true，20 人 |
| **波 4 接口** | `card/growth available=true star 0/6 nextStar{10 碎片,1000 银两}`（真表生效）；无碎片升星 → 明确拒绝 `shard.card10001 数量不足`；equip/card、equip/list 正常 |
| 备份 | jar/config `.bak-w4b-20261130` + 全库 dump `pre-w4b` |
| B1~B3 | B1 sqlVersion=25 ✓；B2 jar+config 同刷 ✓；B3 V25 搬迁 equip.* ✓（新号 0 件，存量号搬迁随迁移） |

## 5. 运维终局

MiniMax `2a-wave4-5` §9：**用户控制台关闭安全 agent 定时扫描 = 根治**（之前"手关容器 agent 再拉起"是因为没关任务本身）。服务器 load 0.00、四容器全绿。`tools/ops/` 留有看门狗/OOM 矩阵/抓现场脚本作为兜底。

## 6. 交接（MiniMax 暂停 → 两线制）

| 方 | 下一步（计划 v2.0 §7） |
|---|---|
| **WorkBuddy** | Spine 肢体分层量产（PoC 结论→批量）；波 5 内容（聊天/好友词条、新活动参数）；七日登录/签到两套口径合并建议 |
| **Claude** | 接服务端：聊天/好友按 `schema-chat-friends.md` 实现（WS 推送号段申请）；装备分解（口径表已出）；客户端：七日登录页、demo 复验补波 4 项；GM 功能清单 |
| 用户 | 阶段 3 前置：真机、软著材料、企业主体（支付 SDK/实名） |
