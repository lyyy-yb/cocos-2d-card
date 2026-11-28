#!/usr/bin/env node
/**
 * 美术用名字表生成器（art-names.json）。
 *
 * <p>产出：serve/build/art-names.json —— 供 build-art-prompts.cjs 出提示词、
 * 供 art-render.py 排武将名与技能名。
 *
 * <p><b>为什么它必须进仓库</b>：这个文件原先只存在于某台机器的 serve/build/ 下，
 * 而 serve/build/ 是 gitignore 的目录——于是**干净检出的仓库跑不了资产管线**
 * （art-render.py 与 build-art-prompts.cjs 都读它，却没人生成它）。
 * 提示词里写的是中文武将名，名字取不到就只能画成「角色10001」。
 *
 * <p><b>名字从哪来</b>：武将的名字挂在 person 上
 * （role.personId → person.nameTerm → term.zh），怪物直接带 nameTerm。
 */

'use strict';

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..');

const read = (name) => JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'shared-config', name + '.json'), 'utf8')
        .replace(/^\uFEFF/, '')).rows;

const terms = new Map(read('term').map((t) => [t.id, t.zh]));
const persons = new Map(read('person').map((p) => [p.id, p]));

const roles = read('role').map((r) => {
    let nameTerm = r.nameTerm;
    if (!nameTerm && r.personId && persons.has(r.personId)) {
        nameTerm = persons.get(r.personId).nameTerm;
    }
    return {
        id: r.id,
        name: terms.get(nameTerm) || ('角色' + r.id),
        nameTerm: nameTerm || 0,
        camp: r.camp,
        profession: r.profession,
        rarity: r.rarity,
        roleType: r.roleType,
    };
});

const skills = read('skill').map((k) => ({
    id: k.id,
    name: terms.get(k.nameTerm) || ('技能' + k.id),
    type: k.slotType,
    trigger: k.trigger && k.trigger.on,
    target: k.targetType,
    damageType: k.damageType,
    effects: (k.effects || []).map((e) => e.type + (e.attr ? '/' + e.attr : '')).join('+'),
}));

const outDir = path.join(repoRoot, 'serve', 'build');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'art-names.json'),
    JSON.stringify({ roles, skills }, null, 2));

const missingName = roles.filter((r) => r.name === '角色' + r.id).length;
console.log('[art-names] 角色 ' + roles.length + ' 个 / 技能 ' + skills.length + ' 条'
    + (missingName > 0 ? '；其中 ' + missingName + ' 个角色没查到名字（term 缺失）' : ''));
