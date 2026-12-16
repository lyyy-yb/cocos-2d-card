# P1-3 统一剧情判定 · 证据与验收

> 日期 2026-12-16 · 分支 `feature/sgcity-all`
> 前半段提交 `3a316a9f`（实现）+ `7ace77ca`（证据 README）：60 篇集中登记、关羽/赵云查表
> 后半段提交 `1df894f1`（实现 + 证据）：过渡领取与收回手动确认（本轮）
> 依据 `docs/三国模拟城池-后续开发计划-2026-12-16.md` P1-3；P1-4 两篇样板提交 `546fca97` / `319b89bf` 已在其间合入，现为 4 篇 live / 56 篇 transition

## 本次结论（后半段）

56 篇未实装（transition）剧情的专属装备改为过渡领取：酒馆等级达标即可在列传页直接领该篇两件专属蓝图，一次性；同时收回“手动确认剧情完成”入口。领取写的是该篇剧情凭证（与剧情解锁同一 `signatureUnlocks` 记录），所以实装后旧档无需迁移、口径一致；两件专属随后照旧走工坊等级/转职/材料的打造路径。列传阅读保持独立，4 篇 live 判定未动。

## 设计上替用户做的选择

- 采用“写剧情凭证、不直接发道具”：过渡领取只把剧情 id 写入 `signatureUnlocks`，两件专属继续按原打造链路产出。理由：与 live 篇同一凭证、同一打造门槛，剧情实装后无需迁移存档；若改为直接发两件成品，则要另立一次性领取索引并与唯一装备索引对齐，容易与打造路径分叉。若你更希望直接发成品，请告知，我可另派一版。
- 过渡领取的酒馆等级取自各武将配置的 `requiredTavernLevel`，登记在表的 `transitionClaim.tavernLevel`；不在会话代码里写死武将或等级分支。

## 完成标准对照（含后半段）

| 完成标准 | 结果 | 证据 |
|---|---|---|
| 条件/事件进度/目标文案/胜利凭证/装备关系集中登记，关羽赵云查表 | 通过 | `personalStories.ts` 的 `STORY_REGISTRY`；`sg-p13-story-registry.test.ts` 登记表/判定期 |
| 已完成旧档不回收、行为不变；列传阅读独立 | 通过 | `sg-p13-story-registry.test.ts` 旧档不回收、列传独立两例 |
| 未实装篇标过渡；手动确认入口已收回，改为酒馆等级过渡领取 | 通过 | 登记表 56 篇 `transitionClaim`；`sg-p13b-transition-claim-ui.test.ts` 按钮断言；`sg-p13-story-registry.test.ts` 入口收回与领取三例 |
| 领取只一次、未达条件不可领、领后读档保留、live 四篇不受影响 | 通过 | `sg-p13-story-registry.test.ts` 过渡领取/入口收回/不串三例；`sg-domain-color-gear.test.ts` 过渡领取后打造 |
| P1-1、P1-2、P1-4 既有测试继续通过；npm run check | 通过 | 整轮全绿，见下方门禁 |
| 本地提交并附提交号 | 通过 | `1df894f1`（后半段实现 + 证据）、`7ace77ca`（前半段证据） |

## 门禁与测试记录（后半段提交时）

```text
cd app && npm run check
check:parse      96 文件，0 解析诊断
check:deps       96 文件，0 违规
check:types      contract|domain|save|data tsc --noEmit 0 错
check:ui-types   客户端 UI 层 0 错
check:ui-copy    UI 层无内部键直出
check:ui-layout  触控目标/字号/固定位置 0 处豁免
test             89 文件 / 631 用例全绿
```

后半段新增 `sg-p13b-transition-claim-ui.test.ts` 2 例；`sg-p13-story-registry.test.ts` 由 7 例增至 9 例（替换旧的“手动确认保持原样”用例为入口收回/过渡领取/不串三例）；`sg-domain-color-gear.test.ts` 的解锁用例改指向过渡领取命令（断言强度不变）。

## 产物与证据文件

- 登记表：`app/assets/scripts/standalone/domain/personalStories.ts`（`STORY_REGISTRY`，60 项，4 live / 56 transition，过渡篇带 `transitionClaim.tavernLevel`）
- 会话命令：`app/assets/scripts/standalone/domain/session.ts`（`claimTransitionStory`；`unlockSignature` 全部拒绝）
- 领域出口：`app/assets/scripts/standalone/domain/index.ts`、`types.ts`（新增命令签名）
- 列传页：`app/assets/scripts/standalone/ui/HeroDetailView.ts`（过渡篇“过渡领取”入口；标注“过渡领取，剧情实装后转为剧情条件”；去掉“完成剧情”按钮）
- 测试：`app/tests/sg-p13-story-registry.test.ts`、`sg-p13b-transition-claim-ui.test.ts`、`sg-domain-color-gear.test.ts`
- 证据 JSON（本目录）：
  - `p1-3-registry-summary.json`：60 篇登记表汇总与四篇实战详情
  - `p1-3-guan-yu-verdict.json`：关羽查表判定的五种情况
  - `p1-3-old-save.json`：旧档凭证不回收、手动确认被拒、读档不变
  - `p1-3-manual-confirm.json`：前半段手动确认入口现状（历史留档）
  - `p1-3b-manual-removed.json`：后半段手动确认入口已收回
  - `p1-3b-transition-claim.json`：后半段过渡领取条件/一次性/读档保留

## 未实测设备（浏览器回归见汇总，真机仍待补）

浏览器回归：已在 Cocos Web Mobile 构建里用真实点击/返回手势跑过并截图，逐项结果（通过/失败/未测）见 [2026-12-16 浏览器回归汇总](../2026-12-16-浏览器回归/README.md)。


| 设备 / 场景 | 短屏 Android | 长屏 Android | iPhone 安全区 | 备注 |
|---|---|---|---|---|
| 列传页“过渡领取”入口与说明排版 |  |  |  | 未实测 |
| 酒馆不足时领取被拒的提示排版 |  |  |  | 未实测 |
| 城门追踪目标文案（救援后提示） |  |  |  | 前半段未实测 |
| 专属蓝图解锁提示与打造入口 |  |  |  | 前半段未实测 |

浏览器侧（2026-12-16，Cocos Web Mobile 构建，390×844）：「过渡领取」与「前往出征」均已真实点击跑通并截图；上表三种机型的排版仍未实测，真机待补。

## 未做 / 不在本轮范围

- P1-5 逐批接入其余 56 篇（现已有过渡领取，但仍是“先领蓝图、剧情实装后转条件”，不做实战判定）。
- 美术项 A1-A3、P2 逐页体验与真机回归：未改动。
- 若你决定改为直接发两件成品，另派实现。

## 复现命令

```text
cd E:/youxiworkspace/game-sg/app
npx vitest run tests/sg-p13-story-registry.test.ts tests/sg-p13b-transition-claim-ui.test.ts tests/sg-domain-color-gear.test.ts
npm run check
```

## 2026-12-16 退回过渡（赵云长坂救主、关羽千里走单骑）

用户否决了“把剧情硬套到时期对不上的现有地图”这一做法。P1-5 首批 8 篇已整体撤回（分支回到 `4236bd06` 的内容）；同时赵云《长坂救主》（原接荆州迷阵打诸葛亮）与关羽《千里走单骑》（原接虎牢打华雄）也被判定为硬套，一起退回过渡，等按时期规划的新地图做出来再接回。

- 登记表：`story:长坂救主` / `story:千里走单骑` 改为 `status: transition`，分别加 `transitionClaim.tavernLevel = 5 / 1`（取各自武将 `requiredTavernLevel`，与其他过渡篇一致）；live 判定字段保留在条目里备将来用，但 `storyVictories` / `storyChoiceFlag` 只遍历 `liveStories()`，两篇不再生效。`STORY_SOURCE_MAP` 自动收敛为只剩周瑜、貂蝉两篇。
- `live` 篇现只剩周瑜《火烧赤壁》、貂蝉《闭月离间》；`transition` 篇由 56 增至 58。
- 会话与 UI：撤掉救援后自动追踪照夜玉狮子；救援 aid 选项作为地图既有内容不动，仍落标记。手动追踪专属的文案改为“酒馆 N 级达标后列传页过渡领取”。列传弹层对两篇自动走“过渡领取”，列传文案改为过渡口径。
- 旧档：靠实战已拿到这两篇凭证的读档后照旧可打造专属，不回收、不重复领取；测试钉住。
- 测试改指向：`sg-p13-story-registry.test.ts` 与 `sg-p13b-transition-claim-ui.test.ts` 中拿这两篇当 live 样本的用例改用周瑜/貂蝉；`sg-m4-exploration.test.ts` 关羽用例改为“守将不落凭证、过渡领取才落一次”；`sg-p1-1-zhaoyun.test.ts` 全流程改为过渡领取。
- 门禁：`npm run check` 全绿（89 文件 / 633 用例）。
- 历史留档：本目录前半段、后半段各节及 `p1-3-manual-confirm.json` 等保持原样，作为当时结论的证据；本节为最新口径。
- 提交号：实现与证据 JSON 见 `bba57c2c`（本地 `feature/sgcity-all`）；本 README 回填见后续 docs 提交。
