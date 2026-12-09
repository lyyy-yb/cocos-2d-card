# 2026-12-10 · P1 养成收益比较

功能提交 `459d18e` + 呈现修正与证据（本目录与 release-gates/2026-12-10_nurture_*）。
契约 [sgcity-session.md §11](../../../doc/contracts/sgcity-session.md)。

## 落地内容

| 项 | 实现 | 验收 |
|---|---|---|
| 转职/进阶差值 | `ProfessionStagePreview.statDelta`：假想英雄（该分支该阶）过 `heroStats` 纯函数与当前相减；相对当前一律计算（当前阶全零省略），UI 只画未完成阶前瞻；非当前分支并排可比 | 8 例领域测试；浏览器实机截图 `W1_profession_delta_web.jpg`（锐枪兵攻 +15 / 烈枪兵生命 +156，两分支方向不同一眼可辨） |
| 重修差值 | `respec.delta` 按「重修回一阶」如实算（失去当前分支二阶被动，常为负），标 `targetBranchName` | 测试锁口径：与手算一致且 def 差值为负 |
| 换装差值（含已穿戴） | `previewEquipDelta(itemUid, heroUid)` 读模型：未穿戴=试穿、已穿戴=换人，双方 before/after/delta、同槽被顶装备名、奇物 `skillChange`（from→to） | 浏览器实机：环首刀试穿攻 +28、换人时「周仓卸下后 · 攻击 -28」、奇物换人「技能：无→八阵攻势」与「失去技能：八阵攻势」 |
| 原子换人 | `reassignItem` 一步完成卸下+穿上（校验与 equipItem 同口径），UI「确认换人」直调 | 测试：成功落位、幂等、绑定装备拒绝 |
| 缺料来源定位 | `domain/resource-sources.ts` 纯模块：`missingSources`（庄园产线名+现算时速/探索来源/分解），转职页有缺口时给「去庄园」入口；缺料数量改用资源中文名（修「还缺 essence 8」内部键直出） | 测试：缺精铁含「精铁生产线」、缺精髓含「分解」；截图里「还缺 武魂精髓 8」 |
| 编队占用 | `squadUsageText` 统一文案（components.ts），转职页身份区与装备试穿行共用 | 截图「编队占用：主队·前3」、装备页「主队·前2」 |

## 呈现修正（功能提交后的两处）

- 转职页阶位行高按内容伸缩（差值/来源行多 22px/行），修文字顶出面板。
- 缺料行资源键改中文显示名。

## 工程检查

- `npm run check`：六道静态门禁全绿，**71 个测试文件 / 502 用例**（+1 文件 +8 用例）。
- 微信构建 exit=36，主包 2.16MB / 启动包 2.77MB / 整包 14.51MB 全预算内；
  `check:release` 738 文件零命中。日志 `release-gates/2026-12-10_nurture_*.txt`。
- 浏览器实机（web 包 + `?debug=1` 句柄）：转职页/装备详情页全链路上屏，零新增控制台错误。

## 未覆盖

- 真机回归与五人首玩（需真人）；工坊打造缺料行的来源定位（`resourceGap` 共享组件
  本轮未接 sources，登记为后续顺手项）。
