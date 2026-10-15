/**
 * 负向验证脚本：故意把某个武将的 mdef 改成 0，验证校验器**真的会拦**。
 *
 * 只会通过的校验脚本比没有更危险，所以每加一道门禁都要能证明它 FAIL。
 * 用完请执行 `node build/restore-role-json.cjs` 还原。
 */
const fs = require('fs');
const path = require('path');

const P = path.join(__dirname, '..', 'shared-config', 'role.json');
const BAK = path.join(__dirname, 'role.json.bak2');

if (!fs.existsSync(BAK)) {
  fs.copyFileSync(P, BAK);
  console.log('已备份 role.json -> ' + BAK);
}

let t = fs.readFileSync(P, 'utf8');
// 只改第一张武将卡（10001）的 base.mdef，其余原样。
// 注意**不要加注释**——JSON 不支持注释，加了之后测到的是 Jackson 解析失败，
// 而不是我们想验证的「校验器拦下非法数值」。负向验证必须精确打在目标上。
const idx = t.indexOf('"id": 10001');
if (idx < 0) {
  throw new Error('找不到 10001 行');
}
const head = t.slice(0, idx);
const tail = t.slice(idx);
const replaced = tail.replace(/"mdef":\s*\d+/, '"mdef": 0');
if (head + replaced === t) {
  throw new Error('没有替换到 mdef');
}
fs.writeFileSync(P, head + replaced, 'utf8');

const rows = JSON.parse(fs.readFileSync(P, 'utf8')).rows;
console.log('role 10001 base 现为:', JSON.stringify(rows[0].base));
console.log('现在跑 SharedConfigTest，它**应该失败**。');