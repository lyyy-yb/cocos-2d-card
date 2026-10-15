/** 定位并修掉源码里的 U+FFFD 替换字符。
 *
 *  这些字符是之前用 PowerShell 批量改文件时编码处理不当留下的：
 *  编译能过、逻辑不受影响，但注释变成乱码，以后没人敢动那几行。
 */
const fs = require('node:fs');

const files = process.argv.slice(2);
for (const f of files) {
    const buf = fs.readFileSync(f);
    const text = buf.toString('utf8');
    if (!text.includes('\uFFFD')) {
        console.log(`[skip] ${f}`);
        continue;
    }
    const lines = text.split(/\r?\n/);
    lines.forEach((line, i) => {
        if (line.includes('\uFFFD')) {
            console.log(`${f}:${i + 1}`);
            console.log(`  ${line}`);
        }
    });
}
