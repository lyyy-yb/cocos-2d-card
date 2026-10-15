/**
 * 一性脚本：给 role.json 补 roleType 字段 + 4 行君主模板，term.json 补 8 条词条，
 * const.json 补初始人物卡配置，version.json 升版本。
 *
 * 为什么用脚本而不是手改：10 行 HERO 要**逐行一致**地插入 roleType，
 * 手改漏一行的后果是「那张卡没有 roleType」，而校验器要靠它分流两套规则。
 */
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'shared-config');
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
const write = (f, s) => fs.writeFileSync(path.join(DIR, f), s, 'utf8');

function must(cond, msg) {
  if (!cond) {
    console.error('FAIL: ' + msg);
    process.exit(1);
  }
}

// ---------------------------------------------------------------- role.json
let role = read('role.json');

// 幂等：先剥掉可能已存在的君主模板块（脚本重跑不会叠加，也不受上次失败残留影响）
role = role.replace(/,\n    \{\n      "id": 9000\d[\s\S]*?\n    \}(?=\n  \]\n\}\n)/g, '');
const before = JSON.parse(role).rows.length;

// 1) 给每个已有武将行插入 roleType: HERO（紧跟 id 行，保持该行既有排版）
role = role.replace(/("id": 1\d{4}, )("nameTerm")/g, '$1"roleType": "HERO", $2');

const rows = JSON.parse(role).rows;
must(rows.length === before, '行数在插入 roleType 后不应变化');
must(rows.every((r) => r.roleType === 'HERO'), '每行武将都应带上 roleType=HERO');

// 2) 追加 4 行君主模板
const LORDS = [
  {
    id: 90001, nameTerm: 90001, bioTerm: 40011, profession: 'WARRIOR',
    base: { hp: 15000, atk: 2000, def: 1200, spd: 100 },
    growth: { hp: 80, atk: 30, def: 18, spd: 2 },
    pointValue: { hp: 120, atk: 12, def: 10, spd: 1 },
  },
  {
    id: 90002, nameTerm: 90002, bioTerm: 40012, profession: 'STRATEGIST',
    base: { hp: 12000, atk: 2200, def: 900, spd: 110 },
    growth: { hp: 65, atk: 36, def: 14, spd: 3 },
    pointValue: { hp: 100, atk: 14, def: 9, spd: 1 },
  },
  {
    id: 90003, nameTerm: 90003, bioTerm: 40013, profession: 'SUPPORT',
    base: { hp: 12500, atk: 1900, def: 950, spd: 115 },
    growth: { hp: 66, atk: 28, def: 15, spd: 3 },
    pointValue: { hp: 105, atk: 11, def: 9, spd: 2 },
  },
  {
    id: 90004, nameTerm: 90004, bioTerm: 40014, profession: 'GUARD',
    base: { hp: 17500, atk: 1700, def: 1500, spd: 92 },
    growth: { hp: 95, atk: 22, def: 26, spd: 2 },
    pointValue: { hp: 150, atk: 10, def: 12, spd: 1 },
  },
];

const fmt = (o) => JSON.stringify(o);
const lordText = LORDS.map((l) => `    {
      "id": ${l.id}, "nameTerm": ${l.nameTerm}, "roleType": "LORD", "rarity": 0,
      "camp": "ANY", "profession": ${JSON.stringify(l.profession)},
      "historyTag": "虚构", "alignment": "君主", "bioTerm": ${l.bioTerm},
      "base": ${fmt(l.base)},
      "growth": ${fmt(l.growth)},
      "skills": [0, 0, 0, 0],
      "pointsPerLevel": 5,
      "pointValue": ${fmt(l.pointValue)},
      "rarityColor": "#9E9E9E",
      "art": { "icon": "role_${l.id}", "battle": "role_${l.id}_b", "placeholder": true }
    }`).join(',\n');

// 插到最后一行之后（末尾是 "    }\n  ]\n}"）
must(role.trimEnd().endsWith('}'), 'role.json 结尾异常');
role = role.replace(/\n  \]\n\}\n$/, ',\n' + lordText + '\n  ]\n}\n');
write('role.json', role);

const roleAfter = JSON.parse(read('role.json')).rows;
must(roleAfter.length === before + 4, `role.json 行数应为 ${before + 4}，实际 ${roleAfter.length}`);
const lordRows = roleAfter.filter((r) => r.roleType === 'LORD');
must(lordRows.length === 4, '君主模板必须是 4 行');
must(new Set(lordRows.map((r) => r.profession)).size === 4, '4 行君主模板必须四职业各一行');
console.log(`role.json: ${before} -> ${roleAfter.length} 行（新增 4 行 LORD）`);

// ---------------------------------------------------------------- term.json
let term = read('term.json');
const tBefore = JSON.parse(term).rows.length;
const newTerms = [
  { id: 90001, zh: '君主·武将', type: 'NAME' },
  { id: 90002, zh: '君主·谋士', type: 'NAME' },
  { id: 90003, zh: '君主·辅助', type: 'NAME' },
  { id: 90004, zh: '君主·护卫', type: 'NAME' },
  {
    id: 40011,
    zh: '君主卡模板（武将）：等级与职业实时取自链接的人物卡，不另存；无星级，'
      + '以潜能点代替；4 个技能槽全部来自技能库，本模板不带技能。',
    type: 'BIO',
  },
  {
    id: 40012,
    zh: '君主卡模板（谋士）：等级与职业实时取自链接的人物卡，不另存；无星级，'
      + '以潜能点代替；4 个技能槽全部来自技能库，本模板不带技能。',
    type: 'BIO',
  },
  {
    id: 40013,
    zh: '君主卡模板（辅助）：等级与职业实时取自链接的人物卡，不另存；无星级，'
      + '以潜能点代替；4 个技能槽全部来自技能库，本模板不带技能。',
    type: 'BIO',
  },
  {
    id: 40014,
    zh: '君主卡模板（护卫）：等级与职业实时取自链接的人物卡，不另存；无星级，'
      + '以潜能点代替；4 个技能槽全部来自技能库，本模板不带技能。',
    type: 'BIO',
  },
];
const termText = newTerms
  .map((t) => `    { "id": ${t.id}, "zh": ${JSON.stringify(t.zh)}, "exZh": "", "type": "${t.type}" }`)
  .join(',\n');
// 幂等：先剥掉可能已写入的同 id 词条行
const newIds = newTerms.map((t) => t.id).join('|');
term = term.replace(new RegExp(`\\n    \\{ "id": (?:${newIds}),[^\\n]*\\},?`, 'g'), '');
term = term.replace(/\n  \]\n\}\n$/, ',\n' + termText + '\n  ]\n}\n');
write('term.json', term);
const tAfter = JSON.parse(read('term.json')).rows;
must(tAfter.length === tBefore + 8, `term.json 行数应为 ${tBefore + 8}，实际 ${tAfter.length}`);
console.log(`term.json: ${tBefore} -> ${tAfter.length} 行（新增 8 条词条）`);

// ---------------------------------------------------------------- const.json
let cst = read('const.json');
const cBefore = JSON.parse(cst).rows.length;
must(!cst.includes('player.initial_card_role_id'), 'player.initial_card_role_id 已存在，不要重复插入');
const cstText = `    { "key": "player.initial_card_role_id", "value": 10001, "type": "int", `
  + `"desc": "新角色赠送的初始人物卡 roleId（武将关羽）：必须是一张真实存在的 HERO 卡" }`;
cst = cst.replace(/\n  \]\n\}\n$/, ',\n' + cstText + '\n  ]\n}\n');
write('const.json', cst);
const cAfter = JSON.parse(read('const.json')).rows;
must(cAfter.length === cBefore + 1, 'const.json 应新增 1 条');
console.log(`const.json: ${cBefore} -> ${cAfter.length} 行（新增 player.initial_card_role_id）`);

// -------------------------------------------------------------- version.json
const v = JSON.parse(read('version.json'));
const old = `${v.configVersion}/${v.clientVersion}/${v.sqlVersion}`;
v.version += 1;
v.configVersion = '0.6.0';
v.clientVersion = '0.3.0';
v.sqlVersion = 4;
v.tables.role.rows = roleAfter.length;
v.tables.term.rows = tAfter.length;
v.tables.const.rows = cAfter.length;
write('version.json', JSON.stringify(v, null, 2) + '\n');
console.log(`version.json: ${old} -> ${v.configVersion}/${v.clientVersion}/sql=${v.sqlVersion}`);
console.log('OK');