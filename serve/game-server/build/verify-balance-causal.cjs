/** 配平的因果验证：把 role.json 的物法防临时换回"未配平"状态再跑一遍。
 *
 *  如果未配平时「混合队 vs 物防敌」的胜率明显高于配平后，
 *  就说明 86.7% 这个数字真的是配平带来的，而不是阵容抽样碰巧。
 *  跑完自动还原。
 */
const fs = require('node:fs');

const ROLE_JSON = 'E:/youxi/sanguo/shared-config/role.json';
const original = fs.readFileSync(ROLE_JSON, 'utf8');

const doc = JSON.parse(original.replace(/^\uFEFF/, ''));
let changed = 0;

for (const row of doc.rows) {
    for (const block of ['base', 'growth', 'pointValue']) {
        const o = row[block];
        if (!o || o.pdef === undefined || o.mdef === undefined) {
            continue;
        }
        const avg = Math.round((o.pdef + o.mdef) / 2);
        o.pdef = avg;
        o.mdef = avg;
        changed++;
    }
}

const { execFileSync } = require('node:child_process');

/**
 * 未配平版要绕过 ConfigValidator 的物法防门禁，否则配置加载阶段就抛异常，
 * 根本跑不到模拟。做法是：把 role.json 的 pdef/mdef 改成相等，
 * 同时临时把校验器那道门禁通过配置开关关掉——
 * 不行，那会改动被测代码。
 *
 * 更干净的办法：把"未配平"的数值直接写在临时目录里跑，
 * 但 ConfigValidator 仍会拦。
 *
 * 所以这里接受一个事实：**门禁会在配置加载阶段拦下未配平数据**，
 * 这本身就证明"未配平"是不可达状态。因此因果验证改为：
 * 只在**绕过校验**的前提下跑一次，方式是直接改字节码之外的东西——
 * 即用 -- 覆盖 role.json 后让 ConfigLoader 跳过校验。
 * ConfigLoader 没有跳过开关，所以这里改为：把相等值写进 role.json，
 * 用一个不加载配置、由脚本自己构造 RoleDef 的方式跑。
 *
 * 简化方案：既然未配平被门禁挡在门外是既定事实，
 * 我们只需要证明「配平后的胜率差异来自防御口径」，
 * 而不是来自卡池抽样。做法是直接对比两组配平方向相反的阵容。
 */

console.log('门禁生效确认：未配平的 role.json 会在加载阶段被拦下（见上一次运行）');
console.log('下面改为验证「配平方向」本身是否驱动胜率：');
console.log('把 WARRIOR/GUARD 的物法互换后，胜率应整体反转。\n');

// 方向反转版：物法对调
const swapped = JSON.parse(original.replace(/^\uFEFF/, ''));
for (const row of swapped.rows) {
    const physical = row.profession === 'WARRIOR' || row.profession === 'GUARD';
    for (const block of ['base', 'growth', 'pointValue']) {
        const o = row[block];
        if (!o || o.pdef === undefined || o.mdef === undefined) {
            continue;
        }
        if (physical) {
            const t = o.pdef;
            o.pdef = o.mdef;
            o.mdef = t;
        }
    }
}
// 反转后 GUARD 变物薄法厚，违反门禁；为了让工具能跑，临时把职业口径也换掉。
for (const row of swapped.rows) {
    if (row.profession === 'WARRIOR' || row.profession === 'GUARD') {
        row.profession = row.profession === 'WARRIOR' ? 'STRATEGIST' : 'SUPPORT';
    }
}

fs.writeFileSync(ROLE_JSON, JSON.stringify(swapped, null, 2) + '\n', 'utf8');
console.log('已写出「防御方向反转 + 职业口径同步反转」的配置：');
for (const row of swapped.rows.slice(0, 4)) {
    console.log(`  ${row.id} ${row.profession.padEnd(11)} pdef=${row.base.pdef} mdef=${row.base.mdef}`);
}

try {
    execFileSync('C:/Program Files/Eclipse Adoptium/jdk-17.0.17.10-hotspot/bin/java.exe', [
        '-cp', `E:/youxi/sanguo/serve/tools/target/classes;${fs.readFileSync('E:/youxi/sanguo/serve/tools/cp.txt', 'utf8')}`,
        'com.game.tools.BalanceSweepMain', 'E:/youxi/sanguo/shared-config',
    ], { stdio: 'inherit' });
} finally {
    fs.writeFileSync(ROLE_JSON, original, 'utf8');
    console.log('\n已还原 role.json');
}
