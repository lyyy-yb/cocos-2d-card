# 1b-7 波 1 客户端：征战页 + 任务页 + cmd 分配提案

- 结论：**完成**。征战页四子页签（主线全功能保留；副本/试炼塔/世界Boss 入口与页面结构就位，等契约冻结接数据）；任务页上线（真实 1020/1021 数据）；新系统 cmd 分配提案 10 个供评审。
- 分支：`1b-client-shell`（基线 main `28162a1`）

## 1. 交付

| 项 | 内容 |
|---|---|
| 征战页 | 关卡 tab 改造：子页签「主线 / 副本 / 试炼塔 / 世界Boss」。主线保留关卡列表+挂机+主线任务面板；其余三页为入口卡（名称/说明/开放状态），服务端契约冻结后接数据 |
| 任务页 | `TaskView`（full 层）：任务链状态点（order/total）、当前任务卡（词条文案/进度条/奖励）、领取（1021）自动接下一环、领取失败业务错误直接展示 |
| 入口 | 大厅 header 新增 `btn:task`（prefab-spec 同步，重新生成 ui-lobby.prefab） |
| 素材 | 全部用 §2.6 框架层素材（panel-dialog/bg-citygate/tab chips），无灰模 |

## 2. cmd 分配提案（10 个，供 MiniMax 评审后进分配表）

按 0a-5 分配惯例系统分段（追加不改动）。**客户端不预置这些 cmd 常量**——等服务端实现冻结后由 MiniMax 确认号段，客户端再接入（避免两头猜）。

| cmd | 系统 | name | 建议形状 |
|---|---|---|---|
| 1120 | 签到 | SIGNIN_INFO | GET：月历+已签天数+今日可签 |
| 1121 | 签到 | SIGNIN_DO | POST：签到（幂等 rid） |
| 1130 | 成就 | ACHIEVEMENT_LIST | GET：列表+进度+可领 |
| 1131 | 成就 | ACHIEVEMENT_CLAIM | POST：领取（幂等 rid） |
| 1140 | 副本 | DUNGEON_LIST | GET：3 类型×难度层数+剩余次数 |
| 1141 | 副本 | DUNGEON_CHALLENGE | POST：开战（走 1060 同款战报形状） |
| 1150 | 塔 | TOWER_INFO | GET：当前层/最高层/记录 |
| 1151 | 塔 | TOWER_CHALLENGE | POST：开战（同上） |
| 1160 | Boss | WORLDBOSS_INFO | GET：Boss 状态/我的伤害/排行 |
| 1161 | Boss | WORLDBOSS_CHALLENGE | POST：开战（同上） |

> 副本/塔/Boss 的挑战若复用 1060 BATTLE_CHALLENGE（stageId 段区分 + mode 参数），则 1141/1151/1161 可省——**由 MiniMax 拍板**：要么独立 cmd，要么 1060 加 mode。客户端两条路都已预留（BattleView 复用，只差数据层）。

## 3. 验证

- vitest 58 passed / 6 skipped
- Android 构建 exit 36 + 模拟器目检（征战子页签/任务页截图随报告提交）

## 4. 移交与依赖

1. MiniMax：确认 §2 的 cmd 号段（或提出修改），波 1 服务端实现后 fixtures 录制；
2. WorkBuddy：词条（descTerm 100 系）随任务词条缺口任务补齐；
3. 客户端待办：副本/塔/Boss 数据层接入（等 §2 冻结）、tab 图标显示修复（1b-6 遗留）、武将列表卡片化（波 1 内）。
