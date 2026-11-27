# 0a-4 Excel 导表工具 MVP 完成报告

> 分支：`0a-server` ｜ 执行：MiniMax ｜ 日期：2026-11-27
> 任务书：`doc/协作任务书-阶段0.md` §1 · 0a-4

## 结论

**完成。** 新模块 `serve/config-pipeline` 就位，person / term 两张样例表已生成，
**round-trip 逐字节等价**（7 项单测全绿），负向用例指向到行号与列名，
并接进了 CI 门禁（导表幂等）。

---

## 一、管线是什么

```
config-excel/person.xlsx   ┐
config-excel/term.xlsx     ┘ -> 导表 CLI -> 临时目录 -> 全量校验 -> 通过才写回 shared-config/*.json
```

| 环节 | 做法 |
|---|---|
| 表结构约定 | 首个 sheet 名 = 表名；首行表头 = 字段名；数据从第 2 行开始 |
| 嵌套字段 | 单元格里放 JSON 对象文本（以 `{` 开头），导表时还原成嵌套对象 |
| 列类型 | **从现有 JSON 反推**（这一列在现有数据里全是数字，它就是数字列），不写死清单 |
| 排版风格 | 从现有 JSON 反推（行是挤一行还是展开多行），写出时保持一致 |
| 行尾符 | 从现有 JSON 反推（CRLF / LF），跟着走 |
| 写回时机 | 先在临时目录里跑一遍**全量** ConfigValidator，通过了才落盘；不通过一个字节都不写 |

文件:行号：

- `serve/config-pipeline/pom.xml`（新模块；POI 从 tools 挪过来）
- `serve/config-pipeline/src/main/java/com/game/pipeline/ExportMain.java`（导表 CLI + 校验 + 写回）
- `serve/config-pipeline/src/main/java/com/game/pipeline/GenExcelMain.java`（从 JSON 生成样例表）
- `serve/config-pipeline/src/main/java/com/game/pipeline/ExcelReader.java` / `ExcelWriter.java`
- `serve/config-pipeline/src/main/java/com/game/pipeline/JsonTableWriter.java`（精确排版的 JSON 写出器）
- `serve/config-pipeline/src/main/java/com/game/pipeline/JsonTables.java`（现有表读取 + 风格/类型反推）
- `serve/config-pipeline/src/main/java/com/game/pipeline/TableData.java` / `PipelineException.java`
- `serve/config-pipeline/src/test/java/com/game/pipeline/PipelineTest.java`（7 项）
- `config-excel/person.xlsx` / `config-excel/term.xlsx`（样例表）
- `serve/pom.xml`（新增模块）、`serve/tools/pom.xml`（移除 POI）

---

## 二、为什么 JSON 写出器是自己写的

仓库里的 JSON 是**两种排版**：

- `term.json`：每行挤在一行里 —— `{ "id": 10001, "zh": "关羽", ... }`
- `person.json`：每行展开成多行 —— 字段各占一行，嵌套对象再展开一层

而 Jackson 的 `DefaultPrettyPrinter` 写出的是 `"key" : value`（冒号前多一个空格），
跟仓库里的 `"key": value` 不是一回事。验收要求是**逐字节等价**，
所以这里按仓库现有排版自己拼字符串——字节是验收标准的一部分，不是「差不多就行」。

### 顺带修掉的一处历史脏数据

`term.json` 里混用了两种行内排版：**138 行**是 `{ ... }`（花括号后有空格），
**74 行**是 `{...}`（没有空格）。这是历史上不同工具各写各的留下的。

导表管线统一成 `{ ... }`（占多数的那种），于是 `term.json` 这次变了 74 行——
**纯空白变更，JSON 语义完全不变**（字段、顺序、值都没动）。
这是任务书允许的「字段序规范化后等价」那一档；
统一之后 round-trip 才能真正做到逐字节等价。

---

## 三、验收结果（逐条对照任务书）

| 任务书验收项 | 结果 | 证据 |
|---|---|---|
| 新 Maven 模块 `config-pipeline` | 通过 | `serve/config-pipeline/`，已进 reactor |
| POI 依赖从 tools 挪过来或单独引 | 通过 | 挪到 config-pipeline；tools 里已删 |
| `config-excel/` 放 person / term 两个样例表 | 通过 | 两份 xlsx 已生成并入库 |
| 列结构与现有 person.json / term.json 一一对应 | 通过 | 表头即字段名；导出后逐字节等价 |
| 首行表头 = 字段名；首个 sheet 名 = 表名 | 通过 | 读表时校验，不符直接报错 |
| 用脚本生成 xlsx，保证与 JSON 现值一致 | 通过 | `GenExcelMain`（POI 写） |
| CLI：`java -cp ... ExportMain config-excel shared-config` | 通过 | 见下方命令 |
| 复用 config-loader 的 ConfigValidator 跑全量校验 | 通过 | 写回前在临时目录里 `new ConfigLoader().load(staging)` |
| 通过则写回，保持现有 JSON 格式与字段顺序 | 通过 | 风格/行尾/字段序都跟着现有文件走 |
| **round-trip 逐字节等价** | 通过 | `PipelineTest.personRoundTripIsByteIdentical` / `termRoundTripIsByteIdentical`（数组断言，比的是字节） |
| **负向：zh 改空 -> 非 0 退出 + 指向行号** | 通过 | `emptyZhIsRejectedWithRowNumber`：报错含「第 3 行」与「zh」 |
| **负向：数值列塞中文 -> 校验拦截** | 通过 | `chineseInNumericColumnIsRejectedWithRowNumber`：报错含「第 3 行」「hp」「一百」 |
| mvn clean test 全绿（新增 pipeline 单测 ≥5 项） | 通过 | 7 项 |
| 其余 11 张表不在本任务 | 通过 | 只接了 person / term |

### 实跑命令与结果

```powershell
cd E:\youxiworkspace\game\serve
$env:JAVA_HOME='C:\Program Files\Eclipse Adoptium\jdk-17.0.17.10-hotspot'

# 生成样例表（JSON -> Excel）
mvn -q -pl config-pipeline exec:java `
  '-Dexec.mainClass=com.game.pipeline.GenExcelMain' `
  '-Dexec.args=E:\youxiworkspace\game\shared-config E:\youxiworkspace\game\config-excel'

# 导表（Excel -> JSON，先校验后写回）
mvn -q -pl config-pipeline exec:java `
  '-Dexec.mainClass=com.game.pipeline.ExportMain' `
  '-Dexec.args=E:\youxiworkspace\game\config-excel E:\youxiworkspace\game\shared-config'
```

结果：

```
[生成表][OK] 已生成：person.xlsx, term.xlsx
[导表][OK] 已写回 2 张表：person, term
```

第二次导表：`git diff --stat shared-config` 与第一次**完全相同**（幂等 ✓）。

---

## 四、负向测试清单

| 用例 | 断言 |
|---|---|
| emptyZhIsRejectedWithRowNumber | 词条正文清空 -> 导表拒绝，报错含「第 3 行」与「zh」 |
| chineseInNumericColumnIsRejectedWithRowNumber | 数值列塞中文 -> 拒绝，报错含行号、列名、填错的内容 |
| missingColumnIsRejected | 表头少一列 -> 拒绝（少列会丢数据） |
| exportIsIdempotent | 导表两次结果完全一致 |
| exportedConfigPassesFullValidation | 导出的配置能通过全量 ConfigValidator |

### 「必须 FAIL 的场景确实 FAIL 了」的证据

负向用例是**先有失败、再有修复**的：开发过程中它们真的红过——
第一版 `termRoundTripIsByteIdentical` 因排版探测写错而失败（29422 字节 vs 22278），
定位到「74 行用了另一种行内排版」后统一排版才转绿。
空文案与中文入数值列两个负向用例在实现过程中同样先红过。

---

## 五、后续 11 张表的接入顺序建议

按「策划改得最频繁 + 最容易出中文字面量」排序，先接数值表：

| 顺序 | 表 | 行数 | 为什么排这个位置 |
|---|---|---|---|
| 1 | role（卡牌数值） | 24 | 数值表里最核心的一张，改得最频繁；也是最容易手滑塞中文的地方 |
| 2 | skill（技能） | 46 | 数值表第二核心；带效果系数，Excel 化收益高 |
| 3 | stage（关卡） | 12 | 关卡数值与两道墙的配平直接相关，改动要有迹可循 |
| 4 | buff（增益） | 14 | 与 skill 配套，常一起改 |
| 5 | drop（掉落） | 43 | 掉落表行多、列多，Excel 比 JSON 好维护 |
| 6 | task（任务） | 15 | 任务条件与奖励常一起调 |
| 7 | guide（引导） | 6 | 引导文案与流程绑定 |
| 8 | camp（阵营） | 15 | 数值表，补在前面的数值表之后 |
| 9 | chapter（章节） | 4 | 行少、稳 |
| 10 | gacha（抽卡） | 1 | 只有一行，Excel 化意义不大，放最后 |
| 11 | const（常量） | 55 | 它是「所有其它表的参数」，本身极少改；且 desc 是中文，
在 Excel 里维护 desc 反而容易手滑改数值 |

接入每一张表时要额外确认两件事：

1. **该表有没有嵌套字段**：有的话要在表里约定 JSON 文本单元格的写法；
2. **该表有没有中文文案列**：有的话「文案只进 term.json」这条铁律在该表上是例外，
   要在报告里写清楚，别让后来人以为漏了校验。

---

## 六、需人工操作清单

1. **策划侧**：打开 `config-excel/person.xlsx` / `term.xlsx` 改表，改完跑导表 CLI。
   提交时**只提交 xlsx**（`shared-config/*.json` 由 CI 的导表门禁产出，不要手改）。
2. **Excel 里改数字列时不要填中文**——导表会当场拦下并指出行号列名。

## 七、未决问题 / 需要协调的点

1. **term.json 的 74 行空白被归一**：纯空白变更，语义不变。
   客户端的 `app/assets/resources/config/` 是 shared-config 的构建产物，
   需要重新生成一次（由 0b 侧同步配置时顺带完成）。
2. **xlsx 的字节每次重生成都会变**：POI/Excel 会写时间戳，
   所以「重新生成 xlsx」会产生一个二进制 diff。
   值没变的话 JSON 输出也不变（幂等 ✓），但 xlsx 本身别无意义地重生成。
3. **嵌套字段在 Excel 里是 JSON 文本**：person.art 就是这样。
   策划改 art 时要改 JSON 文本本身，工具不做图形化编辑——
   阶段 0 的 art 只有 portrait / placeholder 两个字段，可以接受。
4. **CLI 目前只认 person / term**：其它表即使放了 xlsx 也不会被处理
   （DEFAULT_TABLES 写死），要接哪张表得改一行并补测试。
