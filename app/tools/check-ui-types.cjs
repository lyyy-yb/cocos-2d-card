// 客户端（表现层）类型门禁：对 import 'cc' 的 UI 层跑 tsc --noEmit。
//
// 为什么要补这道门禁：项目自己的注释写着「客户端的类型正确性一直没有门禁」。
// 之前只有 standalone/contract|domain|save|data（纯 TS）被检查，
// 页面层一旦写出 `Cannot find name 'session'`、`const` 用在声明之前这类问题，
// Creator 构建不报错、vitest 也不测，只能等真机崩。补上之后这些错在提交前就暴露。
//
// 实际抓到过的真问题（都不是类型洁癖）：
// - BattleView 结算时用了后面才声明的 const win → 每次战斗结束必崩；
// - BattleView 治疗飘字挂在音效的 else-if 链尾 → 治疗飘字永远不出现；
// - ExpeditionView 长按快捷寻路引用了作用域外的 session → 长按必崩；
// - UISkin 用 Cocos 2.x 的 sf.border 写九宫格 → 3.8 上静默失效；
// - audio.ts 用 2.x 的 isPlaying → 切后台/恢复的静音逻辑失灵。
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const creator = process.env.COCOS_CREATOR || 'C:/ProgramData/cocos/editors/Creator/3.8.8';
const tsc = path.join(creator, 'resources/app.asar.unpacked/node_modules/typescript/bin/tsc');
const ccDts = path.join(creator, 'resources/resources/3d/engine/bin/.declarations/cc.d.ts');
const project = path.resolve(__dirname, '..');

if (!fs.existsSync(tsc)) {
    console.error(`找不到 tsc：${creator}（设置 COCOS_CREATOR 指向 Cocos Creator 安装目录）`);
    process.exit(2);
}
if (!fs.existsSync(ccDts)) {
    console.error(`找不到引擎声明：${ccDts}`);
    process.exit(2);
}

// cc.d.ts 的路径随安装目录变，所以配置文件在运行时生成，不进版本库。
const configPath = path.join(project, 'tsconfig.uicheck.json');
const config = {
    compilerOptions: {
        target: 'ES2020',
        lib: ['ES2020', 'DOM'],
        module: 'ES2015',
        moduleResolution: 'bundler',
        strict: true,
        noImplicitAny: true,
        strictNullChecks: true,
        noImplicitReturns: true,
        noFallthroughCasesInSwitch: true,
        forceConsistentCasingInFileNames: true,
        experimentalDecorators: true,
        isolatedModules: true,
        esModuleInterop: true,
        skipLibCheck: true,
        noEmit: true,
        types: [],
    },
    files: [ccDts.replace(/\\/g, '/')],
    include: [
        'assets/scripts/ui/**/*.ts',
        'assets/scripts/standalone/ui/**/*.ts',
        'assets/scripts/core/**/*.ts',
        'assets/scripts/reddot/**/*.ts',
    ],
};
fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
try {
    execFileSync(process.execPath, [tsc, '-p', configPath, '--noEmit'], { stdio: 'inherit' });
    console.log('类型门禁通过（客户端 UI 层：assets/scripts/ui|standalone/ui|core|reddot）');
} catch (e) {
    process.exit(1);
} finally {
    fs.rmSync(configPath, { force: true });
}
