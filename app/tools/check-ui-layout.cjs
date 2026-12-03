// 布局静态门禁（R-06）：只管能机械判定的部分，不能替代真机截图。
//
// 检查三件事：
//   1. 按钮的最小触控目标 88×44（U-05）——button(parent, text, w, h, ...) 的 w/h；
//   2. 玩家可见文字的最小字号（U-03）——label / labelLeft / labelRight 的 size 参数；
//   3. 页面内固定位置是否越出 750×1334 安全区（U-01/U-02）——label/button 的 x/y 落在画布外。
//
// 有意不做的：文字发虚、复杂重叠、真实对比度、动态节点位置。这些只能靠 L1/L2 截图验收。
//
// 已知豁免（集中登记，避免把注释塞进业务代码）：见下方 EXEMPT_BUTTONS。
// 每一项必须写明「为什么在真机上仍然可点」，阶段 F 真机回归逐条复核；
// 真机出现误点就从豁免表移除并调大，不允许放宽全局规则。
const fs = require('fs');
const path = require('path');

const project = path.resolve(__dirname, '..');
const roots = [path.join(project, 'assets/scripts/ui'), path.join(project, 'assets/scripts/standalone/ui')];
const EXEMPT = /\/\*\s*layout-exempt:/;
const MIN_TOUCH_W = 88;
const MIN_TOUCH_H = 44;
const MIN_FONT = 17;
const DESIGN_W = 750;
const DESIGN_H = 1334;

/**
 * 卡内紧凑按钮豁免：宽或高未达 88×44，但处于独占的一行/一格，不与其它可点区域相邻。
 * 结构变化时必须同步复核，不能再当成"一直合法"。
 */
const EXEMPT_BUTTONS = [
    { file: 'CityView.ts', text: '切换编队', reason: '队伍卡右上角独占位置，相邻为静态文字' },
    { file: 'CityView.ts', text: '出征', reason: '队伍卡右下角独占位置，与切换编队分列两端' },
    { file: 'FormationView.ts', text: '详情', reason: '六格编队卡每格独占一行，不与相邻格按钮接触' },
    { file: 'FormationView.ts', text: '换人', reason: '六格编队卡每格独占一行，与详情分列两端' },
    { file: 'FormationView.ts', text: '选交换位', reason: '换人按钮的临时态，位置尺寸不变' },
    { file: 'FormationView.ts', text: '上阵', reason: '空位卡独占一行' },
    { file: 'HeroDetailView.ts', text: '前往打造', reason: '专属装备卡右下角独占，相邻为静态文字' },
    { file: 'HeroDetailView.ts', text: '已拥有', reason: '同上，禁用态仍保留同一触控区' },
    { file: 'HeroDetailView.ts', text: '卸下', reason: '装备卡内独占右侧，左侧为装备详情' },
    { file: 'ManorView.ts', text: '−', reason: '工人分配微调按钮，左右与 + 号保持防误触间距' },
    { file: 'ManorView.ts', text: '+', reason: '工人分配微调按钮，左右与 − 号保持防误触间距' },
    { file: 'QuestsView.ts', text: '领奖', reason: '任务卡右侧独占列' },
    { file: 'QuestsView.ts', text: '已领取', reason: '同上，禁用态' },
    { file: 'QuestsView.ts', text: '完成', reason: '同上，只读态' },
    { file: 'QuestsView.ts', text: '未完成', reason: '同上，只读态' },
    { file: 'TacticsView.ts', text: '只治疗：开', reason: '战术卡内独占行' },
    { file: 'TacticsView.ts', text: '只治疗：关', reason: '战术卡内独占行' },
    { file: 'TowerView.ts', text: '扫荡', reason: '楼层卡右侧独占位置' },
    { file: 'WarehouseView.ts', text: '详情', reason: '装备卡右侧独占位置' },
    { file: 'WorkshopView.ts', text: '✓ 已选', reason: '分解勾选按钮，装备卡操作区独占' },
    { file: 'WorkshopView.ts', text: '□ 分解', reason: '分解勾选按钮，装备卡操作区独占' },
    { file: 'WorkshopView.ts', text: '保护', reason: '同上，禁用态' },
];

function walk(dir, out = []) {
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, out);
        else if (entry.name.endsWith('.ts')) out.push(full);
    }
    return out;
}

/** 展开一次函数调用的顶层实参，保留模板字符串但忽略嵌套逗号。 */
function parseArgs(source, openIndex) {
    let depth = 0;
    let quote = null;
    const args = [];
    let current = '';
    for (let i = openIndex; i < source.length; i += 1) {
        const ch = source[i];
        if (quote) {
            current += ch;
            if (ch === '\\') { current += source[i + 1] ?? ''; i += 1; continue; }
            if (ch === quote) quote = null;
            continue;
        }
        if (ch === '"' || ch === "'" || ch === '`') { quote = ch; current += ch; continue; }
        if (ch === '(' || ch === '[' || ch === '{') { depth += 1; if (depth > 1) current += ch; continue; }
        if (ch === ')' || ch === ']' || ch === '}') {
            depth -= 1;
            if (depth === 0) { args.push(current); return args; }
            current += ch;
            continue;
        }
        if (ch === ',' && depth === 1) { args.push(current); current = ''; continue; }
        current += ch;
    }
    return args;
}

function numeric(value) {
    const trimmed = (value ?? '').trim();
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
    return null;
}

const violations = [];
const exempts = [];
for (const file of roots.flatMap((dir) => walk(dir))) {
    const source = fs.readFileSync(file, 'utf8');
    const rel = path.relative(project, file);
    const base = path.basename(file);
    const report = (index, message) => {
        const line = source.slice(0, index).split(/\r?\n/).length;
        const where = `${rel}:${line}`;
        const sourceLine = source.split(/\r?\n/)[line - 1] ?? '';
        const exempt = EXEMPT.test(sourceLine) || EXEMPT.test(source.slice(Math.max(0, index - 100), index));
        const text = exempt ? exempts : violations;
        text.push(`${where}  ${message}`);
    };

    /** 按按钮文案匹配集中豁免表（动态文案先转成一个代表值）。 */
    const isExemptButton = (textArg) => {
        const raw = (textArg ?? '').replace(/^['"`]|['"`]$/g, '');
        return EXEMPT_BUTTONS.some((item) => item.file === base && raw.includes(item.text));
    };

    const buttonRe = /(^|[^\w.])button\s*\(/gm;
    let match;
    while ((match = buttonRe.exec(source)) !== null) {
        const args = parseArgs(source, source.indexOf('(', match.index));
        const width = numeric(args[2]);
        const height = numeric(args[3]);
        if (width !== null && height !== null && (width < MIN_TOUCH_W || height < MIN_TOUCH_H)
            && !isExemptButton(args[1])) {
            report(match.index, `按钮 ${width}×${height} 小于 ${MIN_TOUCH_W}×${MIN_TOUCH_H}`);
        }
        const x = numeric(args[4]);
        const y = numeric(args[5]);
        if (width !== null && x !== null && Math.abs(x) + width / 2 > DESIGN_W / 2 + 2) {
            report(match.index, `按钮横向越出 750 设计宽：x=${x}, w=${width}`);
        }
        if (height !== null && y !== null && Math.abs(y) + height / 2 > DESIGN_H / 2 + 2) {
            report(match.index, `按钮纵向越出 1334 设计高：y=${y}, h=${height}`);
        }
    }

    const labelRe = /(^|[^\w.])(label|labelLeft|labelRight)\s*\(/gm;
    while ((match = labelRe.exec(source)) !== null) {
        const args = parseArgs(source, source.indexOf('(', match.index));
        const sizeIndex = match[2] === 'label' ? 2 : 3;
        const size = numeric(args[sizeIndex]);
        if (size !== null && size < MIN_FONT && !/slice\(0,\s*1\)/.test(args[1] ?? '')) {
            report(match.index, `字号 ${size} 小于 ${MIN_FONT}`);
        }
    }
}

if (violations.length > 0) {
    console.error(`布局门禁未通过：${violations.length} 处`);
    for (const item of violations) console.error(`  ${item}`);
    console.error('修法：调整尺寸/字号，或在源码行写 /* layout-exempt: 原因 */ 并说明为何真机可点。');
    process.exit(1);
}

console.log(`布局门禁通过（触控目标/字号/固定位置静态检查；${exempts.length} 处显式豁免）`);
for (const item of exempts) console.log(`  [豁免] ${item}`);
