/**
 * 把 tools/BattleDumpMain 里的 .def(x) 改成等价拆分的 .pdef(x).mdef(x)。
 *
 * 数值保持不变（pdef = mdef = 原 def），因此这 5 场对拍的 checksum
 * 必须与拆分前**逐字节一致** —— 这是「结构改了、行为没改」的验证。
 * 若 checksum 变了，说明拆分顺手改坏了别的东西，必须先查清。
 */
const fs = require('fs');
const path = require('path');

const P = path.join(__dirname, '..', 'serve', 'tools', 'src', 'main', 'java',
    'com', 'game', 'tools', 'BattleDumpMain.java');
let t = fs.readFileSync(P, 'utf8');

const before = (t.match(/\.def\(\d+\)/g) || []).length;
t = t.replace(/\.def\((\d+)\)/g, (m, n) => `.pdef(${n}).mdef(${n})`);
const after = (t.match(/\.def\(\d+\)/g) || []).length;

fs.writeFileSync(P, t, 'utf8');
console.log(`替换 ${before} 处 .def()，残留 ${after} 处`);
if (before === 0 || after !== 0) {
  console.error('FAIL: 替换不完整');
  process.exit(1);
}