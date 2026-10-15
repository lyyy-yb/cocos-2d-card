/**
 * 负向验证：把 camp.json 的 WU 档位改成重叠，[2,2] 与新加的 [2,3] 撞车。
 *
 * 只会通过的校验脚本比没有更危险。用完执行 restore-camp.cjs 还原。
 */
const fs = require('fs');
const path = require('path');

const P = path.join(__dirname, '..', 'shared-config', 'camp.json');
const BAK = path.join(__dirname, 'camp.json.bak');

if (!fs.existsSync(BAK)) {
  fs.copyFileSync(P, BAK);
  console.log('已备份 camp.json -> ' + BAK);
}

const doc = JSON.parse(fs.readFileSync(P, 'utf8'));
// 把 WU 的 [2,2] 改成 [2,3]：与原有的 [3,3] 重叠，3 人上阵时算哪档没有唯一答案
const wu = doc.rows.find((r) => r.camp === 'WU' && r.minCount === 2);
if (!wu) throw new Error('找不到 WU 的 2 人档');
wu.maxCount = 3;

fs.writeFileSync(P, JSON.stringify(doc, null, 2) + '\n', 'utf8');
console.log('已把 WU [2,2] 改成 [2,3]（与 [3,3] 重叠）');
console.log('现在跑 SharedConfigTest，它**应该失败**并点名 WU。');