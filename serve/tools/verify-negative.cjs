/**
 * 对拍脚本的负向验证：故意改坏一份战报，确认 verify-checksum.mjs 真的会 FAIL。
 *
 * 一个永远通过的校验脚本比没有校验更危险——它会让人以为契约成立。
 * 所以每次改 BattleChecksum.ts / Checksum.java 之后，都要先跑这个反向测试。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checksumHex } from '../../app/assets/scripts/battle/BattleChecksum.ts';

const here = dirname(fileURLToPath(import.meta.url));
const src = resolve(here, 'build/battle-report.json');
const tmp = resolve(here, 'build/battle-report.tampered.json');

const report = JSON.parse(readFileSync(src, 'utf8').replace(/^\uFEFF/, ''));

/** 三种篡改各打一处，验证脚本不是只对某一种差异敏感。 */
const tampers = [
    { name: '伤害 +1', apply: (r) => { r.reports[0].events[3].value += 1; } },
    { name: '删掉一条事件', apply: (r) => { r.reports[0].events.splice(5, 1); } },
    { name: '改字段顺序', apply: (r) => {
        const e = r.reports[0].events[4];
        const keys = Object.keys(e).reverse();
        const copy = {};
        for (const k of keys) { copy[k] = e[k]; }
        r.reports[0].events[4] = copy;
    } },
];

let broken = 0;
for (const t of tampers) {
    const copy = JSON.parse(JSON.stringify(report));
    t.apply(copy);
    writeFileSync(tmp, JSON.stringify(copy, null, 2), 'utf8');

    let passed = false;
    try {
        execFileSync(process.execPath, [resolve(here, 'verify-checksum.mjs'), tmp],
            { stdio: 'pipe' });
        passed = true;
    } catch {
        passed = false;
    }
    if (passed) {
        broken++;
        console.error(`[BAD ] 篡改「${t.name}」后脚本仍然通过——校验根本没在工作`);
    } else {
        console.log(`[GOOD] 篡改「${t.name}」被正确检出`);
    }
}

// 未篡改的原始文件必须仍然通过，否则说明脚本本身坏了。
let ok = true;
try {
    execFileSync(process.execPath, [resolve(here, 'verify-checksum.mjs'), src], { stdio: 'pipe' });
} catch {
    ok = false;
}
console.log(ok ? '[GOOD] 原始战报仍然通过' : '[BAD ] 原始战报竟然不通过');
if (!ok) { broken++; }

// 附一条自检：本地 checksum 对同一份事件必须可重复
const ev = report.reports[0].events;
console.log(checksumHex(ev) === checksumHex(ev) ? '[GOOD] checksum 可重复' : '[BAD ] checksum 不可重复');

if (broken > 0) {
    console.error(`\n${broken} 项负向验证失败：校验链路不可信。`);
    process.exit(1);
}
console.log('\n全部负向验证通过：脚本确实在拦，不是空跑。');
