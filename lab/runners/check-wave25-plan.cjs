#!/usr/bin/env node
/**
 * 波 2.5 规划落地核验（草案 → 波 3b 权威表）。
 *
 * 原门禁检查「草案未进表 / 号段未占用」；2c-wave3b 已把 18 关与 30 卡 60 技能落表，
 * 因此本门禁改为检查「草案已落地且墙口径已按 MiniMax 偶数章末关更新」。
 *
 * 用法：node lab/runners/check-wave25-plan.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { ROOT, saveReport } = require('./lib/runner-utils.cjs');

const load = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const cases = [];
const check = (name, ok, detail) => cases.push({ name, ok: !!ok, detail });

const term = load('shared-config/term.json');
const stage = load('shared-config/stage.json');
const role = load('shared-config/role.json');
const person = load('shared-config/person.json');
const skill = load('shared-config/skill.json');
const drop = load('shared-config/drop.json');
const termIds = new Set(term.rows.map((r) => r.id));
const roleIds = new Set(role.rows.map((r) => r.id));
const personIds = new Set(person.rows.map((r) => r.id));
const skillIds = new Set(skill.rows.map((r) => r.id));
const dropIds = new Set(drop.rows.map((r) => r.id));
const stageById = new Map(stage.rows.map((r) => [r.id, r]));

// --- 主线草案已落地
const plan = load('doc/assets/mainline-5-10-proposal.json');
check('主线草案仍为 18 关 / 6 章', plan.rows.length === 18
  && new Set(plan.rows.map((r) => r.chapterId)).size === 6, `${plan.rows.length} 关`);
check('草案状态为 LANDED_IN_WAVE3B', plan.status === 'LANDED_IN_WAVE3B', plan.status);
check('墙口径已按用户拍板回正为 703/1003（第 3/4 道）',
  JSON.stringify(plan.proposedWallStages) === JSON.stringify([703,1003]),
  JSON.stringify(plan.proposedWallStages));
check('stage.json 已含全部 18 关', plan.rows.every((r) => stageById.has(r.id)),
  plan.rows.filter((r) => !stageById.has(r.id)).map((r) => r.id).join(','));
for (const r of plan.rows) {
  const s = stageById.get(r.id);
  if (!s) continue;
  check(`stage ${r.id} 词条已落地`, [s.nameTerm, s.plotBefore, s.plotAfter]
    .filter(Boolean).every((id) => termIds.has(id)), '');
  check(`stage ${r.id} 掉落已落地`, [s.firstDropId, s.dropId, s.idleDropId]
    .every((id) => dropIds.has(id)), '');
  check(`stage ${r.id} 无 modeId`, !Object.prototype.hasOwnProperty.call(s, 'modeId'), '');
}

// --- 30 卡 / 60 技能已落地
const ranges = load('doc/assets/wave3-id-ranges.json');
check('30 卡 + 60 技能规划完整', ranges.roles.length === 30 && ranges.skills.length === 60,
  `${ranges.roles.length}/${ranges.skills.length}`);
check('号段状态为 LANDED_IN_WAVE3B', ranges.status === 'LANDED_IN_WAVE3B', ranges.status);
check('roleId/personId 已落地', ranges.roles.every((r) => roleIds.has(r.roleId) && personIds.has(r.personId)),
  ranges.roles.filter((r) => !roleIds.has(r.roleId) || !personIds.has(r.personId)).map((r) => r.roleId).join(','));
check('skillId 已落地', ranges.skills.every((s) => skillIds.has(s.skillId)),
  ranges.skills.filter((s) => !skillIds.has(s.skillId)).map((s) => s.skillId).join(','));
check('全部新词条已落地', ranges.roles.every((r) => termIds.has(r.nameTerm) && termIds.has(r.bioTerm))
  && ranges.skills.every((s) => termIds.has(s.nameTerm) && termIds.has(s.descTerm)), '');

// --- 视觉签名同步
const sig = require(path.join(ROOT, 'tools/asset-pipeline/art-signatures.cjs'));
check('30 条角色签名已同步', ranges.roles.every((r) => sig.ROLE_SIGNATURE[r.roleId]), '');
check('60 条技能签名已同步', ranges.skills.every((s) => sig.SKILL_SIGNATURE[s.name]), '');
const artMd = fs.readFileSync(path.join(ROOT, 'doc/assets/ART-STYLE.md'), 'utf8');
check('ART-STYLE §5.2 含新号段角色', ranges.roles.every((r) => artMd.includes(`| ${r.roleId} | ${r.name} |`)), '');
check('ART-STYLE §5.3 含新技能', ranges.skills.every((s) => artMd.includes(`| ${s.name} |`)), '');

const ok = cases.every((c) => c.ok);
saveReport('check-wave25-plan', { checkedAt: new Date().toISOString(), kind: 'wave25-plan-landed', ok, cases,
  reproduce: 'node lab/runners/check-wave25-plan.cjs' });
for (const c of cases) console.log(`[波2.5落地] ${c.ok ? 'OK  ' : 'FAIL'} ${c.name}`);
if (!ok) process.exit(1);
console.log('[波2.5落地] 全部通过');
