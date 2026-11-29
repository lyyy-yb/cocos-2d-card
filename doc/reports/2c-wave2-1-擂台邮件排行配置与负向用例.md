# 2c-wave2-1：擂台/邮件/排行榜配置与并发幂等负向用例

- 日期：2026-11-29
- 分支：`2c-wave2`（从 `2c-wave15` `fea557c` 展开，携带波 1.5 词条合并成果）
- 范围：内容表 + 词条 + drop + lab 负向用例；未改 `app/**`、未改生产 `serve/**`

## 1. schema 先行

MiniMax 在 `2a-wave2` 工作树起草了 `doc/contracts/wave2-arena-mail-rank.md`（当时未提交）。
内容线评审后输出 `doc/contracts/schema-wave2-content-review.md`，冻结三张表的字段：

- `arena.json`：沿用草稿 §1.3，补 `descTerm`；`modeId=41` 与新增 `battle_mode` 一致（只追加）；
- `mail.json`：草稿只有 DB 表，没有配置表——补 3 行模板（code/titleTerm/bodyTerm/dropId），邮件正文不留在服务端常量；
- `rank.json`：草稿只有 Redis key，没有配置表——补 4 榜展示名与名次奖励，真相仍在 MySQL/Redis。

内容线裁决：机器人 ±30% 战力分档可用；赛季按 `arena_season.start_at` 起算、7 天只描述长度；
一个 dropId 一个附件；并列名次按 playerId 升序稳定；`seasonRewardDropIds` / `rewardDropIds` 数组顺序 = 名次档。

## 2. 交付内容

| 文件 | 内容 |
|---|---|
| `shared-config/arena.json` | 1 行：`seasonDays=7`、`dailyCount=5`、±30% 匹配、`winScore=10`/`loseScore=-2`、胜负/赛季 drop、机器人阶梯 100000/20000×20、`modeId=41` |
| `shared-config/mail.json` | 3 行模板：ARENA_SEASON_REWARD / RANK_SEASON_REWARD / SYSTEM_NOTICE |
| `shared-config/rank.json` | 4 行：POWER / LEVEL / TOWER / BOSS_DAMAGE，四档名次奖励 |
| `shared-config/term.json` | 412 → **424** 行，新增 18501~18502 / 18511~18516 / 18521~18524 |
| `shared-config/drop.json` | 228 → **237** 行，新增 9830~9838（9801~9820 已被波 1 占用，改号后重导） |
| `config-excel/term.xlsx` / `drop.xlsx` | 源表同步追加，经 `ExportMain` 全量 staging 校验后写回 |
| `version.json` | term 424 / drop 237；configVersion 0.20.0 不变 |

> 所有新增词条均被三张新表引用，`orphanTerms` 仍为 0；测试中的 `waveContentTermRefs()` 已把 arena/mail/rank 与 `bodyTerm` 纳入扫描。

## 3. 并发/幂等负向用例（lab）

`lab/fixtures/wave2-negative/cases.json` 三条：

1. `arena.challenge.duplicate-rid`：同一 rid 重放 2 次 → 同一 battleId、积分只变一次；
2. `mail.claim.replay`：同一 rid 重放 2 次 → 结果逐字段等价、附件只入账一次；
3. `rank.season.reset`：上一季分数不得泄漏到新季，同分按 playerId 升序稳定。

`lab/runners/wave2-negative/wave2-negative-runner.cjs`：
- 默认 **contract-only**：校验用例结构、rid 唯一、不变量声明、配置字段齐全（零依赖）；
- 设 `LAB_WAVE2_BASE_URL` 后切 **contract+live**：对 arena/mail 真实重放同一 rid，用稳定序列化逐字段比对响应；
- 报告 `lab/reports/latest/wave2-negative.json`。

`lab/runners/check-wave2-content.cjs` 常驻校验三张表的字段、词条类型、drop 引用与赛季口径。
`run-all.cjs` 从 7 项扩到 **9 项**。

## 4. 验证

| 门禁 | 结果 |
|---|---|
| `node lab/runners/check-wave2-content.cjs` | OK |
| `node lab/runners/check-term-coverage.cjs` | OK，424 条全部可解析 |
| `node lab/runners/wave2-negative/wave2-negative-runner.cjs` | OK（contract-only） |
| `mvn -pl config-loader test` | 通过 |
| `node lab/runners/run-all.cjs` | **9/9 通过** |

## 5. 交接

1. MiniMax 需回写确认 `mail.json` 的 `code`、`rank.json` 的 `rewardDropIds` 字段名逐字一致；草稿仍未提交，内容表按评审稿先行落地。
2. 服务端波 2 实现后，用 `LAB_WAVE2_BASE_URL` 重跑负向 runner，把 contract-only 升级为 contract+live。
3. Redis 接入与榜单重建仍属 MiniMax；内容线只提供展示名与奖励。
