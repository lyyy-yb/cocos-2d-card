/** 按上下文精确修掉 3 处被写坏的中文字符。 */
const fs = require('node:fs');

const fixes = [
    {
        file: 'E:/youxi/sanguo/app/assets/scripts/net/HttpClient.ts',
        from: '超时后重发同\uFFFD\uFFFD\uFFFD个 rid 是安全的',
        to: '超时后重发同一个 rid 是安全的',
    },
    {
        file: 'E:/youxi/sanguo/serve/sim-core/src/main/java/com/game/sim/BattleTuning.java',
        from: '也能被线上业务按配置驱\uFFFD\uFFFD\uFFFD。',
        to: '也能被线上业务按配置驱动。',
    },
    {
        file: 'E:/youxi/sanguo/serve/sim-core/src/test/java/com/game/sim/DeterminismTest.java',
        from: '返回第一\uFFFD\uFFFD DAMAGE 事件',
        to: '返回第一个 DAMAGE 事件',
    },
];

for (const f of fixes) {
    const text = fs.readFileSync(f.file, 'utf8');
    if (!text.includes(f.from)) {
        console.error(`[MISS] ${f.file}  未匹配到目标片段`);
        process.exitCode = 1;
        continue;
    }
    if (text.includes('\uFFFD')) {
        const rest = text.replace(f.from, f.to);
        if (rest.includes('\uFFFD')) {
            console.error(`[PART] ${f.file}  仍有其它损坏字符未处理`);
            process.exitCode = 1;
            continue;
        }
    }
    fs.writeFileSync(f.file, text.replace(f.from, f.to), 'utf8');
    console.log(`[OK] ${f.file}`);
}
