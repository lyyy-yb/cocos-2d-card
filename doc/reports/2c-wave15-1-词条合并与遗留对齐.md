# 2c-wave15-1：词条合并与波 1 遗留对齐

- 日期：2026-11-29
- 分支：`2c-wave15`（基线 main `191c818`）
- 范围：内容线词条/内容表 + lab 校验；未改生产 `serve/**` 业务实现、未改 `app/**`

## 1. 背景

波 1 集成报告 §4 遗留 6：「`term-wave1.json` 未被 ConfigLoader 合并，词条覆盖校验单独读它，客户端 `term()` 解析不到」。
客户端构建脚本 `app/tools/sync-config.cjs` 只同步 `term.json`，因此波 1 的 200 条扩展词条在客户端永远缺位。

## 2. 词条合并

| 项 | 处置 |
|---|---|
| `shared-config/term.json` | 212 → **412** 行，id 18001~18497 全部并入，无重复 id |
| `config-excel/term.xlsx` | 按 4 列（id/zh/exZh/type）追加 200 行，源表与 JSON 同源 |
| 导出链路 | `mvn -pl config-pipeline exec:java -Dexec.mainClass=com.game.pipeline.ExportMain`（仅 term）重导，全量 staging 校验通过 |
| `shared-config/version.json` | term 行数声明 212 → 412；configVersion 0.20.0 不变（纯文案补齐，不改战斗结算） |
| `shared-config/term-wave1.json` | **已删除**，消除双份真相 |
| `lab/runners/check-term-coverage.cjs` | 只读主 `term.json`，与客户端解析对象一致 |
| `lab/runners/check-wave1-content.cjs` | 同上，不再读扩展文件 |

服务端生产代码未改：合并后 `ConfigValidator.orphanTerms` 会把这 200 条判为孤立（波 1 七张表尚未进入 `SharedConfig`）。
处置方式是**只改测试** `SharedConfigTest.noOrphanTerms`：按七张权威表的实际 `nameTerm/descTerm/termId` 引用补齐 used 集合，
保持「没有孤儿词条」这条门禁的原语义（实测 200 条全部被表引用，0 漏网）。MiniMax 把新表纳入 ConfigLoader 后删掉该测试补丁即可。

## 3. 波 1 遗留三项裁决

| 遗留 | 裁决 | 落点 |
|---|---|---|
| 塔 91~100 层 10 个敌人 | **确认为九宫格 9 个**。10 个是内容表按 10 段成长写串了，不是服务端漏格；表内收敛到 9 个，服务端截断保留作兜底 | `tower.json` 91~100 行 |
| 君主模板 90001~90003 当敌人 | **换真怪物**。LORD 是玩家卡模板（camp=ANY，服务端按 DEMON 计），不该出现在敌方阵容；统一替换为 80001~80018 的 MONSTER，同层不重复 | tower 27~100、dungeon 303、world-boss 1~3 |
| 装备档 drop 只有货币 | **维持货币，不发实体装备**。`ItemKeys.CURRENCIES` 只认 coin/silver/stamina/diamond，道具/装备表与掉落 key 尚未落地（波 3）；锻造谷定位为锻造材料产出，文案不承诺实体装备 | dungeon 301~303 / drop 9213~9218 |

## 4. 活跃度宝箱 / 七日登录对齐

- 活跃度宝箱 9701~9705、七日登录 9911~9917：dropId 全部存在于 `drop.json`，无重复。
- nameTerm 18421~18425 / 18481~18487、descTerm 18491~18497：全部存在且类型正确（名字位 GACHA_NAME、描述位 TASK_DESC）。
- `check-wave1-content.cjs` 新增常量 `TERM_EXPECT`，把 8 张表的词条类型、九宫格 9 人上限、怪物 roleId 合法性纳入常驻门禁。

## 5. 验证

| 门禁 | 结果 |
|---|---|
| `node lab/runners/check-term-coverage.cjs` | OK，term.json 412 条，配置/fixtures 全部 termId 可解析 |
| `node lab/runners/check-wave1-content.cjs` | OK，副本 9 / 塔 100 / Boss 3 / 日常 10 / 宝箱 5 / 成就 20 / 签到 7 / 七日 7 |
| `mvn -pl config-loader test` | 通过（81 条），孤立词条补丁后无失败 |
| `mvn test`（全量） | 通过；中途 `BattleServiceIntegrationTest.secondWallNeedsMagic` 出现过一次翻面，在 **main 基线同测同失败**，重跑即绿——属已知的 403 临界态偶发，与本包无关 |
| `mvn -pl config-pipeline exec:java ... term` | 全量 staging 校验通过，写回 1 张表 |

> `build/verify-client-config.cjs` 在 main 上本来就是失败的（role.nameTerm 未随 person 拆分改），不属于本包回归；已记录给 Claude 侧。

## 6. 遗留 / 交接

1. E4 schema change 的「ConfigLoader 加载 dungeon/tower/worldBoss 等 7 张表」仍待 MiniMax 评审；完成前 `new SharedConfigTest.wave1TermRefs()` 需保留。
2. 波 1 服务端 `TowerService` 注释仍写「91~100 层给了 10 个 enemyRoles，多出的截掉」——表已修成 9 个，注释过时但不影响行为；归属 MiniMax。
3. 波 2 schema（arena/mail/rank）截至本包提交时 MiniMax 尚未产出 `doc/contracts/schema-*.md`，按新规矩「schema 先于表」暂不出表，见 `2c-wave15-2` 后续。
