const fs = require('fs');
const dir = 'E:/youxi/sanguo/shared-config/';
const person = JSON.parse(fs.readFileSync(dir + 'person.json', 'utf8'));
const term = JSON.parse(fs.readFileSync(dir + 'term.json', 'utf8'));
const role = JSON.parse(fs.readFileSync(dir + 'role.json', 'utf8'));
const pRows = person.rows;
const tRows = term.rows;
const rRows = role.rows;

console.log('person rows', pRows.length, 'term rows', tRows.length, 'role rows', rRows.length);
const m = new Map(tRows.map(t => [t.id, t.type + ' | ' + t.zh]));

const used = new Set();
pRows.forEach(p => { used.add(p.nameTerm); used.add(p.bioTerm); });

console.log('--- 400xx / 900xx terms ---');
for (const id of [40001,40002,40003,40004,40005,40006,40007,40008,40009,40010,40011,40012,40013,40014,90001,90002,90003,90004]) {
  console.log(id, m.get(id) || '<<MISSING>>', used.has(id) ? '[USED]' : '[orphan]');
}
console.log('--- all persons ---');
pRows.forEach(p => console.log(p.id, 'name', p.nameTerm, m.get(p.nameTerm), '| bio', p.bioTerm, m.get(p.bioTerm)));
console.log('--- roles personId/version ---');
rRows.forEach(r => console.log(r.id, r.roleType, 'personId=' + r.personId, 'version=' + r.version, 'camp=' + r.camp));
