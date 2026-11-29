#!/usr/bin/env node
/**
 * 波 2 内容表校验：arena / mail / rank 三张表的字段、词条类型、drop 引用与口径。
 * schema 来源 doc/contracts/schema-wave2-content-review.md（评审 MiniMax 草稿后冻结）。
 *
 * 用法：node lab/runners/check-wave2-content.cjs
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const load = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'shared-config', f), 'utf8'));

const termById = new Map(load('term.json').rows.map((r) => [r.id, r]));
const drops = new Set(load('drop.json').rows.map((r) => r.id));
const errors = [];

const checkTerm = (id, type, where) => {
  const t = termById.get(id);
  if (!t) errors.push(`${where}: termId=${id} 不存在`);
  else if (t.type !== type) errors.push(`${where}: termId=${id} type=${t.type}，应为 ${type}`);
};
const checkDrop = (id, where) => {
  if (id !== 0 && !drops.has(id)) errors.push(`${where}: dropId=${id} 不存在`);
};

const arena = load('arena.json');
if (arena.rows.length !== 1) errors.push(`arena 行数 ${arena.rows.length} 应为 1`);
for (const r of arena.rows) {
  const w = `arena id=${r.id}`;
  checkTerm(r.nameTerm, 'FEATURE_NAME', w);
  checkTerm(r.descTerm, 'TASK_DESC', w);
  if (r.seasonDays !== 7) errors.push(`${w}: seasonDays=${r.seasonDays} 应为 7`);
  if (r.dailyCount !== 5) errors.push(`${w}: dailyCount=${r.dailyCount} 应为 5`);
  if (r.matchRangePct !== 30) errors.push(`${w}: matchRangePct=${r.matchRangePct} 应为 30`);
  if (!(r.winScore > 0) || !(r.loseScore <= 0)) errors.push(`${w}: 积分口径 win>0 / lose<=0 不成立`);
  checkDrop(r.winDropId, w);
  checkDrop(r.loseDropId, w);
  if (!Array.isArray(r.seasonRewardDropIds) || r.seasonRewardDropIds.length !== 3) {
    errors.push(`${w}: seasonRewardDropIds 必须有 3 档`);
  } else {
    r.seasonRewardDropIds.forEach((id) => checkDrop(id, w));
  }
  if (!(r.botPowerBase > 0 && r.botPowerStep > 0 && r.botCount > 0)) errors.push(`${w}: 机器人阶梯参数必须为正`);
  if (r.modeId !== 41) errors.push(`${w}: modeId=${r.modeId} 应为 41（ARENA，只追加不改）`);
}

const mail = load('mail.json');
const mailCodes = new Set();
if (mail.rows.length !== 3) errors.push(`mail 行数 ${mail.rows.length} 应为 3`);
for (const r of mail.rows) {
  const w = `mail id=${r.id}`;
  if (mailCodes.has(r.code)) errors.push(`${w}: code=${r.code} 重复`);
  mailCodes.add(r.code);
  checkTerm(r.titleTerm, 'FEATURE_NAME', w);
  checkTerm(r.bodyTerm, 'TASK_DESC', w);
  checkDrop(r.dropId, w);
}

const rank = load('rank.json');
if (rank.rows.length !== 4) errors.push(`rank 行数 ${rank.rows.length} 应为 4`);
const rankCodes = new Set(rank.rows.map((r) => r.code));
for (const want of ['POWER', 'LEVEL', 'TOWER', 'BOSS_DAMAGE']) {
  if (!rankCodes.has(want)) errors.push(`rank: 缺少榜单 ${want}`);
}
for (const r of rank.rows) {
  const w = `rank id=${r.id}`;
  checkTerm(r.nameTerm, 'FEATURE_NAME', w);
  if (r.seasonDays !== 7) errors.push(`${w}: seasonDays=${r.seasonDays} 应为 7`);
  if (!Array.isArray(r.rewardDropIds) || r.rewardDropIds.length < 1) {
    errors.push(`${w}: rewardDropIds 不能为空`);
  } else {
    r.rewardDropIds.forEach((id) => checkDrop(id, w));
  }
}

if (errors.length) {
  console.error('[波2内容][FAIL] ' + errors.length + ' 个问题：');
  errors.slice(0, 30).forEach((e) => console.error('  ' + e));
  process.exit(1);
}
console.log('[波2内容][OK] arena 1 / mail 3 / rank 4，term 类型、drop 引用、赛季与机器人参数全部通过');
