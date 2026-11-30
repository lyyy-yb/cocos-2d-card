#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""波 5b：签到合并配套词条（18970~18974）写入 term.xlsx。

词条口径按 doc/contracts/wave5-signin-merge-plan.md §5：
活动页 SIGNIN 走 SigninService 适配后，活动页需要的补签/状态文案。
正式落表统一走 ExportMain，本脚本只写 Excel 源表。
"""
from openpyxl import load_workbook
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
XLSX = ROOT / 'config-excel' / 'term.xlsx'

ROWS = [
    (18970, '补签可领昨日奖励', 'TASK_DESC'),
    (18971, '今日已签到', 'TASK_DESC'),
    (18972, '补签成功', 'TASK_DESC'),
    (18973, '签到7天一轮循环', 'TASK_DESC'),
    (18974, '奖励与签到面板同步', 'TASK_DESC'),
]


def main():
    wb = load_workbook(XLSX)
    ws = wb.active
    header = {c.value: c.column for c in ws[1]}
    assert header['id'] and header['zh'] and header['type'], 'term.xlsx 表头不符'
    existing = {ws.cell(r, header['id']).value for r in range(2, ws.max_row + 1)}
    row = ws.max_row + 1
    added = []
    for tid, zh, typ in ROWS:
        if int(tid) in existing:
            print('[wave5b] 词条已存在，跳过', tid)
            continue
        ws.cell(row, header['id']).value = tid
        ws.cell(row, header['zh']).value = zh
        ws.cell(row, header['exZh']).value = ''
        ws.cell(row, header['type']).value = typ
        row += 1
        added.append(tid)
    wb.save(XLSX)
    print('[wave5b] term.xlsx 新增词条', added, '总行', ws.max_row - 1)


if __name__ == '__main__':
    main()
