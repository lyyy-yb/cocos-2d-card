# 2c-wave5-2 · 社交内容：聊天词条 + 敏感词表

- 分支：`2c-wave5`
- 日期：2026-11-30
- 上游契约：`doc/contracts/schema-chat-friends.md`、`doc/contracts/wave5-chat-content-decisions.md`
- 边界：只出内容与词库；不改 `app/**`、`serve/**`。

## 1. 结论

已按契约补齐 7 个 const 键、24 个词条、CHAT/FRIEND guide 提案两行、220 条敏感词；新增 lab 门禁 20 项全绿。`guide.json` 权威表保持 6 行——config-loader 的 feature 白名单仍需服务端线修改，本波不越界改 `serve/**`。

## 2. 落表内容

| 类别 | 文件 | 变化 |
| --- | --- | --- |
| const | `shared-config/const.json` | 65 → 72 行，新增 chat.* 5 键、friend.* 2 键 |
| term | `shared-config/term.json` | 792 → 816 行，新增 18945~18968 |
| guide 提案 | `shared-config/guide-proposal.json` | 新增 CHAT / FRIEND 两行（stageId=201，tab=stage/hero） |
| 词条台账 | `shared-config/wave5-term-refs.json` | 登记 24 条新词条的引用来源 |
| 敏感词 | `shared-config/dict/sensitive-words.txt` | 10 → 220 条 |
| version | `shared-config/version.json` | v21 → v22，configVersion 0.20.0 → 0.21.0 |

Excel 源表由 `tools/content/wave5-content.py` 修改 `config-excel/{const,term}.xlsx`，再由 `ExportMain` 正规导回；`guide.xlsx` 保持原样。

## 3. 词条用途

- 18945~18948：CHAT / FRIEND 功能名与说明（FEATURE_NAME / GUIDE_DESC）。
- 18949：世界频道默认欢迎词条。
- 18950~18955：好友申请发送、同意、拒绝、收到申请、结果推送。
- 18956~18965：陌生人私聊、敏感词、冷却、频率、重复好友、被拉黑、申请不存在、好友上限、自加好友、玩家不存在。
- 18966~18968：删除好友、拉黑、解除拉黑。

完整文案见 `doc/contracts/wave5-chat-content-decisions.md` §3。

## 4. 敏感词库说明

220 条分三段：

| 段 | 数量 | 内容 |
| --- | --- | --- |
| 政治风险占位 | 70 | `POLITICAL_RISK_001~070` |
| 色情低俗占位 | 70 | `ADULT_RISK_001~070` |
| 广告/诈骗/导流 | 80 | 加微信、代充、低价元宝、刷单返利、外挂脚本、账号交易等实词 |

政治/色情段使用占位 token，避免把真实敏感内容写入版本库；正式运营词库应由合规团队提供后替换。服务端 `SensitiveWordService` 在启动期加载词库，更新后必须重启。

## 5. 门禁结果

| 门禁 | 结果 |
| --- | --- |
| `check-chat-content` | 20/20（const 7、guide 提案 4、词条 4、台账 1、敏感词 4） |
| `config-loader test` | 85/85，0 失败 0 错误 |
| `lab run-all` | 18/18（新增 check-chat-content） |
| `ExportMain` | const/term 两张表导回成功，全量校验仅存量技能名警告 |

## 6. 交接

1. Claude 需把 `CHAT`/`FRIEND` 加入 `GuideDef.FEATURES` 与 `config-loader` feature 白名单，之后内容线才能把 `guide-proposal.json` 两行正式导回 `guide.json`。
2. 服务端实现提示文案时直接引用 18945~18968；不要在代码里写死中文字符串。
3. 敏感词政治/色情占位段需要合规团队给出正式词库后替换。
