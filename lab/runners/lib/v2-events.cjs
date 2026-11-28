#!/usr/bin/env node
/* v2 事件词表与字段校验；单一来源是 doc/contracts/battle-report-v2.md §2.5。 */
'use strict';

const TYPES = new Set([
  'BATTLE_START', 'ROUND_START', 'SKILL_CAST', 'DAMAGE', 'HEAL',
  'BUFF_ADD', 'BUFF_REMOVE', 'UNIT_DEAD', 'POSITION_SHIFT', 'BATTLE_END',
  'ENERGY_CHANGE', // v2 追加
]);

/** 追加字段 -> 允许出现的事件类型。 */
const EXTRA_FIELDS = {
  hurtType: ['DAMAGE', 'HEAL', 'BUFF_ADD', 'BUFF_REMOVE', 'POSITION_SHIFT', 'ENERGY_CHANGE'],
  params: ['DAMAGE', 'HEAL', 'BUFF_ADD', 'BUFF_REMOVE', 'POSITION_SHIFT', 'ENERGY_CHANGE'],
  update: ['DAMAGE', 'HEAL'],
  stacks: ['BUFF_ADD'],
  shield: ['BUFF_ADD'],
  guardFor: ['DAMAGE'],
  lifesteal: ['DAMAGE'],
  swappedWith: ['POSITION_SHIFT'],
  barBefore: ['POSITION_SHIFT'],
  barAfter: ['POSITION_SHIFT'],
  barDeltaPct: ['POSITION_SHIFT'],
  wakeUp: ['BUFF_ADD'],
  warn: null, // 任意事件
};

/** 5 类 v2 机制的识别规则，用于 runner 覆盖度报告。 */
const MECHANISMS = {
  shield: (e) => e.type === 'BUFF_ADD' && e.shield !== undefined,
  energy: (e) => e.type === 'ENERGY_CHANGE',
  actionBar: (e) => e.type === 'POSITION_SHIFT' && (e.barBefore !== undefined || e.barAfter !== undefined || e.barDeltaPct !== undefined),
  swapPos: (e) => e.type === 'POSITION_SHIFT' && e.swappedWith !== undefined,
  stacks: (e) => e.type === 'BUFF_ADD' && e.stacks !== undefined,
};

/** 校验事件的契约合规性；返回问题数组（空 = 合规）。 */
function validate(events) {
  const problems = [];
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (!TYPES.has(e.type)) problems.push(`events[${i}]: 未知事件类型 ${e.type}`);
    if (!Number.isFinite(Number(e.t))) problems.push(`events[${i}]: t 不是数字`);
    for (const [field, allowed] of Object.entries(EXTRA_FIELDS)) {
      if (e[field] === undefined) continue;
      if (allowed && !allowed.includes(e.type)) {
        problems.push(`events[${i}] ${e.type}: 字段 ${field} 不允许出现在该事件上`);
      }
    }
    if (e.type === 'ENERGY_CHANGE' && Number(e.hurtType) !== 5) {
      problems.push(`events[${i}]: ENERGY_CHANGE 的 hurtType 必须为 5`);
    }
  }
  for (let i = 1; i < events.length; i++) {
    if (Number(events[i].t) < Number(events[i - 1].t)) {
      problems.push(`events[${i}]: t 回退（${events[i - 1].t} -> ${events[i].t}）`);
    }
  }
  return problems;
}

/** 统计覆盖的 v2 机制。 */
function coverage(events) {
  const found = {};
  for (const [name, match] of Object.entries(MECHANISMS)) {
    found[name] = events.filter(match).length;
  }
  return found;
}

module.exports = { TYPES, EXTRA_FIELDS, MECHANISMS, validate, coverage };
