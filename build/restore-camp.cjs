/** 还原 break-camp.cjs 破坏的 camp.json。 */
const fs = require('fs');
const path = require('path');

const P = path.join(__dirname, '..', 'shared-config', 'camp.json');
const BAK = path.join(__dirname, 'camp.json.bak');

if (!fs.existsSync(BAK)) {
  console.error('没有备份，无法还原：' + BAK);
  process.exit(1);
}
fs.copyFileSync(BAK, P);

const doc = JSON.parse(fs.readFileSync(P, 'utf8'));
const bad = doc.rows.find((r) => r.camp === 'WU' && r.minCount === 2 && r.maxCount !== 2);
if (bad) {
  console.error('FAIL: 还原后 WU 档位仍异常');
  process.exit(1);
}
console.log(`已还原 camp.json，共 ${doc.rows.length} 行`);