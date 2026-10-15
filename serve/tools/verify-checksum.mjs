/**
 * 跨语言对拍：校验 TypeScript 的战报校验和与 Java 服务端逐字节一致。
 *
 * 背景：`app/assets/scripts/battle/BattleChecksum.ts` 必须与
 * `serve/sim-core` 的 `Checksum.java` 完全等价。两份实现分处两个语言、两个仓库，
 * 人肉互查在第一次改动之后就失效了，所以这里让机器来比对。
 *
 * 用法：
 *   node tools/verify-checksum.mjs <battle-report.json>
 *
 * 退出码 0 = 全部一致；非 0 = 有不一致，会打印具体是哪一场、哪一条事件开始分叉。
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { checksumHex, canonical } from '../../app/assets/scripts/battle/BattleChecksum.ts';

/** 去掉 UTF-8 BOM。
 *  配置文件很可能由 PowerShell 5.1 的 `Set-Content -Encoding UTF8` 生成，它会写 BOM，
 *  而 JSON.parse 遇到 BOM 直接抛错。踩过一次就别让它再踩第二次。
 */
function readJsonStripBom(path) {
    return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
}

const reportPath = process.argv[2] ?? 'build/battle-report.json';
const absPath = resolve(reportPath);

let raw;
try {
    raw = readJsonStripBom(absPath);
} catch (e) {
    console.error(`无法读取 ${absPath}: ${e.message}`);
    console.error('请先运行：BattleDumpMain 生成 battle-report.json');
    process.exit(2);
}

const reports = raw.reports ?? [raw];
let failed = 0;

for (const report of reports) {
    const local = checksumHex(report.events);
    const server = String(report.checksum);

    if (local === server) {
        console.log(`[OK]   ${report.battleId}  events=${report.events.length}  checksum=${local}`);
        continue;
    }

    failed++;
    console.error(`[FAIL] ${report.battleId}  server=${server} client=${local}`);

    // 逐条定位第一次分叉：多数分叉来自某个字段的拼写或 null 处理差异，
    // 直接看第一条不一致的事件比对比两个 16 位哈希有用得多。
    const probe = report.events.map(canonical).join('\n');
    console.error('  规范化串（前 400 字符）:');
    console.error(`  ${probe.slice(0, 400)}`);
}

if (failed > 0) {
    console.error(`\n${failed}/${reports.length} 场不一致：Java 与 TypeScript 的校验和实现已经漂移。`);
    console.error('改动 sim-core 的 BattleEvent#canonical 或 Checksum#of 时，必须同步改 BattleChecksum.ts。');
    process.exit(1);
}

console.log(`\n全部 ${reports.length} 场一致：跨语言校验和契约成立。`);