# 模拟城池大冒险

仓库内项目名为《三国模拟城池》。当前集成分支为 `feature/sgcity-all`，工程在 `app/`，使用 Cocos Creator 3.8.8 和 TypeScript。微信单机版的业务与存档在本地运行。

## 从这里开始

- **主线与爬塔交替实测** → [按章节换玩法，八图通关后接续至 1500 层](docs/evidence/2026-12-17-S8-主塔交替/README.md) · 草药、重伤、前两道守关及红装对照。

- **试炼塔后期实测** → [八图首通接续爬塔至 1500 层](docs/evidence/2026-12-17-S8-试炼塔/README.md) · 两种预算、塔内换装与手动打断对照。
- **养成与界面实测** → [紫橙红九套装备、十二条职业分支与后期平衡](docs/evidence/2026-12-17-S7-转职与套装/README.md) · [微信模拟器界面与守关复验](docs/evidence/2026-12-17-微信修复复验/README.md)。

- **分阶段开发计划** → [可玩性与养成经济整合计划](docs/三国模拟城池-可玩性与养成经济分阶段开发计划-2026-12-17.md) · [武将与配装实测](docs/三国模拟城池-武将装备与整体可玩性优化建议-2026-12-17.md) · [S1 首轮实测](docs/evidence/2026-12-17-S1-战斗与经济/README.md) · [养成系统与八图长测](docs/evidence/2026-12-17-S2-养成/README.md) · [南中、练兵与带治疗编队对照](docs/evidence/2026-12-17-S6-南中/README.md)。
- **A 批自动回归通过** → [草药·经济·装备·工坊·酒馆重设计 v2](docs/三国模拟城池-草药经济装备酒馆重设计-2026-12-17.md) · [A 批回归证据](docs/evidence/2026-12-17-A批回归/README.md) · [v1 原始诊断](docs/evidence/2026-12-17-经济重设计诊断/README.md)。已修复带奖回城、重复采集，取消酒馆持有上限，打通已知橙装和塔装的打造条件。下一批重建模拟基线。
- **当前质量** → [12 月 16 日晚复核报告](docs/三国模拟城池-开发进度与质量复核-2026-12-16.md) · [修复记录与复验](docs/evidence/2026-12-16-开发质量复核/README.md)。Q1～Q5 代码修复已完成并通过微信模拟器启动复验；短屏档与真机回归待做。
- **接着开发** → [下一轮任务与验收](docs/三国模拟城池-后续开发计划-2026-12-16.md) · [按时期新地图草案](docs/三国模拟城池-新地图规划-按时期-2026-12-16.md)。周瑜、貂蝉两篇已接实战，含赵云和关羽在内的 58 篇处于过渡领取阶段。
- **上午样稿与验收** → [合并修复与赵云样稿](docs/三国模拟城池-合并修复与赵云样稿-2026-12-16.md) · [浏览器实测截图](docs/evidence/2026-12-16-合并修复与赵云/README.md)。
- **查历史依据** → [逐页原型与验收项](docs/三国模拟城池-后续开发与优化执行计划-合并版.md#ui-tasks) · [12 月 14 日任务书](docs/三国模拟城池-下一阶段开发任务书-2026-12-14.md)。
- **查看进度** → [阶段 0–1 实测与复核](docs/三国模拟城池-阶段0-1-基线与问题清单.md) · [证据索引](docs/evidence/testable-v1/index.md)。自动化、浏览器、微信真机和首玩分别记录。
- **改代码或出包** → [开发约定](AGENTS.md) · [模块契约](doc/contracts/sgcity-seams.md) · [构建与预览](docs/sgcity-发布构建.md)。

## 按问题查资料

| 要查什么 | 从哪里查 |
|---|---|
| 产品规则、养成和首玩目标 | [可玩性基线 v3.3](docs/三国模拟城池-可玩性重构计划-v2.md)，其中旧里程碑用于追溯 |
| 武将、装备、地图和塔层的设计 | [武将](docs/三国模拟城池-武将配置总表-v1.md) · [装备与专武](docs/三国模拟城池-装备与专武配置总表-v1.md) · [探索与试炼塔](docs/三国模拟城池-探索与试炼塔玩法总表-v1.md) |
| 当前数值与生成方式 | [运行配置源](shared-config/sgcity/) · [M8 生成说明](docs/三国模拟城池-M8内容生成说明.md) |
| 页面设计与行为 | [第四轮五张玩家原稿](docs/三国模拟城池-第四轮美术与UI优化计划.md) · [12 月 5 日八张原型及总览](docs/三国模拟城池-第四轮美术与UI优化计划.md#prototypes) · [页面与流程验收手册](docs/三国模拟城池-可测试版本UI收口与整改计划-v1.md) |
| 接口与迁移 | [战斗](doc/contracts/sgcity-battle.md) · [数据](doc/contracts/sgcity-data.md) · [网格](doc/contracts/sgcity-grid.md) · [会话](doc/contracts/sgcity-session.md) · [存档](doc/contracts/sgcity-save.md) |
| 素材覆盖与来源 | [武将素材清单](doc/assets/role-asset-inventory.md) · [美术登记](doc/assets/art-registry.json) · [早期角色风格](doc/assets/ART-STYLE.md) · [原件及量化记录](doc/assets/sg2c-3-quantize.md) · [音频台账](doc/assets/sgcity-audio-ledger.md) |
| 真机与发布 | [真机回归清单](docs/sgcity-真机回归清单.md) · [提审草稿](docs/sgcity-提审材料.md) |

## 资料有分歧时

1. 查目标用产品基线和当前计划中已确定的调整。查已实现行为用源码、源配置和相应测试。两者有差距时在当前计划登记。
2. 三份设计总表直接参与生成。保留文件名和机器读取的数据行，旧 ID、首发阵容和调平例外见生成说明。
3. 验收只认对应构建、存档与设备的证据。早期[页面布局](docs/evidence/ui-layout-2026-12-03/README.md)、[界面调整](docs/evidence/ui-polish-2026-12-04/README.md)、[立绘去白底](docs/evidence/spine-alpha-2026-12-04/README.md)和[主城重绘](docs/evidence/city-redesign-2026-12-04/README.md)保留作前后对照。

过往已入库的任务书、分批报告和旧版计划可在 Git 提交 `952c2ca` 查阅。先用 `git -c core.quotepath=false ls-tree -r --name-only 952c2ca -- docs doc/reports` 查路径，再用 `git show "952c2ca:相对路径"` 查看原文。
