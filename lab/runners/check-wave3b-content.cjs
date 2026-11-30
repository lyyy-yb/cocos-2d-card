#!/usr/bin/env node
/**
 * 波 3b 30 卡 / 60 技能 / 视觉签名 / 商业化文案 / 活动参数门禁。
 *
 * 用法：node lab/runners/check-wave3b-content.cjs
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { ROOT, saveReport } = require('./lib/runner-utils.cjs');
const { ROLE_SIGNATURE, SKILL_SIGNATURE } = require('../../tools/asset-pipeline/art-signatures.cjs');

const load = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'shared-config', f), 'utf8'));
const loadAsset = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'doc/assets', f), 'utf8'));
const role = load('role.json');
const person = load('person.json');
const skill = load('skill.json');
const buff = load('buff.json');
const term = load('term.json');
const commercial = load('commercial.json');
const activity = load('activity-template.json');
const constRows = load('const.json').rows;
const contract = loadAsset('content-asset-contract.json');
const artPlan = loadAsset('art-prompts/art-plan.json');

const termById = new Map(term.rows.map((r) => [r.id, r]));
const roleById = new Map(role.rows.map((r) => [r.id, r]));
const personById = new Map(person.rows.map((r) => [r.id, r]));
const skillById = new Map(skill.rows.map((r) => [r.id, r]));
const buffById = new Map(buff.rows.map((r) => [r.id, r]));

const checks = [];
const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });
function resolveTerm(id, type, where) {
  const t = termById.get(id);
  check(`${where} termId=${id} 可解析`, !!t, t ? t.zh.slice(0, 20) : '不存在');
  if (t) check(`${where} termId=${id} 类型=${type}`, t.type === type, `实际 ${t.type}`);
}

// --- 30 卡 --------------------------------------------------------------
const newRoles = [];
for (let id = 10011; id <= 10040; id++) {
  const r = roleById.get(id);
  check(`role ${id} 存在`, !!r, id);
  if (!r) continue;
  newRoles.push(r);
  check(`role ${id} HERO/正史/BASE`, r.roleType === 'HERO' && r.historyTag === '正史' && r.version === 'BASE',
    `${r.roleType}/${r.historyTag}/${r.version}`);
  check(`role ${id} personId 511~540`, r.personId >= 511 && r.personId <= 540, `personId=${r.personId}`);
  const p = personById.get(r.personId);
  check(`role ${id} person 存在`, !!p, r.personId);
  if (p) {
    resolveTerm(p.nameTerm, 'NAME', `person ${p.id}`);
    resolveTerm(p.bioTerm, 'BIO', `person ${p.id} bio`);
  }
  check(`role ${id} 4 技能槽`, r.skills.length === 4, JSON.stringify(r.skills));
  const s3 = skillById.get(r.skills[2]);
  const s4 = skillById.get(r.skills[3]);
  check(`role ${id} 槽3/4 为被动`, s3 && s4 && s3.slotType === 'PASSIVE' && s4.slotType === 'PASSIVE',
    `${s3 && s3.slotType}/${s4 && s4.slotType}`);
  check(`role ${id} 视觉签名锁定`, !!ROLE_SIGNATURE[id], ROLE_SIGNATURE[id] ? 'ok' : 'missing');
  check(`role ${id} 正式契约已登记`, contract.roles.some((x) => x.roleId === id), id);
  check(`role ${id} 提示词批次已生成`, !!artPlan.roles[id], id);
}
check('新增 role 恰好 30 张', newRoles.length === 30, `count=${newRoles.length}`);

// --- 60 技能 / 30 buff --------------------------------------------------
const newSkills = [];
for (let id = 20301; id <= 20360; id++) {
  const s = skillById.get(id);
  check(`skill ${id} 存在`, !!s, id);
  if (!s) continue;
  newSkills.push(s);
  resolveTerm(s.nameTerm, 'SKILL_NAME', `skill ${id}`);
  resolveTerm(s.descTerm, 'SKILL_DESC', `skill ${id} desc`);
  check(`skill ${id} energyCost=0`, s.energyCost === 0, `energyCost=${s.energyCost}`);
  const name = termById.get(s.nameTerm);
  check(`skill ${id} 视觉签名锁定`, !!name && !!SKILL_SIGNATURE[name.zh], name ? name.zh : 'no name');
  check(`skill ${id} 正式契约已登记`, contract.skills.some((x) => x.skillId === id), id);
  check(`skill ${id} 提示词批次已生成`, !!artPlan.skills[id], id);
  for (const e of s.effects || []) {
    if (e.buffId > 0) check(`skill ${id} buffId=${e.buffId} 可解析`, !!buffById.get(e.buffId), e.buffId);
  }
}
check('新增 skill 恰好 60 个', newSkills.length === 60, `count=${newSkills.length}`);

for (let id = 538; id <= 567; id++) {
  const b = buffById.get(id);
  check(`buff ${id} 存在`, !!b, id);
  if (!b) continue;
  resolveTerm(b.nameTerm, 'BUFF_NAME', `buff ${id}`);
  resolveTerm(b.descTerm, 'BUFF_DESC', `buff ${id} desc`);
  const m = b.modifiers[0];
  check(`buff ${id} modifiers 与 attr/value 一致`,
    !!m && m.attr === b.attr && m.value === b.value, JSON.stringify(b.modifiers));
  check(`buff ${id} type 为 BUFF/DEBUFF`, ['BUFF','DEBUFF'].includes(b.type), b.type);
}

// --- 商业化文案 / 活动参数 ---------------------------------------------
const copyIds = [18801,18802,18803,18804,18805,18806,18807,18808,18809,18810];
for (const id of copyIds) resolveTerm(id, 'TASK_DESC', `商业化文案 ${id}`);
check('commercial 17 行均配 descTerm', commercial.rows.length === 17
  && commercial.rows.every((r) => r.descTerm > 0), commercial.rows.map((r) => r.descTerm).join(','));
check('commercial descTerm 全部落在本包文案号段',
  commercial.rows.every((r) => copyIds.includes(r.descTerm)),
  commercial.rows.map((r) => r.descTerm).join(','));
check('commercial 1/2/5/7 价格锚点未漂移',
  [1,2,5,7].every((id) => {
    const r = commercial.rows.find((x) => x.id === id);
    const want = {1:600,2:600,5:3000,7:9800};
    return r && r.price === want[id];
  }), '首充/6元/月卡/VIP1');
check('activity 3 模板 SIGNIN=1（波 6 合并落地）/ACCUMULATE=0/EXCHANGE=0',
  activity.rows.length === 3
    && activity.rows.every((r) => r.enabled === (r.type === 'SIGNIN' ? 1 : 0))
    && ['SIGNIN','ACCUMULATE','EXCHANGE'].every((t) => activity.rows.some((r) => r.type === t)),
  activity.rows.map((r) => `${r.type}:${r.enabled}`).join(','));

const kv = new Map(constRows.map((r) => [r.key, Number(r.value)]));
check('payment.enabled 默认关', kv.get('payment.enabled') === 0, kv.get('payment.enabled'));
check('minor.daily_recharge_limit 不写死', kv.get('minor.daily_recharge_limit') === 0,
  kv.get('minor.daily_recharge_limit'));

const ok = checks.every((c) => c.ok);
const result = {
  checkedAt: new Date().toISOString(),
  kind: 'wave3b-content',
  ok,
  roles: newRoles.length,
  skills: newSkills.length,
  buffs: 30,
  checks,
  reproduce: 'node lab/runners/check-wave3b-content.cjs',
};
const file = saveReport('check-wave3b-content', result);
for (const c of checks) console.log(`[波3b内容] ${c.ok ? 'OK  ' : 'FAIL'} ${c.name}`);
console.log(`[波3b内容] 报告 ${file}`);
if (!ok) process.exit(1);
