# 波 2 收口三方集成报告

- 结论：**通过**。两线零真实交集合入；两个合并态特有问题（provisional 复活、mail 双层门测试属性）已修；全量 594/594 + 验收机器人绿。
- 日期：2026-11-29
- 分支：`integration/wave2b`（`2a-wave2b` → `2c-wave2b` → 修复）

## 1. 合入内容

| 线 | 交付 | 验证 |
|---|---|---|
| MiniMax `2a-wave2b` | 擂台收口（provisional 删除、只读内容线 arena.json；**机器人阶梯改为玩家战力的纯函数**——中期玩家不再"一个都匹配不上"）；**WS cmd 16 个全部迁移**（`wave1.proto` + router，16 个全 code=0，幂等实测）；**真 Redis 实测**（ssh 隧道 db15，写/读/rebuild 全通，并列名次与 MySQL 一致）；每日任务周期接缝（计数窗口=周期窗口，红测反证 3/3）；mail 鉴权负向测试 15/15；**修正 FORBIDDEN 错误码撞号**（40300→40302，40300 已是 FEATURE_LOCKED——我上轮的错） | 擂台 10/10、mail 13/13 |
| WorkBuddy `2c-wave2b` | 经验副本 9 档 exp；等级经验曲线 4 常量；装备道具草案（独立表，待服务端放开）；Boss `damageTierThresholds`；**enemyPower 表值统一到现算**（9 行）；擂台档位词条；**顺手修 `const.xlsx` 里 `def_const` 还是 20000 的漂移**（再导表会回退我的数值、打挂 checksum 基线） | lab 10/10、词条 432 |

## 2. 合并态特有问题（两线各自绿、合起来红）

| # | 问题 | 根因 | 处置 |
|---|---|---|---|
| 1 | Arena `configComesFromContentLineAuthority` 红：jar 内 provisional `wave2/arena.json` 复活 | MiniMax 在 `2a-wave2b` 删了它，但 main 上经上轮合并带入了同名文件 → 合并保留 | `git rm` 源文件 + 清 `target/classes` 残留 |
| 2 | Mail ops token 4 个"正确令牌应放行"用例红 | 测试 `@SpringBootTest` 未设 `game.ops.mail-send-enabled`（MiniMax 自己的开关，默认关），合并态下正确令牌过了令牌门被开关拦 | 测试属性补 `mail-send-enabled=true`（双层门语义不变） |

## 3. 门禁终态
服务端 **594/594**（+35）/ 验收机器人 ✅ / 客户端 58 / lab **10/10** / 词条 432 / 资产 7。

## 4. 上线清单新增（MiniMax 本轮发现）
- **部署后必须按服 `POST /api/rank/rebuild`（cmd 1212）**——热榜只含"战力变动过"的玩家，上线瞬间老玩家不在 Redis 里，榜会显示成"只有刚动过的人"。
- `game.ops-token` 服务器 `.env` 注入 `GAME_OPS_TOKEN`（未配置=发信关闭）；`game.ops.mail-send-enabled` 默认 false。
- 签到仍是自然日口径，与每日任务 05:00 周期在 00:00~05:00 错开一天——内容线短期避免在每日任务里用 `SIGNIN` 条件。

## 5. 遗留（owner 已标）
- 经验曲线服务端接入（`grantExp` 推进 `player.level` + 等级榜写点）→ **MiniMax**（E4 提单 wave2b-content-gaps §2）
- 装备道具启用（放开 drop key 校验）→ **MiniMax**（§3）；启用后 WorkBuddy 删草案判据
- Boss 伤害分档切换 → **MiniMax 决定**（§5）
- `ArenaDef` Javadoc 过期 drop id → **MiniMax**
- guest 冷启新号（device 未去重）→ **MiniMax**
- 签到口径与每日任务对齐 → **WorkBuddy + MiniMax 共同**（下轮）
- 客户端「还差多少经验」→ **Claude**（sync-config 加 const 表或服务端下发）
