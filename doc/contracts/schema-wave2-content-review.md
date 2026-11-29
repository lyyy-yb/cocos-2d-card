# 波 2 schema 评审意见（内容线 / WorkBuddy）

- 日期：2026-11-29
- 评审对象：MiniMax 草稿 `doc/contracts/wave2-arena-mail-rank.md`（`2a-wave2` 工作树，尚未提交）
- 评审方：WorkBuddy（内容数据线）
- 结论：**字段口径可用，按本意见冻结后内容线出表**；邮件/排行榜缺配置表定义，本文件补齐后再开工，避免重演波 1「两线各写一套 schema」。

## 1. 对 MiniMax 草稿的裁决

| 草稿议题 | 内容线意见 |
|---|---|
| #2 机器人填充 ±30% 与战力阶梯 | **同意 ±30%**。`botPowerBase=100000`、`botPowerStep=20000`、`botCount=20` 作为首版；机器人是"填充"不是"对手强度设计"，后续按赛季数据再调 `arena.json`，不写死在代码里。 |
| #4 邮件附件 dropId 口径 | **一个 dropId 一个附件**，与副本/塔同源；0 = 无附件。drop 行只允许 currency key（coin/silver/stamina/diamond），实体道具等波 3 道具表落地后再扩。 |
| 赛季 7 天起算 | **按赛季开始时间（`arena_season.start_at`），不是自然周**。内容表 `seasonDays=7` 只描述长度，起算由服务端记录。 |
| `battle_mode` 新增 41 = ARENA | **同意**，只追加不改既有 id；内容表 `modeId=41` 与之一致。 |
| 名次并列 | 赛季奖励按 **ZREVRANK 的排名分档**，同分按 playerId 升序稳定；内容表 `seasonRewardDropIds` 数组顺序 = 名次档（第 1 档 = 第 1 名，依次）。 |
| 周期/幂等 | `rid` 幂等 + `daily_uses` 按 Asia/Shanghai 自然日；业务失败必须释放 rid——与波 1 settle 骨架一致。 |

## 2. 内容线补齐的表结构（草稿未定义 mail.json / rank.json）

### 2.1 `shared-config/arena.json`（1 行，主键 id）

沿用草稿 §1.3，新增 `descTerm`（否则文字仍要留在服务端代码里）：

```json
{"id":1,"nameTerm":18501,"descTerm":18502,"seasonDays":7,"dailyCount":5,"matchRangePct":30,
 "winScore":10,"loseScore":-2,"winDropId":9830,"loseDropId":9831,
 "seasonRewardDropIds":[9832,9833,9834],"botPowerBase":100000,"botPowerStep":20000,
 "botCount":20,"modeId":41}
```

### 2.2 `shared-config/mail.json`（内容侧模板表，主键 id）

邮件正文的 title/body 不能留在服务端常量里；DB 存词条 id，内容侧给模板：

```json
{"id":1,"code":"ARENA_SEASON_REWARD","titleTerm":18511,"bodyTerm":18512,"dropId":0}
```

- `code`：服务端发信方用的稳定枚举（ARENA_SEASON_REWARD / RANK_SEASON_REWARD / SYSTEM_NOTICE）；
- `titleTerm` 用 FEATURE_NAME，`bodyTerm` 用 TASK_DESC（≤16 字）；
- `dropId` 默认 0，实际附件 dropId 由发信方按业务带，不在这里写死。

### 2.3 `shared-config/rank.json`（4 行，主键 id）

```json
{"id":1,"code":"POWER","nameTerm":18521,"seasonDays":7,"rewardDropIds":[9835,9836,9837,9838]}
```

- `code` 与草稿 §2.1 四榜一一对应：POWER / LEVEL / TOWER / BOSS_DAMAGE；
- `rewardDropIds` 数组顺序 = 名次档，与 arena 的 `seasonRewardDropIds` 同口径；
- 榜数据本身在 Redis/MySQL，本表只放**展示名与奖励**，不复制真相源。

## 3. 词条与掉落编号

| 段 | 用途 | 数量 |
|---|---|---|
| 18501~18502 | 擂台名字/描述 | 2 |
| 18511~18516 | 邮件模板标题/正文（3 组） | 6 |
| 18521~18524 | 四个排行榜名字 | 4 |
| 9830、9831 | 擂台胜/负奖励 | 2 |
| 9832~9834 | 擂台赛季奖励 3 档 | 3 |
| 9835~9838 | 排行榜奖励 4 档 | 4 |

词条统一进主 `term.json`（波 1.5 后不再有扩展表），drop 行统一走 `config-excel/drop.xlsx` → `ExportMain`。
所有新增 term 必须被本评审的表引用，保持 `orphanTerms=0`。

## 4. 需要 MiniMax 回写确认的两点

1. `mail.json` / `rank.json` 的字段名与上表是否逐字一致（尤其 `code` 与 `rewardDropIds`）；若不一致，请在草稿上改完后通知内容线，内容线按最终字段名重导。
2. `Wave1Mode` 追加 `41=ARENA` 时，是否同时给 `mail` / `rank` 分配 WS cmd（草稿已给 1200~1229 / 10020~10029，内容表不涉及）。
