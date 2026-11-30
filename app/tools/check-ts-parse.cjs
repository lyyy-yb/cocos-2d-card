// 语法解析门禁：对 app/assets/**/*.ts 全量 parse，任何解析诊断都算失败。
//
// 背景（波 5 事故）：vitest/esbuild 不做全量解析——「尾部孤立花括号」这种语法错误
// 单测全绿、整包黑屏。本门禁只管语法（parse 诊断零容忍），不做类型检查：
// assets 在编辑器 tsconfig 下本来就有一批历史类型噪音（App.ts 的 UIBase、lib es2015
// 缺 flatMap 等），类型问题走 IDE 或 `tsc -p tsconfig.check.json` 人工比对。
//
// 用 Cocos Creator 自带的 TypeScript（与 check-ts.cjs 同源，本机不必另装）。
// COCOS_CREATOR 环境变量可指向别的安装目录。
const fs = require('fs');
const path = require('path');

const creator = process.env.COCOS_CREATOR || 'C:/ProgramData/cocos/editors/Creator/3.8.8';
const ts = require(path.join(creator, 'resources/app.asar.unpacked/node_modules/typescript/lib/typescript.js'));
if (!ts || typeof ts.createSourceFile !== 'function') {
    console.error(`找不到 TypeScript：${creator}（设置 COCOS_CREATOR 指向 Cocos Creator 安装目录）`);
    process.exit(2);
}

const project = path.resolve(__dirname, '..');
const rootDir = path.join(project, 'assets', 'scripts');

function walk(dir, out) {
    for (const name of fs.readdirSync(dir)) {
        const p = path.join(dir, name);
        if (fs.statSync(p).isDirectory()) {
            walk(p, out);
        } else if (name.endsWith('.ts')) {
            out.push(p);
        }
    }
    return out;
}

const files = walk(rootDir, []);
let bad = 0;
for (const file of files) {
    const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    // parseDiagnostics 是内部属性，但是 parse 诊断的唯一入口：
    // sf.getDiagnostics() 只报语义缺失（如找不到 'cc'），parse 错误反而不在其中。
    const diags = sf.parseDiagnostics;
    if (diags.length > 0) {
        bad += diags.length;
        const { line, character } = sf.getLineAndCharacterOfPosition(diags[0].start);
        console.error(`${file}:${line + 1}:${character + 1} ${
            ts.flattenDiagnosticMessageText(diags[0].messageText, ' ')}`);
    }
}
console.log(`[check-ts-parse] ${files.length} 个文件，${bad} 条解析诊断`);
process.exit(bad > 0 ? 1 : 0);
