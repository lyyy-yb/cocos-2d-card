/**
 * 把测试里「ctx 调用在技能定义之前」的顺序问题统一修好。
 *
 * 之前用 PowerShell 做同样的搬运，结果插错位置、还留下字面 `$SkillExecutor`。
 * 这次按明确规则做：找到 `SkillExecutor.Context c = ctx(...)` 行，
 * 删掉它；然后在该方法内第一个以 `);` 结尾的**技能定义**之后重新插入。
 */
const fs = require('fs');
const path = require('path');

const P = path.join(__dirname, '..', 'serve', 'sim-core', 'src', 'test', 'java',
    'com', 'game', 'sim', 'SkillExecutorTest.java');
let lines = fs.readFileSync(P, 'utf8').split('\n');

const CTX_RE = /^(\s*)SkillExecutor\.Context c = (ctx\(.*\));\s*$/;

let moved = 0;
let i = 0;
while (i < lines.length) {
  const m = lines[i].match(CTX_RE);
  if (!m) {
    i++;
    continue;
  }
  const indent = m[1];
  const call = m[2];
  const removed = lines.splice(i, 1)[0];
  void removed;

  // 从当前位置往后找：技能定义的结尾（首个 `);` 行）
  let j = i;
  let depth = 0;
  let closed = false;
  while (j < lines.length) {
    const line = lines[j];
    depth += (line.match(/\(/g) || []).length;
    depth -= (line.match(/\)/g) || []).length;
    if (line.includes(');') && depth <= 0) {
      closed = true;
      break;
    }
    j++;
  }
  if (!closed) {
    console.error(`第 ${i + 1} 行之后找不到技能定义结尾，放弃`);
    process.exit(1);
  }
  lines.splice(j + 1, 0, `${indent}SkillExecutor.Context c = ${call};`);
  moved++;
  i = j + 2;
}

fs.writeFileSync(P, lines.join('\n'), 'utf8');
console.log(`移动 ${moved} 处 ctx 调用`);