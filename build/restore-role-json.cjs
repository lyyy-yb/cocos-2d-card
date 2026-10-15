/** 还原 break-mdef.cjs 破坏的 role.json。 */
const fs = require('fs');
const path = require('path');

const P = path.join(__dirname, '..', 'shared-config', 'role.json');
const BAK = path.join(__dirname, 'role.json.bak2');

if (!fs.existsSync(BAK)) {
  console.error('没有备份，无法还原：' + BAK);
  process.exit(1);
}
fs.copyFileSync(BAK, P);

const rows = JSON.parse(fs.readFileSync(P, 'utf8')).rows;
console.log('已还原。role 10001 base:', JSON.stringify(rows[0].base));
if (rows[0].base.mdef <= 0) {
  console.error('FAIL: 还原后 mdef 仍非正');
  process.exit(1);
}