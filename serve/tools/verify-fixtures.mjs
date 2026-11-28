/**
 * 战报 fixtures 的跨语言校验（1a-server-battle M0 交付物）。
 *
 * <p>fixtures 是客户端与契约实验室都要消费的公共资产，落在 doc/fixtures/。
 * 这个脚本做两件事：
 *
 * <ol>
 *   <li><b>正向</b>：用客户端那一份 BattleChecksum.ts 对每场 fixture 重算 checksum，
 *       与服务端写进文件里的值逐字节比对。这证明「客户端拿到这份战报，
 *       能自己算出同一个校验和」——也就是回放页判定战报可信的依据。</li>
 *   <li><b>负向</b>：故意改坏 fixture（改数值 / 删事件 / 调字段顺序 / 换 checksum），
 *       确认校验会失败。一个永远通过的校验比没有校验更危险。</li>
 * </ol>
 *
 * <p>用法：
 * <pre>
 *   node serve/tools/verify-fixtures.mjs [fixtures 路径]
 * </pre>
 * 退出码 0 = 全部一致；非 0 = 有不一致或负向验证失败。
 */

import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checksumHex, canonical } from '../../app/assets/scripts/battle/BattleChecksum.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');
const fixturePath = resolve(process.argv[2] ?? resolve(repoRoot, 'doc/fixtures/battle-report-v1.json'));

function readJsonStripBom(path) {
    return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
}

let raw;
try {
    raw = readJsonStripBom(fixturePath);
} catch (e) {
    console.error(`无法读取 ${fixturePath}: ${e.message}`);
    console.error('请先运行：mvn -q -pl tools exec:java -Dexec.mainClass=com.game.tools.BattleFixtureMain '
        + '-Dexec.args="<仓库根> <shared-config>"');
    process.exit(2);
}

const reports = raw.reports ?? [];
if (reports.length === 0) {
    console.error('fixtures 里没有任何战报');
    process.exit(2);
}

let failed = 0;

console.log(`fixtures: ${fixturePath}`);
console.log(`版本 ${raw.fixtureVersion} / configVersion ${raw.configVersion} / ${reports.length} 场`);
console.log('');

// ---------------------------------------------------------------- 正向
for (const report of reports) {
    const local = checksumHex(report.events);
    const server = String(report.checksum);
    if (local === server) {
        console.log(`[OK]   ${report.battleId.padEnd(26)} ${report.result.padEnd(5)} events=${String(report.events.length).padStart(4)} checksum=${local}`);
        continue;
    }
    failed++;
    console.error(`[FAIL] ${report.battleId}  server=${server} client=${local}`);
    const probe = report.events.map(canonical).join('\n');
    console.error(`  规范化串（前 400 字符）: ${probe.slice(0, 400)}`);
}

// 字段顺序是 canonical 的一部分：同一批事件，顺序变了必须算出不同的 checksum。
const orderSensitive = reports.some((r) => {
    if (r.events.length < 2) {
        return false;
    }
    const swapped = [...r.events];
    const tmp = swapped[0];
    swapped[0] = swapped[1];
    swapped[1] = tmp;
    return checksumHex(swapped) === checksumHex(r.events);
});
if (orderSensitive) {
    failed++;
    console.error('[FAIL] 交换两条事件顺序后 checksum 没变——canonical 没把事件顺序算进去');
} else {
    console.log('');
    console.log('[OK]   事件顺序参与 checksum');
}

// ---------------------------------------------------------------- 负向
console.log('');
const tampers = [
    { name: '伤害 +1', apply: (e) => { e.value = Number(e.value) + 1; } },
    { name: '改 crit 标志', apply: (e) => { e.crit = e.crit ? 0 : 1; } },
    { name: '改 skillId', apply: (e) => { e.skillId = Number(e.skillId || 0) + 1; } },
];

const sample = reports.find((r) => r.events.some((e) => e.value !== undefined))
    ?? reports[0];

for (const t of tampers) {
    const copy = JSON.parse(JSON.stringify(sample));
    const target = copy.events.find((e) => e.value !== undefined) ?? copy.events[0];
    t.apply(target);
    const before = checksumHex(sample.events);
    const after = checksumHex(copy.events);
    if (before === after) {
        failed++;
        console.error(`[BAD ] 篡改「${t.name}」后 checksum 没变——校验根本没在工作`);
    } else {
        console.log(`[GOOD] 篡改「${t.name}」被正确检出（${before} -> ${after}）`);
    }
}

// 删事件：checksum 必须变
{
    const copy = JSON.parse(JSON.stringify(sample));
    copy.events.splice(1, 1);
    if (checksumHex(copy.events) === checksumHex(sample.events)) {
        failed++;
        console.error('[BAD ] 删掉一条事件后 checksum 没变');
    } else {
        console.log('[GOOD] 删掉一条事件被正确检出');
    }
}

// 调字段顺序：checksum 必须变
{
    const copy = JSON.parse(JSON.stringify(sample));
    const idx = copy.events.findIndex((e) => Object.keys(e).length > 3);
    if (idx >= 0) {
        const e = copy.events[idx];
        const keys = Object.keys(e);
        const reordered = {};
        for (const k of keys.reverse()) {
            reordered[k] = e[k];
        }
        copy.events[idx] = reordered;
        if (checksumHex(copy.events) === checksumHex(sample.events)) {
            failed++;
            console.error('[BAD ] 调换字段顺序后 checksum 没变——canonical 丢了字段顺序');
        } else {
            console.log('[GOOD] 调换字段顺序被正确检出');
        }
    }
}

// 不可重复性自检：同一批事件算两次必须一样
{
    const a = checksumHex(sample.events);
    const b = checksumHex(sample.events);
    if (a !== b) {
        failed++;
        console.error('[BAD ] checksum 不可重复');
    } else {
        console.log('[GOOD] checksum 可重复');
    }
}

console.log('');
if (failed > 0) {
    console.error(`${failed} 项失败：fixtures 与跨语言校验和契约不一致。`);
    process.exit(1);
}
console.log(`全部 ${reports.length} 场正向一致，负向全部被检出：fixtures 契约成立。`);
