# E4「出征记」实现与验证

2026-12-18。体验计划 E4 落地：八图通关后的只读回顾页（任务 → 舆图 → 出征记入口）。

## 实现

- 读模型 `app/assets/scripts/standalone/domain/campaignChronicle.ts`：只从现有存档与配置派生（首通、最佳分数/回合、当前编队、当前战术规则、塔最高层、gridLog 战斗/回城/配置记录），**不新增存档字段、不写回、不发奖**；没有记录的条目留空占位，不补叙事。
- 页面 `app/assets/scripts/standalone/ui/ChronicleView.ts`：回主城 / 重游旧图 / 试炼塔三个出口；底部按钮，无弹窗打断。
- 入口 `QuestsView` 舆图区：八图全部首通后出现「出征记」按钮；未通关时保持原「打开探索」。
- 会话只读方法 `getCampaignChronicleView()`；路由 `ROUTE.chronicle`。
- 测试 `app/tests/sg-e4-chronicle.test.ts`：新档空态、通关态派生、gridLog 决定过滤（移动/资源流水不进）、战术中文摘要、只读不改档。

## 验证

- 门禁 `npm run check` 全绿：112 文件解析/依赖/类型/UI 文案/布局 0 诊断，Vitest 104 文件 / 846 用例通过、1 跳过。
- Web `?debug=1` 句柄路线，375×812：
  - 未通关态与八图通关态均完整渲染（截图 01/02），`__sgAudit` 均 0 问题，控制台 0 错误；
  - 通关态标题「八图已走完」、地图行显示「最高分 120 · 最佳 7 回合」；
  - `nav.openCity()` 回路正常（体检页切回 city）。
  - 注意：1024×768 横屏面板下审计会报 5 处可点区越界，为竖屏审计几何在横屏视口的假象，按 375×812 复测为 0。
- 微信包 `npm run build:wechat` exit 36，产物门禁通过；开发者工具冷启动（CDP 采集 `wx-冷启动-summary.json`）：79 条日志、0 错误事件、`__sgAudit` 0 问题。`chronicle` 代码确认在 `subpackages/main/game.js`，页面模块随主包注册（注册发生在启动期，冷启动干净即模块加载正常的证据）。
- 微信侧页内导航未做：`__sgcity` 调试句柄按设计只装在带 `?debug=1` 的浏览器环境（AGENTS.md §9.3 禁止正式包调试后门），微信运行时无该句柄；页内交互与按经典路径走到的入口留待真人/真机核验。

## 边界

- 「关键决定」只列 gridLog 中真实发生的 battle/return/config 条目（封顶最近 12 条）；gridLog 本身有条数上限，旧档可能为空——此时留空不杜撰。
- 编队与战术展示的是**当前**状态，不是通关时刻的历史快照；页面上有明确说明文案。
