#!/usr/bin/env python
"""波 5 社交内容：写 Excel 源表（const / term / guide）+ 敏感词库 + version 登记。

shared-config/*.json 必须由 ExportMain 从 Excel 导回，脚本不直接改权威 JSON
（version.json 的登记字段除外，与波 4b 同口径）。
"""
import json
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[2]
XLSX = ROOT / 'config-excel'
CFG = ROOT / 'shared-config'

CONST_ROWS = [
    ('chat.max_length', 60, 'int', '单条聊天消息最大字数；服务端按此长度拒绝超长消息'),
    ('chat.cooldown_seconds', 3, 'int', '两次聊天发言最小间隔（秒）'),
    ('chat.max_per_minute', 10, 'int', '每名玩家每分钟聊天发言上限'),
    ('chat.history_limit', 50, 'int', 'Redis 缓存的每服每频道历史消息条数'),
    ('chat.retention_days', 180, 'int', '聊天消息落库保留天数，到期分批清理'),
    ('friend.max_count', 100, 'int', '好友数上限，按双向 ACCEPTED 关系计'),
    ('friend.max_request_per_hour', 20, 'int', '每名玩家每小时可发起的好友申请数上限'),
]

TERM_ROWS = [
    (18945, '世界频道', 'FEATURE_NAME'),
    (18946, '与世界上的主公交流，发言需遵守礼仪与内容规范。', 'GUIDE_DESC'),
    (18947, '好友', 'FEATURE_NAME'),
    (18948, '结交好友后可私聊，好友关系需双方同意。', 'GUIDE_DESC'),
    (18949, '欢迎来到世界频道，请文明发言。', 'TASK_DESC'),
    (18950, '好友申请已发送。', 'TASK_DESC'),
    (18951, '已同意好友申请。', 'TASK_DESC'),
    (18952, '已拒绝好友申请。', 'TASK_DESC'),
    (18953, '你收到一条好友申请。', 'TASK_DESC'),
    (18954, '对方同意了你的好友申请。', 'TASK_DESC'),
    (18955, '对方拒绝了你的好友申请。', 'TASK_DESC'),
    (18956, '对方不是你的好友。', 'TASK_DESC'),
    (18957, '消息包含不合适的内容。', 'TASK_DESC'),
    (18958, '说得太快，请稍后再试。', 'TASK_DESC'),
    (18959, '发得太频繁，请稍后再试。', 'TASK_DESC'),
    (18960, '对方已经是你的好友。', 'TASK_DESC'),
    (18961, '对方拒绝接收你的好友申请。', 'TASK_DESC'),
    (18962, '没有这条好友申请。', 'TASK_DESC'),
    (18963, '好友数已达上限。', 'TASK_DESC'),
    (18964, '不能添加自己为好友。', 'TASK_DESC'),
    (18965, '玩家不存在。', 'TASK_DESC'),
    (18966, '好友关系已解除。', 'TASK_DESC'),
    (18967, '已拉黑该玩家。', 'TASK_DESC'),
    (18968, '已解除拉黑。', 'TASK_DESC'),
]

GUIDE_ROWS = [
    (7, 7, 'CHAT', 201, 18945, 18946, 'stage'),
    (8, 8, 'FRIEND', 201, 18947, 18948, 'hero'),
]

AD_WORDS = [
    '加微信', '微信私聊', '加QQ', 'QQ私聊', '私聊交易', '线下交易', '低价代充', '折扣代充',
    '代充返利', '代练上分', '代打排位', '低价元宝', '低价金币', '低价道具', '免费领元宝',
    '免费领金币', '免费领礼包', '礼包码私聊', '礼包码交易', '激活码交易', '首充返利私聊',
    '内部折扣', '内部渠道', '内部礼包', '官方内部', '客服私聊', '客服代充', '客服返利',
    '淘宝代充', '拼多多代充', '闲鱼代充', '第三方充值', '第三方平台', '低价充值', '充值返利',
    '刷元宝', '刷金币', '刷道具', '刷装备', '刷战力', '外挂脚本', '辅助脚本', '自动脚本',
    '免费外挂', '破解版', '公益服', '私服广告', '变态服', '一刀999', '满级账号', '成品账号',
    '账号交易', '账号买卖', '租号平台', '共享账号', '代刷信誉', '代刷好评', '兼职刷单',
    '刷单返现', '日结兼职', '高薪兼职', '在家兼职', '轻松赚钱', '稳赚不赔', '投资导师',
    '带单老师', '内幕消息', '稳赚项目', '返利平台', '拉群返利', '扫码领奖', '扫码福利',
    '诱导下载', '陌生链接领奖', '点击链接领福利', '群发广告', '红包返利群', '低价会员',
    '代付返现', '私聊报价',
]
POLITICAL_PLACEHOLDERS = [f'POLITICAL_RISK_{i:03d}' for i in range(1, 71)]
ADULT_PLACEHOLDERS = [f'ADULT_RISK_{i:03d}' for i in range(1, 71)]


def header_map(ws):
    return {cell.value: cell.column for cell in ws[1] if cell.value}


def update_const():
    path = XLSX / 'const.xlsx'
    wb = load_workbook(path)
    ws = wb.active
    cols = header_map(ws)
    existing = {}
    for row in range(2, ws.max_row + 1):
        key = ws.cell(row, cols['key']).value
        if key:
            existing[key] = row
    for key, value, typ, desc in CONST_ROWS:
        row = existing.get(key, ws.max_row + 1)
        ws.cell(row, cols['key']).value = key
        ws.cell(row, cols['value']).value = value
        ws.cell(row, cols['type']).value = typ
        ws.cell(row, cols['desc']).value = desc
    wb.save(path)
    print('[wave5] const.xlsx 更新 7 键')


def update_term():
    path = XLSX / 'term.xlsx'
    wb = load_workbook(path)
    ws = wb.active
    cols = header_map(ws)
    existing = set()
    for row in range(2, ws.max_row + 1):
        v = ws.cell(row, cols['id']).value
        if v is not None:
            existing.add(int(v))
    added = 0
    for term_id, zh, typ in TERM_ROWS:
        if term_id in existing:
            continue
        row = ws.max_row + 1
        ws.cell(row, cols['id']).value = term_id
        ws.cell(row, cols['zh']).value = zh
        ws.cell(row, cols['exZh']).value = ''
        ws.cell(row, cols['type']).value = typ
        added += 1
    wb.save(path)
    print(f'[wave5] term.xlsx 追加 {added} 条（18945~18968）')


def update_guide():
    """guide 权威表暂不写 CHAT/FRIEND：config-loader 白名单由服务端线改，边界内不动 serve/**。"""
    path = XLSX / 'guide.xlsx'
    wb = load_workbook(path)
    ws = wb.active
    cols = header_map(ws)
    remove_rows = []
    for row in range(2, ws.max_row + 1):
        if ws.cell(row, cols['feature']).value in ('CHAT', 'FRIEND'):
            remove_rows.append(row)
    for row in reversed(remove_rows):
        ws.delete_rows(row, 1)
    wb.save(path)

    proposal = {
        'table': 'guideProposal',
        'note': '波 5 待落地 guide 行：需服务端先把 CHAT/FRIEND 加入 GuideDef.FEATURES 与 config-loader 白名单，再由内容线正式导出 guide.json；服务端不加载本表。',
        'rows': [
            dict(zip(['id', 'order', 'feature', 'stageId', 'nameTerm', 'descTerm', 'tab'], values))
            for values in GUIDE_ROWS
        ],
    }
    (CFG / 'guide-proposal.json').write_text(
        json.dumps(proposal, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print('[wave5] guide.xlsx 保持 6 行；guide-proposal.json 登记 CHAT/FRIEND 两行')


def update_term_refs():
    sources = {
        18945: 'guideProposal.CHAT.nameTerm', 18946: 'guideProposal.CHAT.descTerm',
        18947: 'guideProposal.FRIEND.nameTerm', 18948: 'guideProposal.FRIEND.descTerm',
        18949: 'chat.worldWelcome', 18950: 'friend.request.sent',
        18951: 'friend.agree.ok', 18952: 'friend.reject.ok',
        18953: 'friend.request.incoming', 18954: 'friend.result.agreed',
        18955: 'friend.result.rejected', 18956: 'chat.private.notFriend',
        18957: 'chat.sensitiveBlocked', 18958: 'chat.cooldown',
        18959: 'chat.rateLimit', 18960: 'friend.already',
        18961: 'friend.blockedNoExplain', 18962: 'friend.request.missing',
        18963: 'friend.maxCount', 18964: 'friend.self',
        18965: 'player.notFound', 18966: 'friend.removed',
        18967: 'friend.blocked', 18968: 'friend.unblocked',
    }
    rows = [{'nameTerm': term_id, 'source': source} for term_id, source in sources.items()]
    payload = {
        'table': 'wave5-term-refs',
        'note': '波 5 聊天/好友词条引用台账；guideProposal 与聊天提示文案暂不在权威表引用链中，服务端不加载本表。',
        'rows': rows,
    }
    (CFG / 'wave5-term-refs.json').write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'[wave5] wave5-term-refs.json 登记 {len(rows)} 条引用')


def update_sensitive_words():
    sections = [
        ('# 政治风险占位（正式词库由合规团队提供后替换）', POLITICAL_PLACEHOLDERS),
        ('# 色情低俗占位（正式词库由合规团队提供后替换）', ADULT_PLACEHOLDERS),
        ('# 广告/诈骗/导流', AD_WORDS),
    ]
    lines = [
        '# 敏感词库：一行一个词，# 开头为注释，空行忽略。',
        '# 波 5 复核版：220 条，分政治/色情/广告三类。',
        '# 政治与色情段使用占位 token，避免把真实敏感内容写进版本库；上线前由合规团队替换。',
        '# 广告段可直接用于世界频道与好友私聊拦截。更新后需重启服务。',
        '',
    ]
    for title, group in sections:
        lines.append(title)
        lines.extend(group)
        lines.append('')
    words = [word for _, group in sections for word in group]
    duplicates = {w for w in words if words.count(w) > 1}
    if duplicates:
        raise SystemExit('敏感词重复：' + ','.join(sorted(duplicates)))
    path = CFG / 'dict' / 'sensitive-words.txt'
    path.write_text('\n'.join(lines).rstrip() + '\n', encoding='utf-8')
    total = sum(len(g) for _, g in sections)
    print(f'[wave5] sensitive-words.txt 写入 {total} 条')


def update_version():
    path = CFG / 'version.json'
    version = json.loads(path.read_text(encoding='utf-8'))
    version['version'] = 22
    version['configVersion'] = '0.21.0'
    version['tables']['const']['rows'] = 65 + len(CONST_ROWS)
    version['tables']['term']['rows'] = 792 + len(TERM_ROWS)
    version['tables']['guide']['rows'] = 6
    marker = ' 波 5（内容线 2c-wave5）：'
    version['note'] = version['note'].split(marker)[0] + marker + (
        '聊天/好友 7 个 const 键、词条 792→816；CHAT/FRIEND guide 行暂放 guide-proposal（待服务端白名单）；'
        '敏感词库 10→220（政治/色情占位 + 广告实词）；签到口径只出合并方案不动表。'
    )
    path.write_text(json.dumps(version, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print('[wave5] version.json 登记 v22 / 0.21.0')


if __name__ == '__main__':
    update_const()
    update_term()
    update_guide()
    update_term_refs()
    update_sensitive_words()
    update_version()
