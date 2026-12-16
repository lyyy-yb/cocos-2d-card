# 可测试版本证据索引

> 采集方法见[页面与流程验收手册](../../三国模拟城池-可测试版本UI收口与整改计划-v1.md) §7。
> 12 月 5 日样本使用基线提交加工作树改动。页面截图、测量和日志按批次登记，未随仓库保存的录屏请注明本地位置。
> 关闭问题时登记对应文件、版本和验证环境。参阅[浏览器批次说明](L1-browser/README.md)及[复核记录](../../三国模拟城池-阶段0-1-基线与问题清单.md)。

## 12-16 晚 · 开发质量复核

- [质量结论与 Q1～Q6](../../三国模拟城池-开发进度与质量复核-2026-12-16.md) · [会话复现、双版本检查和 6,000 步对照](../2026-12-16-开发质量复核/README.md)。补齐旧资源后 89 文件、633 用例通过。微信重建与 529 张线上图片校验通过。
- [浏览器点击回归](../2026-12-16-浏览器回归/README.md)保留短屏失败项。赵云自动追踪截图早于剧情回退，不能作为现行验收。当前包的真机及真人结果待补。

## 12-10 P1 养成收益比较

转职/重修差值、换装换人差值（previewEquipDelta + reassignItem 原子换人）、
缺料来源定位与「去庄园」入口；`npm run check` 六门禁 + **71 文件 / 502 用例**全绿。
记录与截图见 [2026-12-10-养成比较](../2026-12-10-养成比较/README.md)。

## 12-10 机制收尾

南中双首领倒下联动、洛阳水渠压低火势阶段、五丈原星象三段与阶段演出、
涿郡伏兵预警四个功能提交；`npm run check` 六门禁 + **70 文件 / 494 用例**全绿，
机制对照证据扩到四组（`mechanism-contrast.json`）。八图机制全部从文案落进规则。
本轮记录见[机制收尾记录](2026-12-10-机制收尾记录.md)。

## 12-09 同包基线（上一版可复现的候选包）

| 项 | 值 |
|---|---|
| 提交 | `a5e0304`（六图机关规则、八图首领差异化、13 款奇物固定效果之后） |
| 分支 | `standalone-wechat-sgcity` |
| 工作树 | 干净（`git status --porcelain` 无输出） |
| AppID | `wxea588bc5fcf49e94`（竖屏） |
| 产物 | `app/build/wechatgame`，构建 exit=36，产物完整性核对通过 |
| 包体 | 主包 2.16MB / 启动包 2.76MB（预算 3.00MB）/ 整包 14.51MB（预算 20.00MB） |
| 门禁 | `npm run check` 六道静态门禁 + 67 文件 / 477 用例全绿；`check:release` 738 文件零命中 |
| 未覆盖 | **真机回归清单 33 项全部未测**；五人首玩与回访目录为空 |

> 该包满足首日任务 01「同包基线」的提交号与包标识条件，但**不能**替代真机与真人记录；
> 路线图「通过真机回归」「5 人至少 4 人」的进入条件仍不能判定为通过。

> 上一版同包基线：`d21a25e`（12-08），门禁日志见 `release-gates/2026-12-08_*.txt`。

## 目录约定
```text
docs/evidence/testable-v1/
  L1-browser/       390×844 浏览器逐页截图
  L2-android/       Android 真机截图与录屏
  L2-ios/           iOS 真机截图与录屏
  L3-first-play/    5 名首玩者量化记录
  release-gates/    check:size / check:release / 构建日志
```

命名：`日期_提交号_页面或流程编号_设备或环境.扩展名`，例如 `2026-12-03_ab12cd_W2_tavern_android.png`。

## 待采集清单（按 §7.3）

| 编号 | 页面/流程 | 正常 | 空态 | 末项 | 条件不足 | 成功 | 失败 | 弹层/安全区 | 当前状态 |
|---|---|---|---|---|---|---|---|---|---|
| UI-01 | 城池主页 | 通过（L1，390×844 + 1080×2400） | 通过（军令切「医治 · 3 名伤兵」） | 未测 | 未测 | 未测 | 未测 | 未测 | 浏览器层通过；长屏底图满屏无黑边；真机未测 |
| UI-02 | 酒馆 | 通过（候选只有名字首字占位） | 未测 | 未测 | 通过（受控点击复验：详情/招募均在绘制位置正常响应） | 通过（招募扣 120 银两 + 1 武将） | 未测 | 未测 | 浏览器层通过 |
| UI-03 | 编队 | 通过 | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 | 浏览器层通过；真机未测 |
| UI-04 | 武将详情 | 通过（酒馆候选详情半屏） | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 | 浏览器层通过 |
| UI-05 | 工坊（含彩色专属） | 通过 | 未测 | 未测 | 通过（两件均「未达成」） | 未测 | 未测 | 未测 | 浏览器层通过 |
| UI-06 | 仓库与装备详情 | 部分通过（L1：仓库正常态、庄园工人分配与产出预览，12-06） | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 | 仓库与庄园已有 L1 证据；**装备详情页仍无证据**；真机未测 |
| UI-07 | 战斗（暂停/集火/A/M） | 通过（L1：普通战、张角读条、一次有效打断、首胜结算、战斗地面层、立绘批次、集火暂停与伤害归属，390/480/960） | 未测 | 未测 | 未测 | 未测 | 未测 | 通过（胶囊预检 360/390/412 三档） | 浏览器层通过；「错过窗口」与胜后续行未测；真机未测 |
| UI-09 | 出征与扎营 | 通过（L1：地图列表、网格、扎营、远格预览、强敌确认、目标追踪入口、路径弹层重排，390/480） | 未测 | 未测 | 未测 | 未测 | 未测 | 通过（胶囊预检 360/412） | 浏览器层通过；连续进退 10 次未测；真机未测 |
| UI-11 | 医帐与回城 | 通过（L1：可治疗态、草药不足态、医帐场景底） | 通过（缺 4 份时逐人显示「草药不足」） | 未测 | 未测 | 未测 | 未测 | 未测 | 浏览器层通过；全队重伤（应急可用）态未测 |
| UI-08 | 战术 | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 | **无任何截图文件**（L1-browser 下 UI-08 计 0 张） |
| UI-10 | 试炼塔 | 通过（L1：层列表、标题修复复拍） | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 | 浏览器层通过；层内流程、续打与扫荡态未测；真机未测 |
| UI-12 | 任务与图鉴 | 通过（L1：已领/未领状态，12-06） | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 | 浏览器层通过；图鉴各分类未测；真机未测 |
| UI-13 | 设置与存档导入 | 通过（L1：存档摘要、引导进度与开关区，12-06） | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 | 浏览器层通过；**存档导入失败态与导入证据仍缺**；真机未测 |
| UI-14 | 导航与引导 | 部分 L1 | 未测 | 未测 | 未测 | 未测 | 未测 | 部分 L1 | 引导见 F05 复拍，真机返回与安全区待测 |
| UI-15 | 启动页与首次进入 | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 | **无任何截图文件**（L1-browser 下 UI-15 计 0 张） |
| W1～W7 | 端到端流程 | 部分（出征→战斗→撤回→治疗→招募，L1） | — | — | — | 部分 | 未测 | — | 浏览器层部分；真机未测 |
| U-21 | 性能（帧率/等待/内存） | 未测 | — | — | — | — | — | — | 未采集 |

## 已采集证据

| 日期 | 文件 | 层级 | 设备/环境 | 对应项 | 结论 |
|---|---|---|---|---|---|
| 2026-12-03 | [2026-12-03_size.txt](release-gates/2026-12-03_size.txt) | 门禁 | Node / 微信构建产物 | R-02 | 启动包 2.70MB / 预算 3.00MB，通过 |
| 2026-12-03 | [2026-12-03_release.txt](release-gates/2026-12-03_release.txt) | 门禁 | Node / 微信构建产物 | R-01 | 688 个产物文件零命中，通过 |
| 2026-12-05 | [2026-12-05_952c2ca_UI-01_city_browser-390x844.png](L1-browser/2026-12-05_952c2ca_UI-01_city_browser-390x844.png) | L1 | Chrome 390×844 dpr1 | UI-01 | 城池页正常，底图与六块木牌加载完整 |
| 2026-12-05 | [2026-12-05_952c2ca_UI-01_city_browser-1080x2400.png](L1-browser/2026-12-05_952c2ca_UI-01_city_browser-1080x2400.png) | L1 | Chrome 1080×2400 dpr1 | UI-01 | 长屏完整，无裁切无出屏 |
| 2026-12-05 | [2026-12-05_952c2ca_UI-02_tavern_browser-390x844.png](L1-browser/2026-12-05_952c2ca_UI-02_tavern_browser-390x844.png) | L1 | Chrome 390×844 | UI-02 | 酒馆候选只有名字首字占位（设计口径） |
| 2026-12-05 | [2026-12-05_952c2ca_UI-03_formation_browser-390x844.png](L1-browser/2026-12-05_952c2ca_UI-03_formation_browser-390x844.png) | L1 | Chrome 390×844 | UI-03 | 六职业分组与头像齐全 |
| 2026-12-05 | [2026-12-05_952c2ca_UI-04_candidate-sheet_browser-390x844.png](L1-browser/2026-12-05_952c2ca_UI-04_candidate-sheet_browser-390x844.png) | L1 | Chrome 390×844 | UI-04 | 候选详情半屏信息完整 |
| 2026-12-05 | [2026-12-05_952c2ca_UI-05_workshop_browser-390x844.png](L1-browser/2026-12-05_952c2ca_UI-05_workshop_browser-390x844.png) | L1 | Chrome 390×844 | UI-05 | 工坊两件彩色专属均「未达成」 |
| 2026-12-05 | [2026-12-05_952c2ca_UI-09_expedition-maplist_browser-390x844.png](L1-browser/2026-12-05_952c2ca_UI-09_expedition-maplist_browser-390x844.png) | L1 | Chrome 390×844 | UI-09 | 选择战场：涿郡近郊高亮，其余地图标注未解锁条件 |
| 2026-12-05 | [2026-12-05_952c2ca_UI-09_expedition-grid_browser-390x844.png](L1-browser/2026-12-05_952c2ca_UI-09_expedition-grid_browser-390x844.png) | L1 | Chrome 390×844 | UI-09 | 涿郡网格：迷雾、队伍火炬与六个操作按钮正常 |
| 2026-12-05 | [2026-12-05_952c2ca_UI-09_carry-panel_browser-390x844.png](L1-browser/2026-12-05_952c2ca_UI-09_carry-panel_browser-390x844.png) | L1 | Chrome 390×844 | UI-09 | 携带/入仓面板提示正确 |
| 2026-12-05 | [2026-12-05_952c2ca_F05-pathpreview-guide_browser-390x844.png](L1-browser/2026-12-05_952c2ca_F05-pathpreview-guide_browser-390x844.png) | L1 | Chrome 390×844 | F05 | 修复后：引导条在时路径预览弹层的「开始移动」让开引导带、可见可点（点击后队伍 (0,11)→(0,10) 进入战斗） |
| 2026-12-05 | [2026-12-05_952c2ca_F05-tower-guide_browser-390x844.png](L1-browser/2026-12-05_952c2ca_F05-tower-guide_browser-390x844.png) | L1 | Chrome 390×844 | F05 | 「试炼塔已开放」引导改挂试炼塔页后终于出现（原先挂在城池页，永不显示） |
| 2026-12-05 | [2026-12-05_952c2ca_F05-formation-guide_browser-390x844.png](L1-browser/2026-12-05_952c2ca_F05-formation-guide_browser-390x844.png) | L1 | Chrome 390×844 | F05 | 编队页引导条正文折两行后完整可读（修复前被 SHRINK 压到约 9 号字） |
| 2026-12-05 | [2026-12-05_952c2ca_F05-longtext-fixed_browser-390x844.png](L1-browser/2026-12-05_952c2ca_F05-longtext-fixed_browser-390x844.png) | L1 | Chrome 390×844 | F05 | 工坊页：升级行「费用 · 银两 360 木材 120 精铁 30」与升级按钮同排不重叠，引导条正文折两行清晰 |
| 2026-12-05 | [2026-12-05_952c2ca_F05-tower-heading-fixed_browser-390x844.png](L1-browser/2026-12-05_952c2ca_F05-tower-heading-fixed_browser-390x844.png) | L1 | Chrome 390×844 | F05 | 试炼塔「第 1—10 层」小标题改左对齐后左侧完整可见（修复前被裁） |
| 2026-12-05 | [2026-12-05_952c2ca_F05-audit-tavern-guide_browser-390x844.png](L1-browser/2026-12-05_952c2ca_F05-audit-tavern-guide_browser-390x844.png) | L1 | Chrome 390×844 | F05 | 逐页核样本：酒馆页引导带（CSS y 788–833）未压住任何候选行按钮 |
| 2026-12-05 | 运行时体检（`globalThis.__sgAudit`，浏览器 390×844） | 自动测量 | Chrome | F05 文字 | 逐页跑出：引导条正文缩到 9～14 号、仓库页签出屏、试炼塔标题左侧出屏、容量/费用长行缩到 6～16 号等；本轮全部修完，终验：**城池/酒馆/仓库/庄园/工坊/医帐/试炼塔/编队/任务 0 条**，体检自身开销 0–1ms |
| 2026-12-05 | [2026-12-05_952c2ca_UI-10_tower_browser-390x844.png](L1-browser/2026-12-05_952c2ca_UI-10_tower_browser-390x844.png) | L1 | Chrome 390×844 | UI-10 | 「第 1～10 层」小标题左侧被裁（同批已修，见 F05-tower-heading-fixed） |
| 2026-12-05 | [2026-12-05_952c2ca_UI-11_recover_browser-390x844.png](L1-browser/2026-12-05_952c2ca_UI-11_recover_browser-390x844.png) | L1 | Chrome 390×844 | UI-11 | 全队健康态正常 |
| 2026-12-05 | [浏览器构建日志](release-gates/2026-12-05_build-web.txt) | 构建 | web-mobile | 完整性 | 15 张表和启动场景齐全 |
| 2026-12-05 | [微信构建日志](release-gates/2026-12-05_build-wechat.txt) | 构建 | wechatgame | 完整性 | 配置、场景、分包和 AppID 检查通过 |
| 2026-12-05 | [2026-12-05_check.txt](release-gates/2026-12-05_check.txt) | 门禁 | Node | 静态门禁 + 单测 | 六门禁全绿，415 通过 + 1 条 F04 哨兵（共 416 用例，60 个测试文件） |
| 2026-12-05 | [2026-12-05_size.txt](release-gates/2026-12-05_size.txt) | 门禁 | Node / 微信构建产物 | R-02 | 主包 2.15MB / 启动包 2.74MB / 整包 13.13MB，通过 |
| 2026-12-05 | [2026-12-05_release.txt](release-gates/2026-12-05_release.txt) | 门禁 | Node / 微信构建产物 | R-01 | 722 个产物文件零命中，通过 |
| 2026-12-05 | [first-battle-measurement.json](first-battle-measurement.json) | 自动测量 | Node / Vitest | F04 | 首图 boss 改张角单敌教学战后：默认五将+打断 20/20，自动 20/20（打断收益仍不足），详见阶段 0–1 报告 §四。⚠️ 该文件在 2026-12-08 由门禁重算，内容已更新为口径定案后的实测（见下条 12-07 记录） |
| 2026-12-05 | [role-asset-inventory.md](../../../doc/assets/role-asset-inventory.md) | 自动清点 | Node / Vitest | F06 | 180 名武将 × 6 入口，无身份错配 |
| 2026-12-06 | [UI-01_city_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-01_city_browser-390x844.png) | L1 | Chrome 390×844 | UI-01 | 城池：军令随存档切「医治 · 3 名伤兵」，六块匾与红点齐全 |
| 2026-12-06 | [UI-01_city_browser-1080x2400.png](L1-browser/2026-12-06_952c2ca_UI-01_city_browser-1080x2400.png) | L1 | Chrome 1080×2400 | UI-01 | 长屏城池：底图满屏、无黑边（上一批的「上下留黑边」已消除） |
| 2026-12-06 | [UI-02_tavern_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-02_tavern_browser-390x844.png) | L1 | Chrome 390×844 | UI-02 | 酒馆三名候选与「换一批（今日首次免费）」，室内场景在下半屏 |
| 2026-12-06 | [UI-04_candidate-sheet_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-04_candidate-sheet_browser-390x844.png) | L1 | Chrome 390×844 | UI-04 | 候选详情半屏（牛金）：四维、成长、技能、彩色资格、招募费用 |
| 2026-12-06 | [UI-03_formation_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-03_formation_browser-390x844.png) | L1 | Chrome 390×844 | UI-03 | 编队六职业分组（护卫1/长枪兵2/弓箭手1/谋士0/骑兵0/方士1），上阵 5/6、伤兵 2 |
| 2026-12-06 | [UI-09_expedition-maplist_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-09_expedition-maplist_browser-390x844.png) | L1 | Chrome 390×844 | UI-09 | 出征列表：涿郡近郊已首通可再战，虎牢古道未解锁条件可读；脚注已折两行，不再溢出 |
| 2026-12-06 | [UI-09_expedition-grid_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-09_expedition-grid_browser-390x844.png) | L1 | Chrome 390×844 | UI-09 | 网格页：未知区雾块连成一片（不再是棋盘格），右上操作列已让开胶囊位 |
| 2026-12-06 | [UI-09_camp_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-09_camp_browser-390x844.png) | L1 | Chrome 390×844 | UI-09 | 点火炬打开扎营面板：剩余次数、可休整人数、实际效果都取真实规则 |
| 2026-12-06 | [UI-09_path-preview_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-09_path-preview_browser-390x844.png) | L1 | Chrome 390×844 | UI-09 | 远格预览：前往 0,10 · 2 步 · 粮草 2，确认后才走 |
| 2026-12-06 | [UI-09_boss-confirm_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-09_boss-confirm_browser-390x844.png) | L1 | Chrome 390×844 | UI-09 | 强敌守关确认（8,0），「进入战斗 / 先不挑战」分开 |
| 2026-12-06 | [UI-07_battle-normal_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-07_battle-normal_browser-390x844.png) | L1 | Chrome 390×844 | UI-07 | 普通战：黄巾义军 + 黄巾弓手，底部五将底栏 |
| 2026-12-06 | [UI-07_boss-charge_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-07_boss-charge_browser-390x844.png) | L1 | Chrome 390×844 | UI-07 | 张角读条「蓄力·太平道·呼风·2秒·可打断」+「敌将蓄力·点打断技能，再选中敌将」 |
| 2026-12-06 | [UI-07_boss-interrupt_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-07_boss-interrupt_browser-390x844.png) | L1 | Chrome 390×844 | UI-07 | 一次有效打断落地：提示「已打断！蓄力被取消」，伤害 343 落在张角身上（8656/10000） |
| 2026-12-06 | [UI-07_boss-victory_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-07_boss-victory_browser-390x844.png) | L1 | Chrome 390×844 | UI-07 | 首胜结算：剩余生命 36% · 存活 5 人 · 39 秒，挑战分 136500，倒地 3 次 |
| 2026-12-06 | [UI-11_recover-short_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-11_recover-short_browser-390x844.png) | L1 | Chrome 390×844 | UI-11 | 医帐草药不足：0 份 / 重伤 3 人 / 需要 4 份，逐人显示「草药不足」，应急救助保持禁用 |
| 2026-12-06 | 运行时体检（globalThis.__sgAudit，浏览器 390×844） | 自动测量 | Chrome | 首批六页 | 城池/酒馆/详情/编队/探索（列表·网格·扎营·预览）/普通战/张角战/医帐：逐页 0 条，体检开销 0–2ms |
| 2026-12-06 | [UI-02_tavern-scene_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-02_tavern-scene_browser-390x844.png) | L1 | Chrome 390×844 | 阶段 2 | 酒馆新底图：上半屏灯下柜台（酒坛/酒壶/灯笼/红幡），候选名单压到下半屏 |
| 2026-12-06 | [UI-03_formation-tent_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-03_formation-tent_browser-390x844.png) | L1 | Chrome 390×844 | 阶段 2 | 编队新底图：军帐内景（帐顶垂布/旗架/兵器），六职业与候选在下方，底部动作不被引导条压住 |
| 2026-12-06 | [UI-11_recover-scene_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-11_recover-scene_browser-390x844.png) | L1 | Chrome 390×844 | 阶段 2 | 医帐新底图：帐内药柜与悬挂草药在上，伤势与治疗名单在下 |
| 2026-12-06 | [UI-07_battle-ground_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-07_battle-ground_browser-390x844.png) | L1 | Chrome 390×844 | 阶段 2 | 战斗：敌方卡底半透并加脚下椭圆阴影，开始有站位感（彻底画进场景仍需新立绘） |
| 2026-12-06 | [UI-07_battle-standing_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-07_battle-standing_browser-390x844.png) | L1 | Chrome 390×844 | 阶段 2 | 战斗：去掉浅色底板、卡底压到很淡，敌方人物直接落在雪地上，脚下有阴影 |
| 2026-12-06 | [UI-07_battle-standart_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-07_battle-standart_browser-390x844.png) | L1 | Chrome 390×844 | 阶段 2 | 普通战：两个敌人用新出的全身立绘站在雪路上（脚下有影、名牌在脚下），远处是黄巾营栅 |
| 2026-12-06 | [UI-07_boss-standart_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-07_boss-standart_browser-390x844.png) | L1 | Chrome 390×844 | 阶段 2 | 张角首关战：首领立绘居中站在路上，蓄力读条移到顶部（原来压在人物与名牌上） |
| 2026-12-06 | [UI-07_boss-standart-interrupt_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-07_boss-standart-interrupt_browser-390x844.png) | L1 | Chrome 390×844 | 阶段 2 | 一次有效打断：提示「已打断！蓄力被取消」，伤害落在张角身上 |
| 2026-12-06 | [UI-01_city-capsule-360x800.png](L1-browser/2026-12-06_952c2ca_UI-01_city-capsule-360x800.png) | L1 | Chrome 360×800 + 胶囊标记 | 真机预检 | 粉色框=微信胶囊、橙条=home 指示条：设置键已挪到胶囊左侧，顶栏整体下移避开胶囊 |
| 2026-12-06 | [UI-01_city-capsule-412x915.png](L1-browser/2026-12-06_952c2ca_UI-01_city-capsule-412x915.png) | L1 | Chrome 412×915 + 胶囊标记 | 真机预检 | 长屏同理：设置键在胶囊左侧 |
| 2026-12-06 | [UI-07_battle-capsule-390x844.png](L1-browser/2026-12-06_952c2ca_UI-07_battle-capsule-390x844.png) | L1 | Chrome 390×844 + 胶囊标记 | 真机预检 | 战斗页：顶栏（暂停/远征/×1/跳过）整体落到胶囊下方，敌群脚线随屏高走 |
| 2026-12-06 | [UI-07_battle-capsule-360x800.png](L1-browser/2026-12-06_952c2ca_UI-07_battle-capsule-360x800.png) | L1 | Chrome 360×800 + 胶囊标记 | 真机预检 | 窄屏：胶囊不压顶栏，敌人稳在雪路、名牌在脚下 |
| 2026-12-06 | [UI-07_battle-capsule-412x915.png](L1-browser/2026-12-06_952c2ca_UI-07_battle-capsule-412x915.png) | L1 | Chrome 412×915 + 胶囊标记 | 真机预检 | 长屏：同上 |
| 2026-12-06 | [UI-01_city_browser-480x854.png](L1-browser/2026-12-06_952c2ca_UI-01_city_browser-480x854.png) | L1 | Chrome 480×854 | UI-01 | 宽屏城池：建筑热区收紧到 88x88 后不再互相重叠（此前医帐与仓库热区咬住，点牌匾边会开出另一处建筑） |
| 2026-12-06 | [UI-05_workshop_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-05_workshop_browser-390x844.png) | L1 | Chrome 390×844 | UI-05 | 工坊：打造/装备/强化重铸/道具四页签，彩色专属两件的「未达成」状态可读 |
| 2026-12-06 | [UI-06_warehouse_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-06_warehouse_browser-390x844.png) | L1 | Chrome 390×844 | UI-06 | 仓库：分类页签与容量行可读，页签不再出屏 |
| 2026-12-06 | [UI-06_manor_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-06_manor_browser-390x844.png) | L1 | Chrome 390×844 | UI-06 | 庄园：工人分配与产出预览可读，长数字串已折行 |
| 2026-12-06 | [UI-10_tower_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-10_tower_browser-390x844.png) | L1 | Chrome 390×844 | UI-10 | 试炼塔：层列表与「从第 1 层继续 / 扫荡 / 连续扫荡」入口齐全 |
| 2026-12-06 | [UI-12_quests_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-12_quests_browser-390x844.png) | L1 | Chrome 390×844 | UI-12 | 任务与图鉴：已领/未领状态可读 |
| 2026-12-06 | [UI-13_settings_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-13_settings_browser-390x844.png) | L1 | Chrome 390×844 | UI-13 | 设置：存档摘要、引导进度与开关区可读 |
| 2026-12-06 | [UI-01_city-detail_browser-390x844.png](L1-browser/2026-12-06_952c2ca_UI-01_city-detail-390x844.png) | L1 | Chrome 390×844 | UI-01 精修 | 城池逐页精修：设置徽章补回齿轮+「设置」标签、军令旗杆去掉下端拖尾、状态字提到 17 号、领取钮上移；体检 0 条 |
| 2026-12-06 | [UI-01_city-detail_browser-480x854.png](L1-browser/2026-12-06_952c2ca_UI-01_city-detail-480x854.png) | L1 | Chrome 480×854 | UI-01 精修 | 宽屏复验：领取钮与底栏留出约 30px（此前仅 13.5px）、医帐与仓库牌匾不重叠、顶栏与设置徽章完整；体检 0 条 |
| 2026-12-07 | [UI-02_tavern-detail_browser-390x844.png](L1-browser/2026-12-07_952c2ca_UI-02_tavern-detail_browser-390x844.png) | L1 | Chrome 390×844 | UI-02 精修 | 酒馆逐页精修：资质胶囊与姓名/费用左边界对齐、费用栏不再压到右侧按钮、缺肖像首字占位加资质色描边、底部说明固定宽度不贴边；体检 0 条 |
| 2026-12-07 | [UI-02_tavern-detail_browser-480x854.png](L1-browser/2026-12-07_952c2ca_UI-02_tavern-detail_browser-480x854.png) | L1 | Chrome 480×854 | UI-02 精修 | 宽屏复验：修掉「换一批」被新手引导条盖住的误触（体检 3 条→0 条），候选列表按引导上沿自适应抬起；三卡完整、占位可辨 |
| 2026-12-06 | [2026-12-06_check.txt](release-gates/2026-12-06_check.txt) | 门禁 | Node | 静态门禁 + 单测 | 六门禁全绿，422 通过 + 1 条 F04 哨兵（共 423 用例，60 个测试文件） |
| 2026-12-06 | [2026-12-06_size.txt](release-gates/2026-12-06_size.txt) | 门禁 | Node / 微信构建产物 | R-02 | 主包 2.15MB / 启动包 2.74MB / 整包 13.09MB，通过 |
| 2026-12-06 | [2026-12-06_release.txt](release-gates/2026-12-06_release.txt) | 门禁 | Node / 微信构建产物 | R-01 | 722 个产物文件零命中，通过 |
| 2026-12-07 | [2026-12-07_check.txt](release-gates/2026-12-07_check.txt) | 门禁 | Node | 静态门禁 + 单测 | 六门禁全绿，430 通过 / 60 个测试文件。⚠️ 该日志此前未登记，本行为 2026-12-08 补登；它是缺口核查文档「12-07 门禁日志」的唯一佐证 |
| 2026-12-08 | [2026-12-08_check.txt](release-gates/2026-12-08_check.txt) | 门禁 | Node | 静态门禁 + 单测 | 六门禁全绿，447 通过 / 62 个测试文件，退出码 0。本轮只做文档口径校准、未改运行代码，是缺口核查文档末尾数字的基线佐证 |
| 2026-12-08 | [2026-12-08_build-wechat.txt](release-gates/2026-12-08_build-wechat.txt) | 构建 | Cocos Creator 3.8.8 | 产物完整性 | 提交 `d21a25e`，AppID `wxea588bc5fcf49e94`，竖屏。构建完成 exit=36（契约：36 成功），产物在 `app/build/wechatgame`；15 张配置表齐全且导入文件在、启动场景在 main、分包登记一致、AppID 合法 |
| 2026-12-08 | [2026-12-08_size.txt](release-gates/2026-12-08_size.txt) | 门禁 | Node / 微信构建产物 | R-02 | 同日同包：主包 2.15MB / 启动包 2.76MB（预算 3.00MB）/ 整包 14.50MB（预算 20.00MB），全部在预算内 |
| 2026-12-08 | [2026-12-08_release.txt](release-gates/2026-12-08_release.txt) | 门禁 | Node / 微信构建产物 | R-01 | 同日同包：738 个文件（文本匹配 443 个）零命中，新入口特征在包内 |
| 2026-12-09 | [2026-12-09_check.txt](release-gates/2026-12-09_check.txt) | 门禁 | Node | 静态门禁 + 单测 | 六门禁全绿，477 通过 / 67 个测试文件，退出码 0（六图机关与奇物效果落地后的基线） |
| 2026-12-09 | [2026-12-09_build-wechat.txt](release-gates/2026-12-09_build-wechat.txt) | 构建 | Cocos Creator 3.8.8 | 产物完整性 | 提交 `a5e0304`，AppID `wxea588bc5fcf49e94`，竖屏。构建完成 exit=36；15 张配置表齐全且导入文件在、启动场景在 main、分包登记一致、AppID 合法 |
| 2026-12-09 | [2026-12-09_size.txt](release-gates/2026-12-09_size.txt) | 门禁 | Node / 微信构建产物 | R-02 | 同日同包：主包 2.16MB / 启动包 2.76MB（预算 3.00MB）/ 整包 14.51MB（预算 20.00MB），全部在预算内 |
| 2026-12-09 | [2026-12-09_release.txt](release-gates/2026-12-09_release.txt) | 门禁 | Node / 微信构建产物 | R-01 | 同日同包：738 个文件（文本匹配 443 个）零命中，新入口特征在包内 |
| 2026-12-07 | [f04-scan-2026-12-07.md](f04-scan-2026-12-07.md) | 扫描表 | Node / Vitest | F04 | 蓄力威力 × 队伍矩阵 + 死墙诊断：致命值必须绑定教学战（全局 flat 130 → 改动阵容 0/20）；致命值只给有打断源的队伍（最弱队 Lv1 在 flat 80 以上就 0/20） |
| 2026-12-07 | [first-battle-measurement.json](first-battle-measurement.json) | 自动测量 | Node / Vitest | F04 | 口径落地后重算：首发五人不打断在 Lv1/Lv2 均 **0/20 胜**、打断 20/20（残血 422‰ / 532‰）；Lv3 不打断也能赢但残血只有 142‰（打断 614‰）；没有打断源的队伍 20/20（451‰）、零进度最弱队 20/20；改动阵容 20/20（825‰）、强队 20/20（955‰） |

## 采集方式

1. 浏览器自检：`app` 目录 `npm run check:evidence:plan`，按输出清单逐页截图；本轮 390×844 与 1080×2400 两档。
2. 真机：微信开发者工具构建后扫码，按页面/流程逐项截图；时序操作录屏。
3. 完成后把文件名与结论填进「已采集证据」；只有索引里出现的证据才算关闭项。

### 探索火炬复验

2026-12-05 本地 Web 构建，390×844 浏览器。进入涿郡后，底图中央无固定火光。队伍从 (0,11) 移到 (1,11) 后，火炬所在格随之更新。画面证据仅覆盖浏览器。

[当前版行军截图](L1-browser/2026-12-05_expedition-torch_browser-390x844.png)

### 编队页按真原稿重做（2026-12-07）

用户提供真原稿（前排/后排六张大人物卡），确认为结构级变更后重做编队页。此前实现为六职业分组，与真原稿不符。重做后：战力行 → 前排 3 / 后排 3 大卡（头像+姓名+兵种、选中金框、伤标血条、空位加号）→ 全部/前排/后排三页签 → 两列候选 → 方案管理行 → 单个确认编队按钮。满队换人链路（先点被换下者写 swapUid、再点候选替换、确认框显示职业人数变化）保持不变。

| 日期 | 证据 | 级别 | 环境 | 项 | 结论 |
| --- | --- | --- | --- | --- | --- |
| 2026-12-07 | [2026-12-07_952c2ca_UI-03_formation-redo_browser-390x844.png](L1-browser/2026-12-07_952c2ca_UI-03_formation-redo_browser-390x844.png) | L1 | Chrome 390×844 | UI-03 重做 | 六张大卡/战力行/三页签/两列候选/管理行/确认按钮全部到位，与引导条分开；体检 0 条 |
| 2026-12-07 | [2026-12-07_952c2ca_UI-03_formation-redo_browser-480x854.png](L1-browser/2026-12-07_952c2ca_UI-03_formation-redo_browser-480x854.png) | L1 | Chrome 480×854 | UI-03 宽屏 | 候选与管理行不再重叠（此前候选第二行被压），候选按空间裁剪；体检 0 条 |
| 2026-12-07 | [2026-12-07_952c2ca_UI-03_formation-redo_browser-960x1708.png](L1-browser/2026-12-07_952c2ca_UI-03_formation-redo_browser-960x1708.png) | L1 | Chrome 960×1708 | UI-03 高分辨率 | 候选区说明行完整、候选卡与管理行之间干净无重叠文字；体检 0 条 |
| 2026-12-07 | [2026-12-07_952c2ca_UI-03_formation-picked_browser-390x844.png](L1-browser/2026-12-07_952c2ca_UI-03_formation-picked_browser-390x844.png) | L1 | Chrome 390×844 | UI-03 选中态 | 点选前排卡后金框、「当前选中」行、详情/自动/下阵/取消四按钮显示，与三页签留有间距；体检 0 条 |
| 2026-12-07 | [2026-12-07_952c2ca_UI-09_expedition-actions_browser-390x844.png](L1-browser/2026-12-07_952c2ca_UI-09_expedition-actions_browser-390x844.png) | L1 | Chrome 390×844 | UI-09 精修 | 右上操作列六按钮加语义图标（全图/行囊/队伍/回城卷轴/撤退回城/目标），撤退红色警示；体检 0 条 |
| 2026-12-07 | [2026-12-07_952c2ca_UI-09_expedition-actions_browser-480x854.png](L1-browser/2026-12-07_952c2ca_UI-09_expedition-actions_browser-480x854.png) | L1 | Chrome 480×854 | UI-09 宽屏 | 操作列完整不被胶囊遮挡；被 HUD 盖住的格子不绑点击，消除 cell↔目标按钮误触（体检 1→0）；地图无空洞 |
| 2026-12-07 | [2026-12-07_952c2ca_UI-09_expedition-camp_browser-390x844.png](L1-browser/2026-12-07_952c2ca_UI-09_expedition-camp_browser-390x844.png) | L1 | Chrome 390×844 | UI-09 扎营 | 无伤时主按钮显示「无需休整」暗色只读，与「关闭」同级，不再摆一个点了没反应的确认；体检 0 条 |
| 2026-12-07 | [2026-12-07_952c2ca_UI-09_expedition-camp_browser-480x854.png](L1-browser/2026-12-07_952c2ca_UI-09_expedition-camp_browser-480x854.png) | L1 | Chrome 480×854 | UI-09 扎营宽屏 | 宽屏扎营层级一致，烹饪/整备/侦察/关闭完整不重叠；体检 0 条 |
| 2026-12-07 | [2026-12-07_952c2ca_UI-09_expedition-preview_browser-390x844.png](L1-browser/2026-12-07_952c2ca_UI-09_expedition-preview_browser-390x844.png) | L1 | Chrome 390×844 | UI-09 路径预览 | 标题居中、路线/风险/负重/停止原因左对齐成清单、行距拉开；风险红字醒目，按钮分离；体检 0 条 |
| 2026-12-07 | [2026-12-07_952c2ca_UI-09_expedition-preview_browser-480x854.png](L1-browser/2026-12-07_952c2ca_UI-09_expedition-preview_browser-480x854.png) | L1 | Chrome 480×854 | UI-09 预览宽屏 | 宽屏预览弹层五行清单清晰、与引导条分离、按钮主次分明；体检 0 条 |

### 战斗页逐页打磨（2026-12-07）

| 日期 | 证据 | 级别 | 环境 | 项 | 结论 |
| --- | --- | --- | --- | --- | --- |
| 2026-12-07 | [2026-12-07_952c2ca_UI-07_battle-detail_browser-390x844.png](L1-browser/2026-12-07_952c2ca_UI-07_battle-detail_browser-390x844.png) | L1 | Chrome 390×844 | UI-07 精修 | 集火提示整条可读；底栏头像放大、选中箭头指向「技能·周仓」；敌方飘字带暗底与归属箭头，不与名牌重叠 |
| 2026-12-07 | [2026-12-07_952c2ca_UI-07_battle-detail_browser-480x854.png](L1-browser/2026-12-07_952c2ca_UI-07_battle-detail_browser-480x854.png) | L1 | Chrome 480×854 | UI-07 宽屏 | 宽屏底栏五人仍完整、技能标题不与按钮抢位；伤害数字有暗底与指向箭头，无遮挡或裁切 |
| 2026-12-07 | [2026-12-07_952c2ca_UI-07_battle-detail_browser-960x1708.png](L1-browser/2026-12-07_952c2ca_UI-07_battle-detail_browser-960x1708.png) | L1 | Chrome 960×1708 | UI-07 高分辨率 | 头像姓名/血条/自动状态清楚，选中箭头、分隔线与技能归属标题层次分明；集火胶囊与飘字完整 |
| 2026-12-07 | [2026-12-07_952c2ca_UI-07_battle-damage_browser-390x844.png](L1-browser/2026-12-07_952c2ca_UI-07_battle-damage_browser-390x844.png) | L1 | Chrome 390×844 | UI-07 伤害归属 | 我方受击红字在头像上方错层显示，暗底+指向箭头明确归属；不再与打断角标/选目标提示共用一条 y |
| 2026-12-07 | [2026-12-07_952c2ca_UI-07_battle-pause_browser-390x844.png](L1-browser/2026-12-07_952c2ca_UI-07_battle-pause_browser-390x844.png) | L1 | Chrome 390×844 | UI-07 集火原因 | 暂停后集火胶囊同时显示「集火：黄巾义军」与「手动暂停」，两段分色完整不被裁切 |

### 机制样板对照记录（2026-12-08）

| 日期 | 证据 | 级别 | 环境 | 项 | 结论 |
| --- | --- | --- | --- | --- | --- |
| 2026-12-08 | [mechanism-contrast.json](mechanism-contrast.json) | 自动测量 | Node / Vitest，真实表 + 真实会话 + 真实引擎 | 虎牢令 / 赤壁战前准备 | 固定种子 777，各组内同阵容：虎牢有令进正门、无令寻路避开正门（Boss 装配不变）；赤壁不准备战败、东风+清两船获胜，敌方火船 2→0，校验和 3352524671→1777738804。此记录证明规则接上，不替代真人首玩 |
