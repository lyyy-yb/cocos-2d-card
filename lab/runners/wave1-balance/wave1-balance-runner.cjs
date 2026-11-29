#!/usr/bin/env node
/**
 * 波 1 验收机器人扩展：副本 / 试炼塔判据。
 *
 * 本 runner 做两件事：
 * 1. 对内容表做静态判据校验（副本梯度、塔曲线、Boss 伤害上限）；
 * 2. 输出真实引擎复跑契约（命令 + 期望判据），交 MiniMax 在 2a-wave1 用真实 BattleMode 跑。
 *
 * 边界：不调用 serve 业务实现，不改 BalanceSweepMain。
 * 用法：node lab/runners/wave1-balance/wave1-balance-runner.cjs
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { ROOT, saveReport } = require('../lib/runner-utils.cjs');

const load = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'shared-config', f), 'utf8'));
const dungeon = load('dungeon.json');
const tower = load('tower.json');
const boss = load('world-boss.json');

const cases = [];
function check(name, ok, detail) {
  cases.push({ name, ok, detail });
}

// --- 副本判据：3 种 × 3 档。波 2b 起 enemyPower 对齐服务端 lineups.power 现算值，
//     档间不再满足旧的 3~6 倍（EQUIP 三档怪物等级 10/25/40 但都是同一批怪），
//     改判为严格递增 + 首末倍数 ≥1.3；精确值由 check-wave2b-content.cjs 逐行锁定。
for (const type of ['EXP', 'COIN', 'EQUIP']) {
  const rows = dungeon.rows.filter((r) => r.type === type).sort((a, b) => a.id - b.id);
  check(`副本 ${type} 档数`, rows.length === 3, `实际 ${rows.length}`);
  const powers = rows.map((r) => r.enemyPower);
  const ratios = powers.slice(1).map((p, i) => +(p / powers[i]).toFixed(2));
  const span = +(powers[powers.length - 1] / powers[0]).toFixed(2);
  check(`副本 ${type} 档间梯度`, ratios.every((r) => r > 1.01 && r <= 6) && span >= 1.3,
    `powers=${powers} ratios=${ratios} span=${span}`);
  const staminas = rows.map((r) => r.stamina);
  check(`副本 ${type} 体力递增`, staminas.every((v, i) => i === 0 || v > staminas[i - 1]), `stamina=${staminas}`);
}

// --- 塔判据：100 层连续、指数系数稳定、关底上浮
check('塔层数', tower.rows.length === 100, `实际 ${tower.rows.length}`);
check('塔层号连续', tower.rows.every((r, i) => r.id === i + 1), 'id=1..100');
const p1 = tower.rows[0].enemyPower;
const p100 = tower.rows[99].enemyPower;
const cagr = Math.pow(p100 / p1, 1 / 99);
check('塔指数系数', cagr >= 1.095 && cagr <= 1.105, `CAGR=${cagr.toFixed(4)} (期望 ~1.098)`);
for (const f of [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]) {
  const idx = f - 1;
  const floor = tower.rows[idx];
  const prev = tower.rows[idx - 1];
  check(`塔第${f}层关底上浮`, floor.enemyPower >= prev.enemyPower * 1.15,
    `${floor.enemyPower} vs ${prev.enemyPower}`);
}
for (const f of [11, 21, 31, 41, 51, 61, 71, 81, 91]) {
  const idx = f - 1;
  const floor = tower.rows[idx];
  const beforeBoss = tower.rows[idx - 2];
  check(`塔第${f}层回落但仍高于前关底前一层`, floor.enemyPower > beforeBoss.enemyPower,
    `${floor.enemyPower} vs ${beforeBoss.enemyPower}`);
}

// --- Boss 判据：单次伤害上限 = hp/10，保证至少 10 次有效命中才打空血条
for (const b of boss.rows) {
  const cap = b.hp / 10;
  check(`Boss ${b.id} 单伤上限可配置`, cap > 0 && Number.isFinite(cap), `hp=${b.hp} cap=${cap}`);
  check(`Boss ${b.id} 阶段数`, b.bossPhases.length >= 2 && b.bossPhases.length <= 3,
    `phases=${b.bossPhases.length}`);
  const thresholds = b.bossPhases.map((p) => p.hpPctBelow).sort((a, x) => x - a);
  check(`Boss ${b.id} 阶段阈值递减`, thresholds.every((v, i) => i === 0 || v < thresholds[i - 1]),
    `thresholds=${thresholds}`);
}

const ok = cases.every((c) => c.ok);
const result = {
  checkedAt: new Date().toISOString(),
  kind: 'wave1-content-static-criteria',
  ok,
  cases,
  realEngineCriteria: {
    note: '以下判据需 MiniMax 用真实 BattleMode 跑，当前分支只交付判据与输入，不做引擎复跑。',
    commands: [
      'cd serve && mvn -q -pl tools exec:java -Dexec.mainClass=com.game.tools.BalanceSweepMain -Dexec.args=<configDir>',
      'node lab/runners/wave1-balance/wave1-balance-runner.cjs',
    ],
    dungeon: ['3 种副本在推荐战力下 3~5 回合内通关', '扫荡与手动战斗结算一致', 'modeId 11/12/13 配置存在且 allowEnergy=false'],
    tower: ['第 1/10/50/100 层用推荐战力可通关，第 101 层不存在', '关底层战斗回合数 ≤ 22', 'modeId=21 的 winRule=SURVIVE_ROUNDS'],
    worldBoss: ['单次伤害 ≤ hp/10', '全服伤害排名结算幂等', 'modeId=31 的 winRule=DAMAGE_RANK'],
  },
  reproduce: 'node lab/runners/wave1-balance/wave1-balance-runner.cjs',
};
const file = saveReport('wave1-balance', result);
for (const c of cases) console.log(`[wave1-balance] ${c.ok ? 'OK  ' : 'FAIL'} ${c.name}`);
console.log(`[wave1-balance] 报告 ${file}`);
if (!ok) process.exit(1);
