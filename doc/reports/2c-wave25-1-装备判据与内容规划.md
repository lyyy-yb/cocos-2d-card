# 波 2.5 内容补缺与规划（分支 2c-wave25）
> 基线：main `d84f0ac`。边界：`app/**`、`serve/**` 零改动；所有新内容走 doc/lab 或草案文件，不碰权威数值表。

## 1. 装备判据切换
`shared-config/equip-rollout.json` 新增显式开关，`lab/runners/check-wave2b-content.cjs` 按状态切换判据：
- `PENDING_SERVER_REGISTRY`（当前）：正式 `drop.json` 仍只含货币，草案只校验引用完整性；
- `ENABLE_EQUIP_DROPS`：正式 `drop.json` 的 9213~9218 必须逐行等于草案，其余行仍只含货币。

两种状态都实测通过（ENABLED 态用临时副本模拟后已恢复现场）。**MiniMax 尚未放开 ItemKeys/ConfigValidator**，所以开关目前停在 PENDING，正式表未写装备键；启用步骤见 `doc/contracts/wave2b-content-gaps.md` §3。

## 2. 签到口径建议
签到走自然日 00:00（`SigninService.today()`），每日任务走 05:00（`DailyPeriod`）。当前 `daily-task.json` 无 `SIGNIN` 条件，接缝惰性。内容侧建议：**保持现状，不给每日任务加 SIGNIN，签到也不改 05:00**；`check-wave1-content.cjs` 加禁令焊死接缝。若将来要加 SIGNIN 型任务，先由 MiniMax 改签到口径（见 `doc/contracts/wave25-signin-period.md` §4）。

## 3. 主线 5~10 章规划（草案，未进表）
18 关（501~1003），第 3/4 道墙定在 **703/1003**（第 2 道墙 403 不动）。推荐战力由 `lab/tools/StagePowerProbe.java` 现算：703=4,632,721、1003=6,563,907，章内单调递增。
机器可读草案 `doc/assets/mainline-5-10-proposal.json`，契约 `doc/contracts/wave25-mainline-5-10-plan.md`。**未写进 `stage.json`**：MiniMax 的 BattleMode 扩展未落地，先进表会占死墙位、影响 203/403 验收基线。

## 4. 30 卡 / 60 技能号段 + 视觉签名扩
号段只申请不改权威表：roleId 10011~10040、personId 511~540、skillId 20301~20360，四类词条共 180 个 id 均验证未占用。30 条角色视觉签名 + 60 条技能图形签名已同步到 `tools/asset-pipeline/art-signatures.cjs` 与 `doc/assets/ART-STYLE.md` §5.2/§5.3。因为 `role.json` 没这些行，提示词构建器不会生成"引用不存在卡"的资产——这是刻意设计。清单 `doc/assets/wave3-id-ranges.json`，契约 `doc/contracts/wave25-id-ranges.md`。

## 5. 验证
| 项 | 结果 |
|---|---|
| `node lab/runners/run-all.cjs` | **11/11 通过**（新增 check-wave25-plan） |
| `node lab/runners/check-wave25-plan.cjs` | 18 关号段/战力/签名全覆盖通过 |
| `node lab/runners/check-wave2b-content.cjs` | PENDING / ENABLED 双态均通过 |
| `mvn -pl config-loader test` | 通过 |
| `node tools/asset-pipeline/validate-assets.cjs` | 七项全过 |
| 全量 `mvn test` | DB 集成用例在 main 基线同样失败（本机无 MySQL），与本包无关；非 DB 用例通过 |

## 6. 交接
1. MiniMax：放开装备注册后置 `equip-rollout.status=ENABLE_EQUIP_DROPS` 并写回 6 行 drop；2. MiniMax：确认 703/1003 的 BattleMode modeId，内容线再进 stage.json；3. Claude：客户端同步时注意 wave25 未改权威表，配置版本不变。
