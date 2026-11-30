#!/usr/bin/env node
/**
 * 波 5 社交内容门禁：const 7 键 / guideProposal 两行 / 词条 18945~18968 /
 * 敏感词 220 条（≥200）/ 词条引用台账。静态校验，不需要服务端。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { ROOT, saveReport } = require('./lib/runner-utils.cjs');

const cases = [];
const check = (name, ok, detail) => cases.push({ name, ok: !!ok, detail });
const read = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

const constRows = read('shared-config/const.json').rows;
const constOf = (key) => constRows.find((r) => r.key === key);
const terms = read('shared-config/term.json').rows;
const termById = new Map(terms.map((r) => [r.id, r]));
const proposal = read('shared-config/guide-proposal.json');
const refs = read('shared-config/wave5-term-refs.json').rows;
const version = read('shared-config/version.json');

const expectedConst = {
  'chat.max_length': [60, 'int'],
  'chat.cooldown_seconds': [3, 'int'],
  'chat.max_per_minute': [10, 'int'],
  'chat.history_limit': [50, 'int'],
  'chat.retention_days': [180, 'int'],
  'friend.max_count': [100, 'int'],
  'friend.max_request_per_hour': [20, 'int'],
};
for (const [key, [value, type]] of Object.entries(expectedConst)) {
  const row = constOf(key);
  check(`const ${key}`, Number(row?.value) === value && row?.type === type,
    `${row?.value}/${row?.type}`);
}

const guideRows = proposal.rows;
const chatGuide = guideRows.find((r) => r.feature === 'CHAT');
const friendGuide = guideRows.find((r) => r.feature === 'FRIEND');
check('guideProposal 含 CHAT/FRIEND 两行', guideRows.length === 2 && !!chatGuide && !!friendGuide,
  `${guideRows.length} 行`);
check('CHAT/FRIEND stageId=201', chatGuide?.stageId === 201 && friendGuide?.stageId === 201,
  `${chatGuide?.stageId}/${friendGuide?.stageId}`);
check('guide 名/描述词条引用', [18945, 18946, 18947, 18948].every((id) => termById.has(id)),
  '18945~18948');
check('guide 行 tab 分配正确', chatGuide?.tab === 'stage' && friendGuide?.tab === 'hero',
  `${chatGuide?.tab}/${friendGuide?.tab}`);
// 集成裁决（2026-11-30）：CHAT/FRIEND 已进权威表 guide.json（8 行）——内容线出了 guide-proposal 草案，
// 服务端（2a-wave5）为让 requireOpen 能起把它落进权威表并扩了 GuideDef 白名单；proposal 转为已消费。
check('guide 权威表 8 行（含 CHAT/FRIEND）', version.tables.guide.rows === 8,
  String(version.tables.guide.rows));

const expectedTerms = {
  18945: ['世界频道', 'FEATURE_NAME'],
  18946: [null, 'GUIDE_DESC'],
  18947: ['好友', 'FEATURE_NAME'],
  18948: [null, 'GUIDE_DESC'],
  18949: ['欢迎来到世界频道，请文明发言。', 'TASK_DESC'],
  18950: ['好友申请已发送。', 'TASK_DESC'],
  18951: ['已同意好友申请。', 'TASK_DESC'],
  18952: ['已拒绝好友申请。', 'TASK_DESC'],
  18953: ['你收到一条好友申请。', 'TASK_DESC'],
  18954: ['对方同意了你的好友申请。', 'TASK_DESC'],
  18955: ['对方拒绝了你的好友申请。', 'TASK_DESC'],
  18956: ['对方不是你的好友。', 'TASK_DESC'],
  18957: ['消息包含不合适的内容。', 'TASK_DESC'],
  18958: ['说得太快，请稍后再试。', 'TASK_DESC'],
  18959: ['发得太频繁，请稍后再试。', 'TASK_DESC'],
  18960: ['对方已经是你的好友。', 'TASK_DESC'],
  18961: ['对方拒绝接收你的好友申请。', 'TASK_DESC'],
  18962: ['没有这条好友申请。', 'TASK_DESC'],
  18963: ['好友数已达上限。', 'TASK_DESC'],
  18964: ['不能添加自己为好友。', 'TASK_DESC'],
  18965: ['玩家不存在。', 'TASK_DESC'],
  18966: ['好友关系已解除。', 'TASK_DESC'],
  18967: ['已拉黑该玩家。', 'TASK_DESC'],
  18968: ['已解除拉黑。', 'TASK_DESC'],
};
const missingTerms = Object.keys(expectedTerms).filter((id) => !termById.has(Number(id)));
check('词条 18945~18968 全部存在', missingTerms.length === 0, missingTerms.join(',') || '24 条');
const wrongTerms = Object.entries(expectedTerms)
  .filter(([id, [zh, type]]) => {
    const row = termById.get(Number(id));
    return !row || row.type !== type || (zh !== null && row.zh !== zh) || !String(row.zh || '').trim();
  })
  .map(([id]) => id);
check('词条文本与 type 正确', wrongTerms.length === 0, wrongTerms.join(',') || '全部正确');

const refIds = refs.map((r) => r.nameTerm);
check('词条引用台账覆盖 24 条', refIds.length === 24
  && Object.keys(expectedTerms).every((id) => refIds.includes(Number(id))),
  `${refIds.length} 行`);

const wordText = fs.readFileSync(path.join(ROOT, 'shared-config/dict/sensitive-words.txt'), 'utf8');
const words = wordText.split(/\r?\n/)
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith('#'));
check('敏感词 ≥200 条', words.length >= 200, `${words.length} 条`);
check('敏感词无重复', new Set(words).size === words.length,
  `${words.length - new Set(words).size} 条重复`);
check('敏感词无空白字符', words.every((w) => !/\s/.test(w)), '逐行检查');
const categories = ['# 政治风险占位', '# 色情低俗占位', '# 广告/诈骗/导流'];
const missingCategories = categories.filter((c) => !wordText.includes(c));
check('敏感词三类分段齐全', missingCategories.length === 0, missingCategories.join(',') || '政治/色情/广告');

// term 行数不写死：合并态 = 2c 社交词条 + 服务端引导词条 91001~91004；只断言与文件实际一致
const termActual = read('shared-config/term.json').rows.length;
check('version const/term 行数登记一致', version.tables.const.rows === 72
  && version.tables.term.rows === termActual,
  `${version.tables.const.rows}/${version.tables.term.rows} (term 实际 ${termActual})`);

const ok = cases.every((c) => c.ok);
saveReport('check-chat-content', {
  checkedAt: new Date().toISOString(), kind: 'wave5-chat-content', ok, cases,
  reproduce: 'node lab/runners/check-chat-content.cjs',
});
for (const c of cases) {
  console.log(`[chat] ${c.ok ? 'OK  ' : 'FAIL'} ${c.name}${c.detail ? ' — ' + c.detail : ''}`);
}
if (!ok) process.exit(1);
console.log(`[chat] 全部通过（${cases.length} 项）`);
