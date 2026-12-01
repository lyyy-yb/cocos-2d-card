// 单机线类型门禁：对不依赖 Cocos 的纯 TypeScript 跑 tsc --noEmit（tsconfig.standalone.json）。
//
// 背景：Creator 构建不查类型也不查语法，vitest 只转译被测文件——客户端的类型正确性一直没有门禁。
// standalone/contract|domain|save|data 不 import 'cc'，所以不需要编辑器生成的 cc 声明，clone 与 CI 里都能跑。
// 用 Cocos Creator 自带的 TypeScript（与 check-ts.cjs 同源，本机不必另装）。
// COCOS_CREATOR 环境变量可指向别的安装目录。
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const creator = process.env.COCOS_CREATOR || 'C:/ProgramData/cocos/editors/Creator/3.8.8';
const tsc = path.join(creator, 'resources/app.asar.unpacked/node_modules/typescript/bin/tsc');
const project = path.resolve(__dirname, '..');
if (!fs.existsSync(tsc)) {
    console.error(`找不到 tsc：${creator}（设置 COCOS_CREATOR 指向 Cocos Creator 安装目录）`);
    process.exit(2);
}
try {
    execFileSync(process.execPath, [tsc, '-p', path.join(project, 'tsconfig.standalone.json'), '--noEmit'], { stdio: 'inherit' });
    console.log('类型门禁通过（standalone/contract|domain|save|data：tsc --noEmit 0 错）');
} catch (e) {
    process.exit(1);
}
