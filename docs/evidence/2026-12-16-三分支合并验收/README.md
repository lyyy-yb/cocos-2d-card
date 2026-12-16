# 三分支合并验收 · 2026-12-16

日期：2026-12-16　分支：`feature/sgcity-all`　被测提交：`18e2339b`（`docs(回归): Cocos Web 浏览器真实点击回归 P0-1~P1-4 并回填八份 README`）
执行工作树：`E:\youxiworkspace\game-sg\.worktrees\sgcity-all`（detached at `18e2339b`）

## 本次结论（先看这里）

- 合并后**一条分支**同时装着三条线：立绘线（1080 幅立绘与画卷）、主城动效与暖墨界面线（描金 UI + 主城动态背景）、集成线（名册筛选、列传摘要、剧情与养成闭环）。
- **门禁全绿**：六道脚本门禁 96 文件 0 诊断 / 0 违规 / 类型 0 错 / 文案与布局通过；Vitest 89 文件 631 用例全过；素材台账 11 用例通过。
- **体积在预算内**：主包 2.16MB（上限 4MB）、启动包 2.92MB（预算 3MB）、整包 19.78MB（预算 20MB）；发布禁止项扫描 1063 个文件零命中。
- **四页浏览器实拍**（真机视口 390×844，Cocos Web Mobile release 构建）：主城首页、武将名册、编队、武将详情四页 `__sgAudit` 均为 **0 问题**，画面见本目录四张 PNG。
- 未覆盖：微信真机（首次下载、断网重开、慢网翻页、短屏编队滚动）仍需真机复验；本目录证据只能证明浏览器内的渲染与交互。

## 合并谱系

三条原分支的线头提交都是统一分支的祖先（`git merge-base --is-ancestor` 逐条验过）：

| 原线 | 线头提交 | 合并提交 | 状态 |
| --- | --- | --- | --- |
| 立绘线（图 01–09 高清立绘） | `5d0b3937` | — | 是祖先 |
| 主城动效与暖墨界面线 | `322b3e18` | `fa99277a` | 是祖先 |
| 集成线（名册筛选 / 列传摘要） | `773d21ba` | `2d8dbbab` | 是祖先 |

冲突处理口径（当时拍板，现仍成立）：

- **role 素材以立绘线为准**：界面线那批按职业身份重出的 webp 整棵剔除，最终 `app/assets/bundles/role` 为 1090 个受版本控制文件；包内只留 192×192 基础画像，512×768 高清走服务器。
- **代码冲突逐文件核对，不整文件覆盖**：主城页 / 详情页 / 名册页取集成线版（功能更全），路由命名保留 `heroRoster` / `openHeroRoster`，`guide.ts` 取界面线（ink 主题为超集），`layout.ts` 做真正三方并集（同时保留 `INK_SECTION_*`、`inkNextTitleY`、`galleryLayout`）。
- `TavernView.ts` 取并集：既有 `GALLERY_ART_IDS` 判断，也有 `inkButton('看立绘')`。

## 门禁与出包实测

日志已落 `docs/evidence/testable-v1/release-gates/`：

| 文件 | 内容 | 结果 |
| --- | --- | --- |
| `2026-12-16_merge_check.txt` | 六道门禁 + Vitest 全量 | 96 文件 0 诊断 / 0 违规 / 类型 0 错 / 89 文件 631 用例全过 |
| `2026-12-16_merge_build-wechat.txt` | 微信包出包尾段 | Creator exit=36，产物完整性 OK（15 张配置表齐全、启动场景在 main、分包登记一致、AppID 合法） |
| `2026-12-16_merge_size.txt` | `check:size` | 主包 2.16MB / 启动包 2.92MB / 整包 19.78MB，全部在预算内 |
| `2026-12-16_merge_release.txt` | `check:release` | 1063 个文件（文本匹配 584 个）零命中，新入口特征在包内 |
| `2026-12-16_merge_role-assets.txt` | `check:role-assets` | 11 用例通过 |

### 两条必须记下来的环境坑

1. **新工作树里 `npm run check` 会假红**：`tests/sg-remote-verify.test.ts` 要求 `app/build/` 下同时存在 `wechatgame`、`wechatgame-remote`、`sgcity` 三个正式产物，且 `sgcity/` 里**必须保留旧版本目录**（`4f3b06d06dfa609e`）才能验证回退。全新工作树只有当次版本，会报「旧资源目录必须保留」与「缺文件 SHA256SUMS」两条失败。这不是代码缺陷，是构建产物没有随工作树带过去——先跑 `npm run build:wechat:remote`，并把旧版本目录一并复制进 `app/build/sgcity/` 再跑门禁。
2. **调试句柄 `__sgcity.open(route, params)` 不会自动合入 `pageParams`**：直接 `open('heroDetail', { heroUid })` 会缺 session/config，页面建出节点却渲染全黑。必须写成 `open('heroDetail', { ...__sgcity.pageParams(), heroUid })`，或走 `nav.openHeroDetail(...)`。

## 浏览器取证（四页）

构建：Cocos Creator 3.8.8 `npm run build:web`（web-mobile release）。
浏览器：Chrome，设备视口 390×844，URL 带 `?debug=1` 打开 `__sgcity` 调试句柄。
取帧：浏览器原生合成帧截图（`canvas.toDataURL` 在本环境返回陈旧帧，不作为证据）。

| 页面 | 截图 | 画面要点 | `__sgAudit` |
| --- | --- | --- | --- |
| 主城首页 | `主城首页-390x844.png` | 描金国风 HUD：资源条、领取产出、行军进度、酒馆/庄园/工坊/医帐/仓库地标、试炼塔、底部五宫格导航（武将/装备/任务/探索/城务） | 0 |
| 武将名册 | `武将名册页-390x844.png` | 编辑队伍 / 前往酒馆 / 武将画卷三入口、姓名查找、阵营/职业/资质/出战筛选、麾下武将 5 张立绘头像卡 | 0 |
| 编队 | `编队页-390x844.png` | 主队（出战）/ 编队 2 / 编队 3 页签、前排后排站位与立绘卡、空位「＋」、重命名/编辑战术/按战力排布、新手指引条 | 0 |
| 武将详情 | `武将详情页-390x844.png` | 周仓全身立绘、描金页签（立绘·列传 / 装备 / 属性）、查看立绘按钮、列传正文 | 0 |

这四张同时证明合并后**暖墨界面线与立绘线在同一页共存**：主城的描金 HUD 与武将页的立绘卡、详情页的立绘大图都是同一套描金框体与同一批立绘素材。

## 素材与分发口径核对

| 项 | 统一分支 `18e2339b` 实测 |
| --- | --- |
| `app/assets/bundles/role` 受控文件 | 1090 个 |
| 远程高清清单 | `app/assets/bundles/config/remote-portraits.json`，版本 `6aeff5536801afa8`，65 人 |
| 画卷人数 | `GALLERY_ART_IDS` 101 人（图 09 八人 `121,123,128,129,130,131,142,157` 在尾部） |
| 远程分包图版本 | `89b136bfca09fee4`，464 张（`app/build/sgcity/`） |
| 暖墨线资产 | `ui/inkstyle.ts`、`atlas/city-motion.png`、`city-atmosphere.effect` 均在位 |
| 包内 role 分包体积 | 7.97MB / 744 文件（整包余量不足全量离线装包，故高清只上服务器） |

## 复现步骤

```powershell
# 1. 工作树钉到被测提交
git -C E:\youxiworkspace\game-sg\.worktrees\sgcity-all checkout --detach 18e2339b
npm --prefix E:\youxiworkspace\game-sg\.worktrees\sgcity-all\app ci

# 2. 出包（配置表同步 + 产物完整性核对都在 build 脚本里）
npm --prefix E:\youxiworkspace\game-sg\.worktrees\sgcity-all\app run build:wechat:remote
npm --prefix E:\youxiworkspace\game-sg\.worktrees\sgcity-all\app run build:web

# 3. 补旧版本分包目录（回退验证用，产物不进 git）
Copy-Item -Recurse -Force <有旧版本的目录>\app\build\sgcity\4f3b06d06dfa609e <本工作树>\app\build\sgcity\

# 4. 门禁与体积
npm --prefix E:\youxiworkspace\game-sg\.worktrees\sgcity-all\app run check
npm --prefix E:\youxiworkspace\game-sg\.worktrees\sgcity-all\app run check:role-assets
npm --prefix E:\youxiworkspace\game-sg\.worktrees\sgcity-all\app run check:size
npm --prefix E:\youxiworkspace\game-sg\.worktrees\sgcity-all\app run check:release
```

浏览器取证：静态服务 `app/build/web-mobile` → Chrome 视口 390×844 → `http://127.0.0.1:<port>/?debug=1` → `__sgcity.open('heroRoster'|'formation')`、`__sgcity.open('heroDetail', { ...__sgcity.pageParams(), heroUid })` → 每页等 4 秒再读 `globalThis.__sgAudit`。

## 尚未覆盖

- 微信真机回归清单 `docs/sgcity-真机回归清单.md` 的 33 项仍全部未测：首次下载、断网重开、慢网翻页、短屏编队滚动、真机内存与发热。
- 短屏（横屏比例）排版在浏览器里有已知失败：视口 1200×650 / 1334×750 时主城页报 24 项越界与溢出，属竖屏 FIXED_WIDTH 的版式问题，本轮未改产品代码。
- 首玩节奏、次日回访、剧情闭环仍以领域层自动化断言为主，未做真人真机走查。
