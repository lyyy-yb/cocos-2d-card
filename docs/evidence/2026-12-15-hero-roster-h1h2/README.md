# 2026-12-15 名册筛选与详情联动（H1/H2）

分支 `standalone-wechat-sgcity`，起点 `b5ee3f9`。本轮按 12 月 14 日任务书 P1 的 H1/H2 落地，并遵循「先契约、再代码、再测试、再证据」。

## 改动

- `doc/contracts/sgcity-seams.md` CA-07：`HeroDetailPageParams` 增加可选 `rosterContext`，仅用于同一筛选结果内的上一位/下一位切换。
- `standalone/ui/heroRoster.ts`（新增）：纯函数筛选、按会话弱引用保存名册页码/筛选/姓名草稿、跨页选中同步。
- `HeroRosterView.ts`：姓名查找 + 阵营/职业/资质/出战状态循环筛选 + 重置筛选；筛选结果与页码在进详情再返回后保留。
- `HeroDetailView.ts`：从名册进入时显示上一位/下一位和 `n / total`；切人保留页签、清空装备试穿对象，并同步名册页码。
- `components.ts`、`page.ts`：修复真实浏览器中发现的两处运行时问题（见下）。
- `tests/sg-hero-roster.test.ts`（新增）：5 人、跨页、180 人全量、空结果、重置、会话隔离。

## 验证结果

- `npm run check`：74 个测试文件 / 522 条用例全绿（含六道静态门禁）。
- `npm run build:web`：构建完成，产物完整性检查通过（15 张配置表齐全、启动场景在 main）。
- 浏览器 390×844、URL `?debug=1`：名册页与详情页运行时体检 `issues: []`。
- `01-roster-filters.png`：筛选控件、5 人初始名册、卡片与页脚正常。
- `02-detail-nav.png`：带上下文打开详情后切到下一位，标题、正文、页签计数同步为「廖化 2/5」。

## 浏览器实测发现并修复

1. `00-roster-input-bug.png`：`EditBox` 自带的 `PLACEHOLDER_LABEL` 默认文案 `"label"` 在搜索框左上角露出半截。已改为在公共 `textField` 中清空并隐藏引擎自建标签，覆盖所有使用文本输入的页面。
2. 详情切人后正文与计数已更新，但骨架标题仍是上一位武将。已给 `SgPage` 增加 `setTitle()`，详情重画时同步标题。

## 未覆盖

微信真机、弱网/远程图片、首玩者观察与次日回访仍属发布前门禁，本轮未验证。
