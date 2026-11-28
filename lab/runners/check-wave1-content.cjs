#!/usr/bin/env node
/**
 * 波 1 内容表校验（lab 侧，不依赖 serve 新表加载）。
 * 校验 dungeon/tower/worldBoss 三张新表的 termId / dropId / modeId 引用与数值单调性。
 *
 * 用法：node lab/runners/check-wave1-content.cjs
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const load = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'shared-config', f), 'utf8'));

const terms = new Set([...load('term.json').rows, ...load('term-wave1.json').rows].map((r) => r.id));
const drops = new Set(load('drop.json').rows.map((r) => r.id));
const buffs = new Set(load('buff.json').rows.map((r) => r.id));
const dungeon = load('dungeon.json');
const tower = load('tower.json');
const boss = load('world-boss.json');

const errors = [];
const checkTerm = (id, where) => { if (!terms.has(id)) errors.push(`${where}: termId=${id} 不存在`); };
const checkDrop = (id, where) => { if (!drops.has(id)) errors.push(`${where}: dropId=${id} 不存在`); };

// 副本
if (dungeon.rows.length !== 9) errors.push(`dungeon 行数 ${dungeon.rows.length} 应为 9`);
for (const r of dungeon.rows) {
  const where = `dungeon id=${r.id}`;
  if (!['EXP', 'COIN', 'EQUIP'].includes(r.type)) errors.push(`${where}: type=${r.type} 越界`);
  checkTerm(r.nameTerm, where);
  checkTerm(r.descTerm, where);
  checkDrop(r.dropId, where);
  checkDrop(r.firstDropId, where);
  if (r.modeId !== { EXP: 11, COIN: 12, EQUIP: 13 }[r.type]) errors.push(`${where}: modeId 与 type 不匹配`);
}

// 塔
if (tower.rows.length !== 100) errors.push(`tower 行数 ${tower.rows.length} 应为 100`);
tower.rows.forEach((r, i) => {
  const where = `tower id=${r.id}`;
  if (r.id !== i + 1) errors.push(`${where}: 层号不连续`);
  checkTerm(r.nameTerm, where);
  checkDrop(r.dropId, where);
  if (r.modeId !== 21) errors.push(`${where}: modeId 应为 21`);
  if (i > 0) {
    const prev = tower.rows[i - 1].enemyPower;
    // 每 10 层关底上浮，下一层允许回落，但必须高于关底前一层
    const isAfterBoss = i % 10 === 0;
    if (isAfterBoss) {
      const beforeBoss = tower.rows[i - 2].enemyPower;
      if (r.enemyPower <= beforeBoss) errors.push(`${where}: 关底回落后战力未超过前一层`);
    } else if (r.enemyPower <= prev) {
      errors.push(`${where}: enemyPower 未递增`);
    }
  }
});

// Boss
if (boss.rows.length !== 3) errors.push(`worldBoss 行数 ${boss.rows.length} 应为 3`);
for (const r of boss.rows) {
  const where = `worldBoss id=${r.id}`;
  checkTerm(r.nameTerm, where);
  checkTerm(r.descTerm, where);
  r.rankDropIds.forEach((id) => checkDrop(id, where));
  checkDrop(r.participateDropId, where);
  if (r.modeId !== 31) errors.push(`${where}: modeId 应为 31`);
  if (r.weeklyAttempts !== 3) errors.push(`${where}: weeklyAttempts 应为 3`);
  for (const p of r.bossPhases) {
    if (!buffs.has(p.buffId)) errors.push(`${where}: bossPhase buffId=${p.buffId} 在 buff.json 不存在`);
  }
}

// 波 1-2：日常 / 活跃度 / 成就 / 签到 / 七日
const daily = load('daily-task.json');
const box = load('activity-box.json');
const ach = load('achievement.json');
const sign = load('signin.json');
const seven = load('seven-day.json');

const CONDS = new Set(['CLEAR_STAGE', 'LORD_LEVEL', 'POWER', 'GACHA_DRAWS',
  'LINEUP_SIZE', 'IDLE_CLAIM', 'SWEEP']);
if (daily.rows.length !== 10) errors.push(`dailyTask 行数 ${daily.rows.length} 应为 10`);
for (const r of daily.rows) {
  const where = `dailyTask id=${r.id}`;
  checkTerm(r.descTerm, where);
  checkDrop(r.dropId, where);
  if (!CONDS.has(r.cond)) errors.push(`${where}: cond=${r.cond} 越界`);
  if (!(r.activity > 0)) errors.push(`${where}: activity 必须为正`);
}
if (box.rows.length !== 5) errors.push(`activityBox 行数 ${box.rows.length} 应为 5`);
for (const r of box.rows) {
  const where = `activityBox id=${r.id}`;
  checkTerm(r.nameTerm, where);
  checkDrop(r.dropId, where);
}
if (ach.rows.length !== 20) errors.push(`achievement 行数 ${ach.rows.length} 应为 20`);
for (const r of ach.rows) {
  const where = `achievement id=${r.id}`;
  checkTerm(r.nameTerm, where);
  checkTerm(r.descTerm, where);
  checkDrop(r.dropId, where);
  if (!CONDS.has(r.cond)) errors.push(`${where}: cond=${r.cond} 越界`);
}
if (sign.rows.length !== 7) errors.push(`signin 行数 ${sign.rows.length} 应为 7`);
sign.rows.forEach((r, i) => {
  const where = `signin day=${r.day}`;
  if (r.day !== i + 1) errors.push(`${where}: 天数不连续`);
  checkTerm(r.nameTerm, where);
  checkDrop(r.dropId, where);
});
if (seven.rows.length !== 7) errors.push(`sevenDay 行数 ${seven.rows.length} 应为 7`);
seven.rows.forEach((r, i) => {
  const where = `sevenDay day=${r.day}`;
  if (r.day !== i + 1) errors.push(`${where}: 天数不连续`);
  checkTerm(r.nameTerm, where);
  checkTerm(r.descTerm, where);
  checkDrop(r.dropId, where);
  if (!CONDS.has(r.cond)) errors.push(`${where}: cond=${r.cond} 越界`);
});

if (errors.length) {
  console.error('[波1内容][FAIL] ' + errors.length + ' 个问题：');
  errors.slice(0, 30).forEach((e) => console.error('  ' + e));
  process.exit(1);
}
console.log('[波1内容][OK] 副本 9 / 塔 100 / Boss 3 / 日常 10 / 宝箱 5 / 成就 20 / 签到 7 / 七日 7，term/drop/modeId 与数值单调性全部通过');
