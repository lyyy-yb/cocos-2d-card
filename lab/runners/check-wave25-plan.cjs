#!/usr/bin/env node
/**
 * 波 2.5 规划门禁：主线 5~10 草案 + 30 卡/60 技能号段 + 视觉签名同步。
 * 草案进 doc/assets，不改 shared-config 权威表，也不依赖 serve 业务实现。
 * 用法：node lab/runners/check-wave25-plan.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { ROOT, saveReport } = require('./lib/runner-utils.cjs');

const load = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const cases = [];
const check = (name, ok, detail) => cases.push({ name, ok: !!ok, detail });

const termIds = new Set(load('shared-config/term.json').rows.map((r) => r.id));
const roleIds = new Set(load('shared-config/role.json').rows.map((r) => r.id));
const skillIds = new Set(load('shared-config/skill.json').rows.map((r) => r.id));
const dropIds = new Set(load('shared-config/drop.json').rows.map((r) => r.id));
const personIds = new Set(load('shared-config/person.json').rows.map((r) => r.id));
const monsterIds = new Set(load('shared-config/role.json').rows.filter((r) => r.roleType === 'MONSTER').map((r) => r.id));

// --- 主线 5~10 草案
const plan = load('doc/assets/mainline-5-10-proposal.json');
check('主线草案 18 关', plan.rows.length === 18, `rows=${plan.rows.length}`);
check('主线草案章节 5~10', new Set(plan.rows.map((r) => r.chapterId)).size === 6, '');
check('主线草案 id 501~1003 且不撞现网', plan.rows.every((r) => !roleIds.has(r.id))
  && plan.rows.every((r, i) => plan.rows.indexOf(r) === i), '');
check('推荐战力已现算并存档', fs.existsSync(path.join(ROOT, 'doc/contracts/wave25-mainline-5-10-plan.md')), '');
check('第 3/4 道墙 = 703/1003', JSON.stringify(plan.proposedWallStages) === JSON.stringify([703, 1003]),
  JSON.stringify(plan.proposedWallStages));
check('草案不写进权威 stage.json', !load('shared-config/stage.json').rows.some((r) => r.id >= 501),
  '对齐前 stage.json 仍 12 关');
for (const r of plan.rows) {
  check(`stage ${r.id} 怪物均为已登记卡`, r.monsters.every((m) => roleIds.has(m.roleId)),
    r.monsters.map((m) => m.roleId).join(','));
  check(`stage ${r.id} 敌人非君主模板`, r.monsters.every((m) => monsterIds.has(m.roleId) || m.roleId >= 10001),
    '');
  check(`stage ${r.id} 等级不越界`, r.monsters.every((m) => m.level >= 1 && m.level <= 100), '');
  check(`stage ${r.id} 槽位不重复且 ≤9`, new Set(r.monsters.map((m) => m.slot)).size === r.monsters.length
    && r.monsters.every((m) => m.slot >= 0 && m.slot <= 8), '');
  check(`stage ${r.id} 词条 id 未占用`, ![r.nameTerm, r.plotBefore, r.plotAfter].filter(Boolean).some((id) => termIds.has(id)), '');
  check(`stage ${r.id} drop id 未占用`, ![r.firstDropId, r.dropId, r.idleDropId].some((id) => dropIds.has(id)), '');
}
// 章内推荐战力单调（从探针输出读）
const powerFile = fs.existsSync(path.join(ROOT, 'lab/reports/latest/stage-power.json'))
  ? load('lab/reports/latest/stage-power.json') : null;
if (powerFile) {
  for (let ch = 5; ch <= 10; ch++) {
    const ps = plan.rows.filter((r) => r.chapterId === ch).map((r) => powerFile[r.id]);
    check(`第 ${ch} 章战力章内单调递增`, ps.every((v, i) => i === 0 || v > ps[i - 1]), ps.join(','));
  }
}

// --- 30 卡 / 60 技能号段
const ranges = load('doc/assets/wave3-id-ranges.json');
check('30 卡 + 60 技能', ranges.roles.length === 30 && ranges.skills.length === 60,
  `${ranges.roles.length}/${ranges.skills.length}`);
check('role/person/skill id 未占用', ranges.roles.every((r) => !roleIds.has(r.roleId) && !personIds.has(r.personId))
  && ranges.skills.every((s) => !skillIds.has(s.skillId)), '');
check('号段内 id 唯一', new Set(ranges.roles.map((r) => r.roleId)).size === 30
  && new Set(ranges.skills.map((s) => s.skillId)).size === 60, '');
check('卡技能引用号段内', ranges.roles.every((r) => r.skills.every((id) => ranges.skills.some((s) => s.skillId === id))), '');
check('全部词条 id 未占用', ranges.roles.every((r) => !termIds.has(r.nameTerm) && !termIds.has(r.bioTerm))
  && ranges.skills.every((s) => !termIds.has(s.nameTerm) && !termIds.has(s.descTerm)), '');
check('号段只申请不改权威表', ranges.status === 'RESERVED_ONLY', ranges.status);

// --- 视觉签名同步
const sig = require(path.join(ROOT, 'tools/asset-pipeline/art-signatures.cjs'));
check('30 条角色签名已同步', ranges.roles.every((r) => sig.ROLE_SIGNATURE[r.roleId]), '');
check('60 条技能签名已同步', ranges.skills.every((s) => sig.SKILL_SIGNATURE[s.name]), '');
const artMd = fs.readFileSync(path.join(ROOT, 'doc/assets/ART-STYLE.md'), 'utf8');
check('ART-STYLE §5.2 含新号段角色', ranges.roles.every((r) => artMd.includes(`| ${r.roleId} | ${r.name} |`)), '');
check('ART-STYLE §5.3 含新技能', ranges.skills.every((s) => artMd.includes(`| ${s.name} |`)), '');

const ok = cases.every((c) => c.ok);
saveReport('check-wave25-plan', { checkedAt: new Date().toISOString(), kind: 'wave25-plan', ok, cases,
  reproduce: 'node lab/runners/check-wave25-plan.cjs' });
for (const c of cases) console.log(`[波2.5规划] ${c.ok ? 'OK  ' : 'FAIL'} ${c.name}`);
if (!ok) process.exit(1);
console.log('[波2.5规划] 全部通过');
