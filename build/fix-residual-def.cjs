/**
 * 修掉上一步 split-defense.cjs 的 bug 造成的残留：文件里同时存在 def 与 pdef/mdef。
 *
 * 起因：那次脚本先往 JSON 里插入 pdef/mdef，再在**内存对象**上 delete o.def，
 * 但写回磁盘的是原始字符串 —— 于是 "def" 字面量留在文件里，
 * 一条记录出现两个防御来源。解析不报错，属于静默的数据损坏。
 *
 * 这里只做一件事：确认三值相等后，删掉 def 那个字面量。
 */
const fs = require('fs');
const path = require('path');

const P = path.join(__dirname, '..', 'shared-config', 'role.json');
let t = fs.readFileSync(P, 'utf8');

let fixed = 0;
t = t.replace(/,\s*"def":\s*(\d+),\s*"pdef":\s*(\d+),\s*"mdef":\s*(\d+)/g, (m, a, b, c) => {
  if (a !== b || a !== c) {
    throw new Error('三值不等，拒绝自动修：' + m);
  }
  fixed++;
  return `, "pdef": ${b}, "mdef": ${c}`;
});

fs.writeFileSync(P, t, 'utf8');

const rows = JSON.parse(fs.readFileSync(P, 'utf8')).rows;
let bad = 0;
let ok = 0;
for (const r of rows) {
  for (const bag of ['base', 'growth', 'pointValue']) {
    const o = r[bag];
    if (!o) continue;
    if (o.def !== undefined) bad++;
    if (o.pdef !== undefined && o.mdef !== undefined) ok++;
  }
}
console.log(`修复 ${fixed} 处；残留 def 字段 ${bad} 个；pdef/mdef 完整 ${ok} 个`);
console.log('武将 base:', JSON.stringify(rows[0].base));
console.log('武将 growth:', JSON.stringify(rows[0].growth));
console.log('君主 pointValue:', JSON.stringify(rows[10].pointValue));
if (bad !== 0) {
  console.error('FAIL: 仍有 def 残留');
  process.exit(1);
}