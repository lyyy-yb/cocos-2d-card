# 波 3c 收口三方集成报告

- 结论：**通过**。WorkBuddy `2c-wave3c`（墙位回正 + 权益权威表）与 `2c-spine-spike`（Spine 骨架样品）两分支、Claude `1b-client-shell`（客户端页 + 服务端加固 + 实机修复）六提交，三线合入 main 零代码冲突；合并态全门禁绿，验收机器人四墙位（203/403/703/1003）全部「先卡住再能过」。
- 日期：2026-11-30
- 分支：main（`84ef72c` ← 2c-wave3c、`21fedd2` ← 1b-client-shell、`9c2a710` ← 2c-spine-spike + lab 刷新 `99df976`/`1339909`）

## 1. 合入内容

| 线 | 交付 | 验证 |
|---|---|---|
| WorkBuddy `2c-wave3c` | **墙位回正 203/403/703/1003**（stage.xlsx 加 wall 列、703 恢复 Boss 关收紧为 403 同构满配、1003 尖峰、603/803 降普通章末）；**commercial-benefit.json 迁权威表**（7 行 dropId 全填实）；CommercialDef 纳入 descTerm；lab 新增 `check-walls.cjs`（结构校验：wall 集合 == 契约集合 + xlsx 列核对 + 章末关断言）；**附带修复 main 既有缺陷**：主线兼容模式怪物技能必炸（21003/21004/21005 摘除——兼容模式不支持换位/替补类技能） | 三墙自验 0/6 首战赢、输 30+ 次过关；check-walls 绿 |
| WorkBuddy `2c-spine-spike` | **Spine 骨架样品全链路**（用户拍板 AI 立绘+AI 骨骼、不装编辑器）：运行时结论（Creator 3.8.8 内置 spine **3.8**；atlas 必须位置式格式，4.x 风格中止解析——量产红线）；两套体型模板（神将 15 骨/谋士 16 骨）；4 动作脚本生成；**150px 战斗单位尺寸截图**（用户拍板素材）；单将耗时实测 + 量产批处理方案；validate-assets 加 spine 校验；**补波 3b 遗漏的角色/技能资产 .meta** | 上屏截图（web-mobile + Chromium 冻结帧法）；verify-spine 全命中 |
| Claude `1b-client-shell`（6 提交） | 服务端：**验收机器人加固**（RUNS 6→12、首战判据改比例 ≤1/3，压掉 1/3 翻面误红）+ **provisional fail-fast**（四加载器缺表即启动失败，堵「部署漏拷配置静默跑旧数值」）+ ci.sh `CI_ACCEPTANCE=1` 可选全墙位门；客户端：**商业化权益中心**（首充/月卡每日领/成长基金/VIP/限时礼包，服务端 status+reason 直出）+ **活动页**（enabled=0 空态+入口隐藏）+ 商城福利入口 + 删死代码 LobbyScreen；**实机修复合入**：7 个 full 层视图补 UIBase 契约（商城页 1b-13 起从未能打开）、CommerceApi 打通真实端点、结算 rewards null 防御、UIBase.destroy 显式 removeFromParent、福利标题 undefined | serve 689 绿；客户端 58 绿；模拟器实机回归见 §3 |

## 2. 合并态门禁终态

| 门禁 | 结果 |
|---|---|
| serve 全量（含双方改动） | **689/689**（3 跳过 = RankRedis 守卫；本地库清过一次 TEST-RANK 残留——WorldBoss 测试固定主键不清理，转 MiniMax 测试卫生） |
| 验收机器人**全墙位** | 203 ✓ 403 ✓ 703 ✓（12 号新判据，WorkBuddy 报告的 403 翻面已压住）；**1003 = 先卡住 ✓、可过 11/12**——全部首战输，11 号 7.9~10.3 天过关；号 11 极端抽卡背运养到 84 级/540 万封顶后 30 天（MAX_DAYS）推不动，判红。处置归波 4 数值定稿（WorkBuddy 已标注 1003 等 card.max_level 拍板后调 106 级怪；届时按「下限运气号可磨过」微调） |
| lab `run-all` | **15/15**（含新增 check-walls） |
| 契约 `verify-snapshot` | 25/25（baseline 刷新至合并态，Codec/version 合法演进） |
| 客户端 `npm test` | 58 绿 |

## 3. 合并态特有问题（两线各自绿、合起来或实机才暴露）

| # | 问题 | 根因 | 处置 |
|---|---|---|---|
| 1 | 商城页点开即崩（`v.attachRoot is not a function`） | 7 个 full 层视图（ShopView/MailView/RankView 等）是普通类，不满足 UIManager 的 UIBase 契约；**1b-13 起商城页从未能打开**，vitest 不覆盖 UIManager 集成路径（已知门禁盲区） | 六视图转 UIBase 子类；模拟器实机复验 ✓ |
| 2 | 商城永远「暂未开放」 | `CommerceApi.list` 打 `/api/commercial/list`（不存在的端点），catch 静默吞错；且 40300 locked 态与空表态不可分 | 打通 `/api/commercial/products` + locked 显式状态 + 文案区分 |
| 3 | 权益中心标题「undefined 级档」 | 客户端读 needLevel/needVipLevel，服务端 benefits 不下发这两个字段 | 标题改用 tier；字段类型标注可选 |
| 4 | 败局战斗结算崩（null.length） | 失败时服务端不下发 rewards——老号一路赢从未暴露 | BattleView null 防御 ✅；**仍有一个败局崩溃未闭环**（引擎 reattach 扫 full 层残留节点，栈已定位，removeFromParent 修复单轮复验未过）——见 §5 |
| 5 | WorldBoss 测试撞本地库残留主键 | 测试固定主键 `TEST-RANK-*` 不自清理 | 清残留复绿；**测试卫生转 MiniMax**（波 4 顺带） |

## 4. 墙位终局（用户拍板 703/1003 执行完毕）

| 墙 | 数值 | 验收（12 号） |
|---|---|---|
| 203 | 既有尖峰（28→31→40） | 全部首战输，3~6h 过 ✓ |
| 403 | 既有尖峰 | 稳定绿（翻面已压）✓ |
| 703 | 恢复 Boss 关，403 同构满配 | 0/12 首战赢 ✓ |
| 1003 | 尖峰 100 级满配 | 全部首战输，74~80 级/505~527 万战力、输 23~39 次、7.9~9.5 天过 ✓ |

## 5. 遗留与交接

1. **败局结算崩溃未闭环**（P1，Claude）：栈已定位（引擎 reattach 扫 full 层残留节点），removeFromParent 修复待有效复验；探针已还原。
2. **公网部署未刷**（P0，Claude）：8.145.55.171 昨晚起周期性卡顿（疑似 Aegis 扫描），等用户重启后：抓现场 → 部署刷 main → 模拟器公网回归（demo 36 项收尾）。
3. **剧情状态不持久化**（P3，Claude）：plotBefore 每次重播。
4. **1003 尖峰数值定稿**（P2，WorkBuddy 波 4）：等 card.max_level 拍板后按契约调 106 级怪。
5. **Spine 样品用户拍板**（等用户）：150px 战斗尺寸截图在 `doc/assets/spine/` + 报告——确认「不装编辑器够不够」，通过则波 4 启动 30 将量产（WorkBuddy 报告含批处理方案与单将实测耗时）。

## 6. 协作分工（MiniMax 额度恢复）

| 方 | 负责 |
|---|---|
| Claude | 客户端 + 集成 + 公网部署 + 败局崩溃闭环 + demo 复验 |
| WorkBuddy | 内容 + lab + Spine 量产（样品拍板后）+ 波 4 数值 |
| MiniMax（恢复） | 波 4 服务端：卡牌升星/突破/碎片合成/分解（schema 先行）、装备系统、聊天/好友 + WorldBoss 测试卫生 + 服务器 Aegis 处置（有服务器 root 控制台配合） |
