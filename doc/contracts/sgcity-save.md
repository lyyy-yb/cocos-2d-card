# 《三国模拟城池》存档契约（sgcity-save）

2026-12-17 兼容补充。新建塔层的 floorRun.guardRevision 为 2。版本 1 保留原第 150 层起的首领、第 210 层起的精英和原前哨，缺省仍用旧敌组和基础数值。失败或完成后重新开层才转入新规则。不补写旧局，不变更种子、结算键及首通记录。

> 版本 v1.0（2026-12-01，战斗线定稿，对应任务 sg1a-3）  
> 产品结构见[可玩性基线](../../docs/三国模拟城池-可玩性重构计划-v2.md)，当前任务见[项目入口](../../README.md)。
> 接缝总表：doc/contracts/sgcity-seams.md —— 重点 §6 接缝三：存储与存档、§8 共享文件与变更流程  
> 状态：已定稿，等待集成方评审。

## 0. 范围

存档引擎（standalone/save/）只做通用机制：两个槽位、写入顺序、损坏恢复、逐版本迁移。

状态类型、校验函数、迁移函数由内容线提供，通过 SaveSchema 注入。引擎不 import standalone/domain，也不认识任何游戏概念。

## 1. 接口

~~~ts
export function createSaveStore<S>(backend: StorageBackend, schema: SaveSchema<S>, options?: SaveStoreOptions): StatePersistence<S>

export interface SaveSchema<S> {
    saveVersion: number;
    validate(raw: unknown): raw is S;
    migrate: Readonly<Record<number, (raw: unknown) => unknown>>;
}

export interface SaveStoreOptions {
    mainKey?: string;
    backupKey?: string;
}
~~~

- backend 是 contract/storage.ts 的 StorageBackend，由平台适配层提供（微信本地缓存，拿不到时退到内存）。
- 返回的是 contract/persistence.ts 的 StatePersistence<S>：load 与 save 都不抛异常。
- 第三个参数是可选的：默认键名 sgcity.save.main 与 sgcity.save.backup。编排器可以用它换键名，但同一台设备的键名必须稳定。

## 2. 槽位与信封格式

两个槽位：主档与备份。备份槽存的是**上一份主档的原文**，不是重新序列化的结果。

主档与备份的内容都是信封：

~~~json
{ "saveVersion": 3, "state": { "...": "..." } }
~~~

- 版本号在信封上，不依赖状态内部有没有版本字段。状态内部若带版本号，由迁移函数负责同步。
- 信封格式是引擎的私有格式，内容线不直接拼字符串。
- 存档必须远小于 1MB：微信单键约 1MB、总量约 10MB，超了写不进去。

## 3. 写入顺序（原子策略）

save(state) 按顺序做三件事，任何一步失败都返回 false，并且**不会**把存档写坏：

1. **校验**：schema.validate(state) 不通过就直接返回 false，一个字节都不写。非法状态（例如资源为负）不会污染存档。
2. **备份**：读当前主档原文，写进备份槽。没有主档（新档第一次保存）就跳过这一步。
3. **写主档**：把新信封写进主档槽。

失败语义：

- 第 2 步失败：主档没动过，旧档仍然完整可用，返回 false。
- 第 3 步失败：主档要么保持旧内容，要么写了一半变成坏数据；两种情况备份槽里都有一份完整的上一版，返回 false。
- 序列化失败（状态里有循环引用等）：返回 false，不写。

因此**任何一次写失败之后，磁盘上至少有一份完整可用的存档**。这就是「掉电模拟」要验的性质。

## 4. 读取与恢复

load() 的顺序：

1. 读主档：解析信封 → 版本判断 → 迁移 → 校验。任一步失败就当主档不可用。
2. 主档不可用时读备份，同样走一遍。备份可用就返回它，source 标 backup。
3. 两个槽都不可用时：
   - 两个槽都是空的（读出来是 null）→ ok 为 false，reason 为 empty，表示从没有存过，开新档；
   - 否则 → ok 为 false，reason 为 unrecoverable，detail 里写明主档与备份各自失败在哪一步。

约束：

- load 不抛异常，任何异常都转成失败原因。
- load 绝不返回半截对象：状态要么完整通过 validate，要么整份作废。
- load 不写盘：主档损坏时不会用默认档把它盖掉。回退备份后，由调用方在下次 save 时把主档修好。
- 读不出来（平台存储抛异常）算「有内容但不可用」，报 unrecoverable，不报 empty，避免玩家看到空档提示而丢进度。

## 5. 迁移

- 迁移逐版本执行：存档版本 1、当前版本 3，就依次执行 migrate[1]、migrate[2]。
- 缺任何一版迁移，明确失败，不跳版，也不「尽量迁」。失败原因写进 detail。
- 存档版本高于当前 schema.saveVersion（来自更新的版本）：不降级读，当作不可用。
- 迁移函数抛异常：当作该版迁移失败。
- 迁移完成后仍要过 validate；迁移结果不合法就整份作废。
- 迁移成功时 load 返回 migratedFrom，值是迁移前的版本号。界面可以据此提示「存档已升级」。
- 迁移是纯函数：同一个输入必须得到同一个输出。

## 6. 错误语义

| 情况 | ok | reason / source |
|---|---|---|
| 主档可用 | true | source = main |
| 主档不可用、备份可用 | true | source = backup |
| 主档可读但要迁移 | true | source = main，migratedFrom = 旧版本号 |
| 两个槽都是空的 | false | reason = empty |
| 主档与备份都有内容但都不可用 | false | reason = unrecoverable |
| 存档版本高于引擎 | false | reason = unrecoverable |
| 缺某一版迁移 | false | reason = unrecoverable |

save 的返回：成功 true，失败 false。失败时磁盘上的旧档仍然完整可用。

## 7. 给内容线的须知

- 内容线提供 SaveSchema：saveVersion、validate、migrate 三样。
- validate 要真的校验：资源不能为负、id 必须存在、枚举值合法。存档引擎只调用它，不理解业务。
- migrate 的键是「从哪个版本迁出」：migrate[1] 把 v1 迁到 v2，migrate[2] 把 v2 迁到 v3。
- 首版 saveVersion 为 1，migrate 为空表。
- 迁移函数要能处理「这一版可能没有的字段」：旧档里缺字段时按默认值补，不要假设字段一定在。
- 内容线导出的 GameState 与存档描述（saveVersion、validate、migrate 表）由编排器注入给 createSaveStore。
- 领域层不 import standalone/save，只认 contract/persistence.ts 的 StatePersistence。

## 8. 给客户端线的须知

- 编排器在启动时 createSaveStore，然后 load：
  - ok 为 true 且 source 为 backup：提示玩家「存档已从备份恢复」；
  - ok 为 true 且带 migratedFrom：提示存档已升级；
  - reason 为 empty：开新档；
  - reason 为 unrecoverable：明确提示存档损坏并引导玩家，而不是静默开新档。
- 每次资源或进度结算后立即 save；切后台（wx.onHide）时再 save 一次。微信没有可靠的退出前回调。
- 清除微信缓存会丢本地存档，设置页必须提示。
- 存档失败（save 返回 false）要在日志里留原因，不要静默吞掉；玩家侧可以提示进度可能未保存。

## 9. 变更记录

| # | 日期 | 内容 |
|---|---|---|
| 1 | 2026-12-01 | sg1a-3 首版定稿。两个槽位、先备份再写主档的写入顺序、损坏回退、逐版本迁移、错误语义。 |
| 2 | 2026-12-01 | 集成评审修复：`save` 只在“当前主档本身可用”时才拿它覆盖备份槽。此前从备份恢复后的第一次保存会把坏主档原样写进备份槽，紧跟着主档写入失败时两槽全坏、存档彻底丢失。版本超前的主档同理不再覆盖备份。 |
| 3 | 2026-12-01 | `SaveSchema` 的定义移到 `contract/persistence.ts`（领域线只依赖 contract），`save/schema.ts` 原样转出。正式接线用领域线提供的 `createSgcitySaveSchema(config)`：把“引用了当前表里不存在的 id”也算作不合法，这样的主档会被判为不可用并自动回退备份。 |

## 10. 变更记录补（2026-12-03）

| # | 日期 | 内容 |
|---|---|---|
| 4 | 2026-12-03 | CA-02：saveVersion 4→5，`seal` 装备归入 `trinket`、旧战术补齐编队方案、导入存在校验和时必须验证且不匹配拒绝。逐版本迁移链保持完整，缺省行为不变。 |
