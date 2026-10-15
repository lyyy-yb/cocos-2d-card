/** 把新建的 camp.json 登记进 version.json 并升版本。 */
const fs = require('fs');
const path = require('path');

const P = path.join(__dirname, '..', 'shared-config', 'version.json');
const v = JSON.parse(fs.readFileSync(P, 'utf8'));

const CAMP_FILE = 'camp.json';
if (!v.tables.camp) {
  // 插到 buff 之后，保持与文档里的表清单顺序一致
  const out = {};
  for (const [k, val] of Object.entries(v.tables)) {
    out[k] = val;
    if (k === 'buff') {
      out.camp = { file: CAMP_FILE, rows: 0 };
    }
  }
  v.tables = out;
}

const rows = JSON.parse(fs.readFileSync(
  path.join(__dirname, '..', 'shared-config', CAMP_FILE), 'utf8')).rows;
v.tables.camp.rows = rows.length;

v.version += 1;
v.configVersion = '0.8.0';
v.clientVersion = '0.5.0';

fs.writeFileSync(P, JSON.stringify(v, null, 2) + '\n');
console.log(`camp 已登记：${rows.length} 行`);
console.log(`configVersion=${v.configVersion} clientVersion=${v.clientVersion} sqlVersion=${v.sqlVersion}`);
console.log('表清单：' + Object.keys(v.tables).join(', '));