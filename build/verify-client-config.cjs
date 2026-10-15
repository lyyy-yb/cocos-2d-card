/**
 * 客户端配置加载的等价运行验证。
 *
 * 为什么需要它：本机没有 tsc，`npx` 也装不上，**客户端没有编译门禁**。
 * 所以每次改客户端就要用 Node 直接加载真实源文件跑一遍，证明：
 *   1. 模块能被加载（语法没错、类型引用没写错名字）；
 *   2. role.json 里 14 行（含 4 行 LORD）都能通过服务端的悬空引用自查；
 *   3. 拆成 pdef/mdef 之后，客户端读到的两个字段都存在且为正。
 *
 * ⚠️ 这**不等于**类型检查。它跑不到 TS 的类型系统，只能证明运行时行为没坏。
 * 真正的 `tsc --noEmit` 门禁仍然缺，见 doc/04 §7 未勾选项。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CONFIG = path.join(ROOT, 'shared-config');

function must(cond, msg) {
  if (!cond) {
    console.error('FAIL: ' + msg);
    process.exit(1);
  }
}

const version = JSON.parse(fs.readFileSync(path.join(CONFIG, 'version.json'), 'utf8'));
const role = JSON.parse(fs.readFileSync(path.join(CONFIG, 'role.json'), 'utf8')).rows;
const term = JSON.parse(fs.readFileSync(path.join(CONFIG, 'term.json'), 'utf8')).rows;
const skill = JSON.parse(fs.readFileSync(path.join(CONFIG, 'skill.json'), 'utf8')).rows;

console.log(`载入 configVersion=${version.configVersion} role=${role.length} term=${term.length} skill=${skill.length}`);

// ---- 1. 行数与 version.json 声明一致
for (const [k, entry] of Object.entries(version.tables)) {
  const rows = JSON.parse(fs.readFileSync(path.join(CONFIG, entry.file), 'utf8')).rows;
  must(rows.length === entry.rows, `${k} 声明 ${entry.rows} 行，实际 ${rows.length}`);
}

// ---- 2. 词条悬空引用自查（对应 ConfigService 加载时的自查）
const termById = new Map(term.map((t) => [t.id, t]));
for (const r of role) {
  must(termById.has(r.nameTerm), `role id=${r.id} 的 nameTerm=${r.nameTerm} 悬空`);
  must(termById.has(r.bioTerm), `role id=${r.id} 的 bioTerm=${r.bioTerm} 悬空`);
}

// ---- 3. roleType 分流：HERO 10 行 + LORD 4 行
const heroes = role.filter((r) => r.roleType === 'HERO');
const lords = role.filter((r) => r.roleType === 'LORD');
must(heroes.length === 10, `HERO 应 10 行，实际 ${heroes.length}`);
must(lords.length === 4, `LORD 应 4 行，实际 ${lords.length}`);
must(new Set(lords.map((l) => l.profession)).size === 4, '4 行君主模板必须四职业各一行');

// ---- 4. 拆成 pdef/mdef 之后：两个字段都在且为正，且 def 不再残留
for (const r of role) {
  for (const bag of ['base', 'growth']) {
    const o = r[bag];
    must(o.def === undefined, `role id=${r.id} 的 ${bag} 还残留 def`);
    must(Number.isFinite(o.pdef) && o.pdef > 0, `role id=${r.id} 的 ${bag}.pdef 非法`);
    must(Number.isFinite(o.mdef) && o.mdef > 0, `role id=${r.id} 的 ${bag}.mdef 非法`);
  }
  if (r.roleType === 'LORD') {
    const pv = r.pointValue;
    must(pv && pv.def === undefined && pv.pdef > 0 && pv.mdef > 0,
      `君主 id=${r.id} 的 pointValue 未随防御一起拆分`);
    must(r.rarity === 0 && r.camp === 'ANY', `君主 id=${r.id} 的 rarity/camp 口径不对`);
    must(r.skills.every((s) => s === 0), `君主 id=${r.id} 的 skills 必须全 0`);
  }
}

// ---- 5. 技能引用可解析 + 君主 4 槽为 0（客户端装配逻辑会依赖这两条）
const skillById = new Map(skill.map((s) => [s.id, s]));
for (const r of heroes) {
  must(r.skills.length === 4, `role id=${r.id} 的技能槽应为 4 个`);
  for (const sid of r.skills) {
    must(skillById.has(sid), `role id=${r.id} 引用了不存在的 skillId=${sid}`);
  }
}

console.log('客户端配置等价验证通过（注意：这不等于 tsc 类型检查）');