#!/usr/bin/env python
"""波 4b Excel 源表更新：const / term / drop。

只写 config-excel/*.xlsx，shared-config/*.json 必须由 ExportMain 导回。
"""
import json
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[2]
CFG = ROOT / "shared-config"
XLSX = ROOT / "config-excel"


def read_json(rel):
    return json.loads((CFG / rel).read_text(encoding="utf-8"))


def header_map(ws):
    return {cell.value: cell.column for cell in ws[1] if cell.value}


def update_const():
    path = XLSX / "const.xlsx"
    wb = load_workbook(path)
    ws = wb.active
    cols = header_map(ws)
    key_col, val_col, desc_col = cols["key"], cols["value"], cols["desc"]
    updates = {
        "card.max_star": (
            6,
            "武将卡星级上限，6 与 role.rarity 上限一致；role.rarity 决定初始星级，升星最多到该上限",
        ),
        "card.max_breakthrough": (
            5,
            "武将卡突破上限；每次突破只提供属性加成，不提高等级上限；等级上限由 card.max_level 决定",
        ),
    }
    seen = set()
    for row in range(2, ws.max_row + 1):
        key = ws.cell(row, key_col).value
        if key not in updates:
            continue
        value, desc = updates[key]
        ws.cell(row, val_col).value = value
        ws.cell(row, desc_col).value = desc
        seen.add(key)
    missing = set(updates) - seen
    if missing:
        raise SystemExit("const.xlsx 缺 key：" + ",".join(sorted(missing)))
    wb.save(path)
    print("[wave4b] const.xlsx 已更新：", ",".join(sorted(updates)))


def update_term():
    term = read_json("term.json")
    role = read_json("role.json")
    person = read_json("person.json")
    growth = read_json("card-growth.json")
    term_by_id = {r["id"]: r["zh"] for r in term["rows"]}
    person_by_id = {r["id"]: r for r in person["rows"]}
    role_by_id = {r["id"]: r for r in role["rows"]}

    new_rows = []
    for g in growth["rows"]:
        r = role_by_id[g["roleId"]]
        p = person_by_id[r["personId"]]
        new_rows.append((g["shardNameTerm"], term_by_id[p["nameTerm"]] + "碎片"))
    new_rows.extend(
        [
            (18941, "突破石"),
            (18942, "强化石"),
            (18943, "头盔"),
            (18944, "玄铁套装"),
        ]
    )
    ids = [r[0] for r in new_rows]
    if len(set(ids)) != len(ids):
        raise SystemExit("新增词条 id 重复")
    existing = set(term_by_id)
    if existing.intersection(ids):
        raise SystemExit("新增词条 id 与现有表冲突：" + ",".join(map(str, sorted(existing.intersection(ids)))))

    path = XLSX / "term.xlsx"
    wb = load_workbook(path)
    ws = wb.active
    cols = header_map(ws)
    for i, (term_id, zh) in enumerate(new_rows, start=ws.max_row + 1):
        ws.cell(i, cols["id"]).value = term_id
        ws.cell(i, cols["zh"]).value = zh
        ws.cell(i, cols["exZh"]).value = ""
        ws.cell(i, cols["type"]).value = "NAME"
    wb.save(path)
    print("[wave4b] term.xlsx 追加", len(new_rows), "条，id 18901~18944")


def update_drop():
    path = XLSX / "drop.xlsx"
    wb = load_workbook(path)
    ws = wb.active
    cols = header_map(ws)
    id_col, items_col = cols["id"], cols["items"]
    wanted = {9214: "equip.helmet.t1", 9216: "equip.helmet.t2", 9218: "equip.helmet.t3"}
    seen = set()
    for row in range(2, ws.max_row + 1):
        drop_id = ws.cell(row, id_col).value
        if drop_id not in wanted:
            continue
        items = json.loads(ws.cell(row, items_col).value)
        key = wanted[drop_id]
        if not any(it.get("key") == key for it in items):
            items.append({"key": key, "count": 1})
        ws.cell(row, items_col).value = json.dumps(items, ensure_ascii=False, separators=(",", ":"))
        seen.add(drop_id)
    if seen != set(wanted):
        raise SystemExit("drop.xlsx 缺 id：" + ",".join(map(str, sorted(set(wanted) - seen))))
    wb.save(path)
    print("[wave4b] drop.xlsx 更新 9214/9216/9218 头盔掉落")


if __name__ == "__main__":
    update_const()
    update_term()
    update_drop()
