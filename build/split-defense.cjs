/**
 * 一次性脚本：把 role.json 的 def 拆成 pdef / mdef。
 *
 * 【本次刻意做成「数值等价」拆分】
 * pdef = mdef = 原来的 def。理由不是偷懒，是为了让这次改动可验证：
 * 拆分后跨语言对拍的 5 场 checksum 必须**完全不变** —— 一旦变了就说明
 * 拆分顺手改坏了别的东西。行为零变化 + 结构正确，是引入双防体系最稳的姿势。
 *
 * 数值配平（护卫偏物防、法师偏法防）留到下一轮单独做，
 * 那样 checksum 会变，而且变化是"预期内"的，不会和重构 bug 混在一起。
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
let text = read('role.json');

// "base": { "hp": 18600, "atk": 2400, "def": 1300, "spd": 100 }
//
// 注意替换要一步到位：**用 pdef/mdef 直接顶掉 def**，而不是先插入再删除。
// 之前先插入后 delete 只删了内存对象、没删文件里的字面量，结果 role.json 里
// "def" 和 "pdef"/"mdef" 并存——解析不报错，但一条记录有两个防御来源。
text = text.replace(
  /("(?:base|growth|pointValue)":\s*\{[^}]*?)"def":\s*(\d+)/g,
  (_, prefix, def) => `${prefix}"pdef": ${def}, "mdef": ${def}`
);

const rows = JSON.parse(text).rows;
must(rows.length === 14, `role.json 应有 14 行，实际 ${rows.length}`);

let split = 0;
for (const r of rows) {
  for (const bag of ['base', 'growth', 'pointValue']) {
    const o = r[bag];
    if (!o) continue;
    // 文件里不能再留 "def"：一个属性有两个来源是静默的数据损坏
    must(o.def === undefined, `role id=${r.id} 的 ${bag}.def 仍残留在文件里`);
    must(o.pdef !== undefined && o.mdef !== undefined,
      `role id=${r.id} 的 ${bag} 缺 pdef 或 mdef`);
    split++;
  }
}
must(split === 14 * 2 + 4, `应拆 32 处（14 行 × base/growth + 4 行君主 pointValue），实际 ${split}`);
write('role.json', text);
console.log(`role.json: 拆分 ${split} 处 def → pdef/mdef（数值等价）`);

// ---------------------------------------------------------------- const.json
let cst = read('const.json');
cst = cst.replace(
  /("key":\s*"battle\.def_const",[^}]*?"desc":\s*")([^"]*)(")/,
  (_, a, b, c) => `${a}${b}（物防法防共用同一个 K；拆分防御只是让两者能分别成长，减伤模型不变）${c}`
);
write('const.json', cst);

// ---------------------------------------------------------------- version.json
const v = JSON.parse(read('version.json'));
v.version += 1;
v.configVersion = '0.7.0';
v.clientVersion = '0.4.0';
v.tables.role.rows = rows.length;
write('version.json', JSON.stringify(v, null, 2) + '\n');
console.log(`version.json: configVersion=${v.configVersion} clientVersion=${v.clientVersion}`);
console.log('OK');