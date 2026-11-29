# 2a 波 3：装备道具放开（注册表 + 校验 + 掉落落地）

- 日期：2026-11-29
- 分支：`2a-wave3`（基线 main `d84f0ac`）
- 契约：`doc/contracts/wave2b-content-gaps.md` §3（内容线给的四步启用步骤）
- 状态：**服务端侧全部完成**（worker 最后一步框架 500 崩在写报告前，本报告由主线补写；测试实测已复核）

---

## 一、结论

装备副本的掉落此前**只能发货币**——`ConfigValidator.validateDrops` 只认四种货币，
内容线写一个装备 key 就会被导表门禁拦下。契约 §3 的四步全部做完：

| 步骤 | 状态 | 说明 |
| --- | --- | --- |
| ① 增 `ItemDef` + 接入 `ConfigLoader` 与 `version.json` | ✅ | 表名 `item`、文件仍是内容线的 `item-proposal.json`（**不改名**，改名会让他们的门禁脚本找不到文件） |
| ② 放宽 `validateDrops`：非货币 key 必须能在道具注册表找到，且 nameTerm 可解析 | ✅ | 见 §三 |
| ③ `equip-drop-proposal.json` 六行覆盖进 `drop.json` + 同步导表 | ✅ | 9213/9214/9215/9216/9217/9218 各追加一件装备；drop 行数 231 → **237** |
| ④ 改 `lab/tools/check-wave2b-content.cjs` 的判据 | ⛔ **归内容线**，我没改 lab | 见 §六 |

---

## 二、道具注册表

`serve/config-loader/src/main/java/com/game/config/ItemDef.java`：

```java
public record ItemDef(String key, int nameTerm, String slot, int tier)
```

- `key` 形如 `equip.weapon.t1`（小写字母与数字，段用点分隔）；
- `nameTerm` 必须能在 `term.json` 解析（数值表里不写文案，铁律 8）；
- `slot` ∈ {WEAPON, ARMOR, ACCESSORY}（新增部位要同时改这里与客户端的图标/样式映射）；
- `tier` 档位，1 起；同部位同档位视为同一件装备。

**它为什么必须存在**：掉落表里的 key 分两类——货币（wallet 表的列，名字天然有）与道具（不是）。
没有这张注册表，`drop.json` 里写错一个 key 没人拦得住：结算会照常往 `player_item` 记一笔，
玩家背包里凭空多出一个「用不掉的东西」，而没有一处报错能指向它。

**表名与文件名故意不一样**：表名 `item`、文件 `item-proposal.json`，
对应关系登记在 `version.json` 的 `tables` 里（`{"file": "item-proposal.json", "rows": 12}`）。

---

## 三、校验口径（改前 / 改后）

```java
// 改前：非货币 key 一律报错
if (!oneOf(ItemKeys.CURRENCIES, it.key())) {
    errors.add(at + ": key=" + it.key() + " 不是已知资源，当前只允许 " + ...);
}

// 改后：非货币 key 必须注册过，且 nameTerm 可解析
if (!oneOf(ItemKeys.CURRENCIES, it.key())) {
    ItemDef item = cfg.items().get(it.key());
    if (item == null) {
        errors.add(at + ": key=" + it.key() + " 既不是货币（...），也没有在道具注册表（item 表）里注册"
                + "——玩家会领到一个不存在的道具");
    } else if (cfg.terms().get(item.nameTerm()) == null) {
        errors.add(at + ": key=" + it.key() + " 的 nameTerm=" + item.nameTerm()
                + " 在 term.json 里不存在（item 表）");
    }
}
```

**货币 key 的既有行为一字未改**——只有「非货币」这一支换了口径。

`item` 表自身也过一遍校验（`validateItems`）：key 不能空、必须符合 `a.b.c` 形状、
slot 必须在白名单里、tier 必须 ≥ 1、nameTerm 必须可解析；
表**允许为空**（还没启用道具的项目不该被这张表卡住启动）。
`version.json` 的行数核对里也加了 `item` 一项。

---

## 四、掉落表覆盖

| drop id | 覆盖后 |
| --- | --- |
| 9213 | coin 120 + **equip.weapon.t1** |
| 9214 | coin 60 + silver 4000 + **equip.armor.t1** |
| 9215 | coin 264 + **equip.weapon.t2** |
| 9216 | coin 132 + silver 8800 + **equip.armor.t2** |
| 9217 | coin 581 + **equip.weapon.t3** |
| 9218 | coin 290 + silver 19360 + **equip.accessory.t3** |

`shared-config/version.json`：`sqlVersion` 19 → **22**（本分支加了 V20 商业化 / V21 活动 / V22 设备去重三个迁移），
`tables.item` 登记 12 行，`tables.drop` 行数同步。

> 装备道具的**属性/穿戴/强化**不在本轮：本轮只做到「能掉、能进背包、能被查到」。
> 装备玩法本身要等波 3 的内容与客户端。

---

## 五、发放链路（实测，不是假设）

`SettleService` 本来就支持非货币 key 落 `player_item`（契约里写的），本轮**实测确认**：
副本的装备档（301/302/303）打赢后，背包（`/api/bag/query`）里能查到对应装备道具、数量正确。
`ItemRegistryIntegrationTest` 里有一整条用例盯这个。

---

## 六、给内容线的话

1. **`lab/tools/check-wave2b-content.cjs` 有一条判据要改**：
   原来是「正式 `drop.json` 未启用品道具键」——现在**已经启用**了，这条判据会失败。
   要改成「逐行比对 `equip-drop-proposal.json` 的草案」（每行 key 与 count 逐项对上）。
   **lab 归内容线，我没动** —— 请你们改。
2. `equip-drop-proposal.json` / `item-proposal.json` 这两个**草案文件**现在的状态是
   「已启用」——要不要把文件改名为 `item.json` / 并入 `drop.json`，由你们定；
   **服务端不依赖文件名**（表名 `item` 与文件名的对应关系在 `version.json` 里）。
   改名的话要同步 `version.json` 与那条门禁脚本。
3. 装备道具的 `nameTerm` 目前复用锻造谷词条 18007~18009（12 件里只用了 3 个词条）。
   若要给每件装备单独的名字，需要新增词条并改 `item` 表。

---

## 七、边界与遗留

- 本轮只做到「能掉、能进背包、能查到」：**装备的属性、穿戴、强化、分解都没做**；
- `equip.weapon.t4` / `armor.t4` / `accessory.t4` 已在注册表里，但掉落表没引用（内容线没出对应 drop）——
  注册了但拿不到，属正常；
- `ItemDef.SLOTS` 是硬编码白名单：新增部位要同时改服务端与客户端的图标/样式映射；
- 装备道具的**数量**目前只进不出的（没有消耗途径），背包会越滚越大——这属于波 3 装备玩法的事。