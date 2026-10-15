// TypeScript 编译门禁：用 Cocos Creator 自带的 tsc 跑 --noEmit（本机不必另装 TypeScript）。
//
// 需要先用编辑器打开过一次工程：tsconfig 继承的 temp/tsconfig.cocos.json 与 cc 的类型声明
// 都是编辑器生成的。COCOS_CREATOR 环境变量可指向别的安装目录。
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const creator = process.env.COCOS_CREATOR || 'C:/ProgramData/cocos/editors/Creator/3.8.8';
const tsc = path.join(creator, 'resources/app.asar.unpacked/node_modules/typescript/bin/tsc');
const project = path.resolve(__dirname, '..');
if (!fs.existsSync(tsc)) {
    console.error(`找不到 tsc：${tsc}（设置 COCOS_CREATOR 指向 Cocos Creator 安装目录）`);
    process.exit(2);
}
if (!fs.existsSync(path.join(project, 'temp/tsconfig.cocos.json'))) {
    console.error('缺少 temp/tsconfig.cocos.json：先用 Cocos Creator 打开一次工程');
    process.exit(2);
}
try {
    execFileSync(process.execPath, [tsc, '-p', project, '--noEmit'], { stdio: 'inherit' });
    console.log('tsc --noEmit 通过');
} catch (e) {
    process.exit(1);
}
