/**
 * 人物 / 卡牌分离：生成 person.json，并把人物级字段从 role.json 迁走。
 *
 * 口径（2026-10-15 拍板）：
 *   · 10 张武将卡 → 10 行 person，personId 501~510，version 全为 BASE
 *   · 4 行君主模板 → personId = 0（占位），校验器排除该值
 *   · 迁走的字段：nameTerm / alignment / bioTerm（人物级：所有版本共用）
 *     留下的字段：version / camp / profession / rarity / historyTag / base / growth / skills / art
 *
 * 为什么这次拆是有价值的：目前一条 role 就是一个人物，
 * 「同一人物两个版本不能同时上阵」只能按 roleId 判——单版本时恰好等价，
 * 一旦同人物出 BASE/GOD/SOUL 三版，按 roleId 判就完全失效。
 *
 * 一次性脚本。跑完 role.json / person.json 已改好。
 *   node build/split-person.cjs
 */
const fs = require('node:fs');

const CONFIG = 'E:/youxi/sanguo/shared-config';
const ROLE = `${CONFIG}/role.json`;
const PERSON = `${CONFIG}/person.json`;

/** 人物级字段：从 role 迁到 person */
const PERSON_FIELDS = ['nameTerm', 'alignment', 'bioTerm'];

function readJson(p) {
    return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
}

const roleDoc = readJson(ROLE);
const persons = [];
const usedPersonId = new Set();
let nextPersonId = 501;
let migrated = 0;

for (const row of roleDoc.rows) {
    if (row.roleType === 'LORD') {
        // 君主模板不是某个具体人物的卡：personId 固定 0，校验器排除。
        row.personId = 0;
        row.version = 'BASE';
        for (const f of PERSON_FIELDS) {
            delete row[f];
        }
        continue;
    }

    // 一个人物一行：姓名 / 定位标签 / 图鉴传记都是人物级，所有版本共用。
    // 现在是一人一卡，所以「分配 personId」等价于「建一行人物」。
    // 将来加 BASE/GOD/SOUL 三版时，同一 personId 的三行共用这一条人物记录，
    // 那时人物数不会随版本数增长——这才是拆表的目的。
    if (row.personId === undefined) {
        while (usedPersonId.has(nextPersonId)) {
            nextPersonId++;
        }
        row.personId = nextPersonId;
    }
    if (usedPersonId.has(row.personId)) {
        throw new Error(`role ${row.id} 的 personId=${row.personId} 已被用过`);
    }
    usedPersonId.add(row.personId);
    row.version = 'BASE';

    persons.push({
        id: row.personId,
        nameTerm: row.nameTerm,
        alignment: row.alignment,
        bioTerm: row.bioTerm,
        art: { portrait: `person_${row.personId}`, placeholder: true },
    });

    for (const f of PERSON_FIELDS) {
        delete row[f];
    }
    migrated++;
}

// person.json 行序按 id 升序：导表 diff 时顺序稳定才看得出改了什么。
persons.sort((a, b) => a.id - b.id);

fs.writeFileSync(PERSON, JSON.stringify({ table: 'person', rows: persons }, null, 2) + '\n', 'utf8');
fs.writeFileSync(ROLE, JSON.stringify(roleDoc, null, 2) + '\n', 'utf8');

console.log(`person.json: ${persons.length} 行（${persons.map((p) => p.id).join(', ')}）`);
console.log(`role.json:   迁移 ${migrated} 行的人物字段；4 行君主模板 personId=0`);

const bad = roleDoc.rows.filter((r) => PERSON_FIELDS.some((f) => f in r));
if (bad.length > 0) {
    throw new Error(`还有行残留人物级字段: ${bad.map((r) => r.id).join(',')}`);
}
console.log('\n校验通过：role.json 已无 nameTerm / alignment / bioTerm');
