// 一次性校验脚本（不进仓库）：用 Node 加载真实配置表，按 ConfigService 的逻辑跑一遍，
// 验证「数值表只存词条 id、文案全在 term.json」这条链路真的通。
// 用它代替 tsc 做端到端验证——本机没装 tsc 且 npm 装不上。
const fs = require('fs');
const path = require('path');

const dir = 'E:/youxi/sanguo/shared-config';
const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8').replace(/^﻿/, ''));

const version = read('version.json');
const termTable = read('term.json');
const roleTable = read('role.json');
const skillTable = read('skill.json');
const buffTable = read('buff.json');

const terms = new Map(termTable.rows.map((t) => [t.id, t]));
const skills = new Map(skillTable.rows.map((s) => [s.id, s]));
const roles = new Map(roleTable.rows.map((r) => [r.id, r]));
const buffs = new Map(buffTable.rows.map((b) => [b.id, b]));

const term = (id) => {
    const t = terms.get(id);
    return !t ? `[词条${id}]` : t.exZh && t.exZh.length > 0 ? t.exZh : t.zh;
};

let fail = 0;
const check = (ok, msg) => {
    if (!ok) {
        console.log('FAIL ' + msg);
        fail++;
    }
};

// 1) 悬空词条引用
for (const r of roles.values()) {
    for (const [field, id] of [['nameTerm', r.nameTerm], ['bioTerm', r.bioTerm]]) {
        check(terms.has(id), `role ${r.id}.${field} -> 词条 ${id} 不存在`);
    }
    check(typeof r.name === 'undefined', `role ${r.id} 竟然还有 name 字段，文案没迁干净`);
    for (const sid of r.skills) {
        const s = skills.get(sid);
        check(!!s, `role ${r.id} 技能槽引用了不存在的 skill ${sid}`);
        if (s) {
            check(terms.has(s.nameTerm), `skill ${s.id}.nameTerm 不存在`);
            check(terms.has(s.descTerm), `skill ${s.id}.descTerm 不存在`);
            check(typeof s.desc === 'undefined', `skill ${s.id} 竟然还有 desc 字段`);
        }
    }
}
for (const b of buffs.values()) {
    check(terms.has(b.nameTerm), `buff ${b.id}.nameTerm 不存在`);
    check(terms.has(b.descTerm), `buff ${b.id}.descTerm 不存在`);
}

// 2) 词条类型对得上
for (const r of roles.values()) {
    check(terms.get(r.nameTerm).type === 'NAME', `role ${r.id} nameTerm 类型错`);
    check(terms.get(r.bioTerm).type === 'BIO', `role ${r.id} bioTerm 类型错`);
}
for (const s of skills.values()) {
    check(terms.get(s.nameTerm).type === 'SKILL_NAME', `skill ${s.id} nameTerm 类型错`);
    check(terms.get(s.descTerm).type === 'SKILL_DESC', `skill ${s.id} descTerm 类型错`);
}
for (const b of buffs.values()) {
    check(terms.get(b.nameTerm).type === 'BUFF_NAME', `buff ${b.id} nameTerm 类型错`);
    check(terms.get(b.descTerm).type === 'BUFF_DESC', `buff ${b.id} descTerm 类型错`);
}

// 3) 孤立词条
const used = new Set();
for (const r of roles.values()) { used.add(r.nameTerm); used.add(r.bioTerm); }
for (const s of skills.values()) { used.add(s.nameTerm); used.add(s.descTerm); }
for (const b of buffs.values()) { used.add(b.nameTerm); used.add(b.descTerm); }
const orphan = termTable.rows.filter((t) => !used.has(t.id));
check(orphan.length === 0, `有 ${orphan.length} 条孤立词条: ${orphan.map((o) => o.id).join(',')}`);

// 4) version.json 行数与实际一致
check(version.tables.role.rows === roleTable.rows.length, 'role 行数不符');
check(version.tables.skill.rows === skillTable.rows.length, 'skill 行数不符');
check(version.tables.buff.rows === buffTable.rows.length, 'buff 行数不符');
check(version.tables.term.rows === termTable.rows.length, 'term 行数不符');

// 5) 三版本号齐备
check(!!version.configVersion, 'configVersion 缺失');
check(!!version.clientVersion, 'clientVersion 缺失');
check(!!version.minClientVersion, 'minClientVersion 缺失');
check(typeof version.sqlVersion === 'number', 'sqlVersion 缺失');

// 6) 抽查渲染结果，确认文案链路真的能出字
const g = roles.get(10001);
console.log('--- 抽查渲染 ---');
console.log(`武将: ${term(g.nameTerm)} (${g.camp}/${g.profession}) 出处: ${term(g.bioTerm)}`);
for (const sid of g.skills) {
    const s = skills.get(sid);
    console.log(`  [${s.slotType}] ${term(s.nameTerm)} - ${term(s.descTerm)}`);
}

console.log(`--- 统计 ---`);
console.log(`roles=${roles.size} skills=${skills.size} buffs=${buffs.size} terms=${terms.size}`);
console.log(`configVersion=${version.configVersion} clientVersion=${version.clientVersion} `
    + `minClientVersion=${version.minClientVersion} sqlVersion=${version.sqlVersion}`);

if (fail === 0) {
    console.log('\nOK：文案链路全通，无悬空引用、无孤立词条、类型全对。');
} else {
    console.log(`\n${fail} 项失败`);
    process.exit(1);
}
