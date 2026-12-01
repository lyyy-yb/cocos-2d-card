// 依赖方向门禁（单机线）：按目录分组检查 import 方向，违规即失败。
//
// 为什么要它：
// - 旧联网栈靠“点名排查”漏过模块（Wave1Api/GrowthApi 没列进清单）；按名字排查不可靠，按规则检查才可靠；
// - 纯 TypeScript 领域层一旦 import 了 'cc' 或第三方包，类型门禁与无头测试就都跑不了；
// - 底层通用模块（core / UI 框架）反过来依赖具体游戏，是这个工程后期最常见的腐化方式。
//
// 分组与允许方向见下方 GROUPS / ALLOWED；改规则先改 doc/contracts/sgcity-seams.md，再改这里。
// 用 Cocos Creator 自带的 TypeScript 解析 import（与 check-ts-parse.cjs 同源）。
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

/** 目录分组。顺序即匹配顺序；rel 是相对 assets/scripts 的路径（正斜杠）。 */
const GROUPS = [
    { name: 'boot', test: (rel) => rel === 'Boot.ts' },
    { name: 'core', test: (rel) => rel.startsWith('core/') },
    { name: 'reddot', test: (rel) => rel.startsWith('reddot/') },
    { name: 'framework', test: (rel) => rel.startsWith('ui/framework/') || rel === 'ui/Ui.ts' || rel.startsWith('ui/widgets/') },
    { name: 'contract', test: (rel) => rel.startsWith('standalone/contract/') },
    { name: 'domain', test: (rel) => rel.startsWith('standalone/domain/') },
    { name: 'save', test: (rel) => rel.startsWith('standalone/save/') },
    { name: 'data', test: (rel) => rel.startsWith('standalone/data/') },
    { name: 'platform', test: (rel) => rel.startsWith('standalone/platform/') },
    { name: 'app', test: (rel) => rel.startsWith('standalone/app/') },
    { name: 'ui', test: (rel) => rel.startsWith('standalone/ui/') },
];

/** 允许的依赖：groups = 可以 import 的分组；cc = 是否允许 import 'cc'。第三方包与 Node 内建模块一律不允许。 */
const ALLOWED = {
    // 接缝：只有类型与极小的纯工具，不依赖任何东西
    contract: { groups: ['contract'], cc: false },
    // 纯 TypeScript 领域层：不 import 'cc'，不读平台，不碰存档实现（存档引擎通过构造注入）
    domain: { groups: ['contract', 'domain'], cc: false },
    save: { groups: ['contract', 'save'], cc: false },
    data: { groups: ['contract', 'data'], cc: false },
    // 平台适配层：业务代码里不许散落 wx.* / sys.*，都收在这里
    platform: { groups: ['contract', 'platform'], cc: true },
    // 通用底层：不认识具体游戏（不得 import standalone/**）
    core: { groups: ['core', 'reddot', 'framework'], cc: true },
    reddot: { groups: ['core', 'reddot', 'framework'], cc: true },
    framework: { groups: ['core', 'reddot', 'framework'], cc: true },
    // 页面：只拿回调，不互相 import，不认识编排器
    ui: { groups: ['core', 'reddot', 'framework', 'contract', 'domain', 'save', 'data', 'platform', 'ui'], cc: true },
    // 编排器：唯一知道全部页面的地方
    app: { groups: ['core', 'reddot', 'framework', 'contract', 'domain', 'save', 'data', 'platform', 'ui', 'app'], cc: true },
    boot: { groups: ['core', 'framework', 'contract', 'domain', 'save', 'data', 'platform', 'ui', 'app'], cc: true },
};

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

function groupOf(rel) {
    const g = GROUPS.find((x) => x.test(rel));
    return g ? g.name : null;
}

/** 相对路径 import → 目标文件相对 rootDir 的路径；解析不到返回 null。 */
function resolveRelative(fromFile, spec) {
    const base = path.resolve(path.dirname(fromFile), spec);
    for (const cand of [base, `${base}.ts`, path.join(base, 'index.ts')]) {
        if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
            return path.relative(rootDir, cand).split(path.sep).join('/');
        }
    }
    return null;
}

/** 取出一个文件里全部模块引用（import / export-from / 动态 import / import() 类型）。 */
function moduleSpecifiers(file) {
    const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const out = [];
    const push = (node, text) => {
        const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
        out.push({ spec: text, line: line + 1 });
    };
    const visit = (node) => {
        if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
            push(node, node.moduleSpecifier.text);
        } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
            && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0])) {
            push(node, node.arguments[0].text);
        } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
            push(node, node.argument.literal.text);
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return out;
}

const files = walk(rootDir, []);
const violations = [];
for (const file of files) {
    const rel = path.relative(rootDir, file).split(path.sep).join('/');
    const group = groupOf(rel);
    if (!group) {
        violations.push(`${rel}: 未登记的目录分组（新目录先在 GROUPS 登记）`);
        continue;
    }
    const rule = ALLOWED[group];
    for (const { spec, line } of moduleSpecifiers(file)) {
        const at = `${rel}:${line}`;
        if (spec === 'cc') {
            if (!rule.cc) {
                violations.push(`${at}: ${group} 不得 import 'cc'（纯 TypeScript 模块）`);
            }
        } else if (spec.startsWith('.') || spec.startsWith('/')) {
            const target = resolveRelative(file, spec);
            if (!target) {
                violations.push(`${at}: 解析不到 '${spec}'`);
                continue;
            }
            const tGroup = groupOf(target);
            if (!tGroup) {
                violations.push(`${at}: 引用了未登记目录 '${spec}' → ${target}`);
            } else if (!rule.groups.includes(tGroup)) {
                violations.push(`${at}: ${group} 不得依赖 ${tGroup}（允许：${rule.groups.join(', ') || '无'}）`);
            }
        } else {
            violations.push(`${at}: 不允许的第三方依赖 '${spec}'（只允许 'cc'）`);
        }
    }
}

if (violations.length > 0) {
    console.error(`依赖方向门禁失败：${files.length} 个文件，${violations.length} 处违规`);
    for (const v of violations) {
        console.error(`  ${v}`);
    }
    process.exit(1);
}
console.log(`依赖方向门禁通过：${files.length} 个文件，0 违规`);
