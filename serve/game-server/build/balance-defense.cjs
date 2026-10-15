/**
 * 物防/法防配平（数值守恒版）。
 *
 * 口径（2026-10-14 拍板）：
 *   · 方向 = 防自己擅长的：WARRIOR/GUARD 物厚法薄，STRATEGIST/SUPPORT 反之
 *   · 总量守恒：pdef + mdef 前后完全相等，只在两者之间搬运
 *   · 偏置强度 = 15%（SKILL 不是拍脑袋，是下面 spread() 里写死的常量）
 *
 * 为什么守总量：配平改的是「短板在哪」，不是「单体多强」。
 * 总量一变，单张卡的强度就变了，关卡卡墙可能被意外打通——
 * 而卡墙是按已验证过的数值设计的，动它要重新压测。
 *
 * 一次性脚本：跑完 role.json 已改好，本脚本留在 build/ 里作为改动依据。
 *   node build/balance-defense.cjs
 */
const fs = require('node:fs');

const ROLE_JSON = 'E:/youxi/sanguo/shared-config/role.json';

/** 物法偏置百分比：正值 = 物防更高，负值 = 法防更高。 */
const SPREAD_PCT = {
    GUARD: 15,
    WARRIOR: 15,
    STRATEGIST: -15,
    SUPPORT: -15,
};

/**
 * 把 total 拆成 (物, 法) 两条。
 *
 * 用「守总量 + 取整补偿」而不是各自四舍五入：
 *   pdef = round(total × (1 + spread) / 2)
 *   mdef = total − pdef          ← 减出来的，不是算出来的
 * 这样 pdef + mdef 恒等于 total，一个数都不会漂。
 * 两条防御必须互为补数：分别取整会让总和偶尔差 1，
 * 而 1 点防御会让 checksum 变，跨语言对拍对不上。
 */
function split(total, spreadPct) {
    const pdef = Math.round((total * (1 + spreadPct / 100)) / 2);
    return { pdef, mdef: total - pdef };
}

function rebalance(pdef, mdef, spreadPct) {
    const total = pdef + mdef;
    const r = split(total, spreadPct);
    return { pdef: r.pdef, mdef: r.mdef, totalBefore: total, totalAfter: r.pdef + r.mdef };
}

const raw = fs.readFileSync(ROLE_JSON, 'utf8').replace(/^\uFEFF/, '');
const doc = JSON.parse(raw);

const report = [];
let touched = 0;

for (const row of doc.rows) {
    const spread = SPREAD_PCT[row.profession];
    if (spread === undefined) {
        throw new Error(`未知职业 ${row.profession}（id=${row.id}）——`
            + '新增职业必须同时在 SPREAD_PCT 里定口径');
    }

    for (const block of ['base', 'growth', 'pointValue']) {
        const o = row[block];
        if (!o || o.pdef === undefined || o.mdef === undefined) {
            continue;
        }
        const before = o.pdef + o.mdef;
        const r = rebalance(o.pdef, o.mdef, spread);
        o.pdef = r.pdef;
        o.mdef = r.mdef;
        if (r.totalAfter !== before) {
            throw new Error(`总量没守住：id=${row.id} ${block} ${before} → ${r.totalAfter}`);
        }
        report.push(`${row.id} ${row.profession.padEnd(11)} ${block.padEnd(11)} `
            + `${r.totalBefore === r.totalAfter ? '总量守恒' : '!!总量变了!!'} `
            + `pdef=${r.pdef} mdef=${r.mdef}`);
        touched++;
    }
}

fs.writeFileSync(ROLE_JSON, JSON.stringify(doc, null, 2) + '\n', 'utf8');
console.log(report.join('\n'));
console.log(`\n共改写 ${touched} 组数值，${doc.rows.length} 张卡`);
