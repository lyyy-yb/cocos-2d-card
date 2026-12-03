// 玩家可见文案门禁：内部键不得直接上屏（U-09 / U-16 / U-22 / F-13）。
//
// 为什么要有这道门禁：F-13 那次整改里，`TavernView` / `HeroDetailView` / `components`
// 把 `classId`、`quality` 这类内部键直接拼进了玩家看得到的文字，真机截图上就是
// “ranger”“品质 3”。人眼通读 20 多个页面很容易漏，这里用规则卡死。
//
// 判定方式：只看「玩家可见文本」的构造点——label / labelLeft / labelRight / button /
// chip 的文本参数与 toast 的消息参数。在这些参数里找模板字符串的插值表达式：
//   - 命中敏感字段（classId / quality / aptitudeTier / slot / camp / status / heroId / blueprintId …），
//   - 且该表达式没有走转换函数（xxxName( / xxxNameOf( / term(），
//   - 且表达式里没有中文字面量（像 `branch.slot === 'front' ? '前排' : '后排'` 这种自带中文的判断），
// 就判定为「内部键上屏」并报错。
//
// 节点名、埋点、内部比较不在检查范围：只有真正给玩家看的文字才算。
const fs = require('fs');
const path = require('path');

const project = path.resolve(__dirname, '..');
const roots = [
    path.join(project, 'assets/scripts/ui'),
    path.join(project, 'assets/scripts/standalone/ui'),
];

// 内部字段：这些值是稳定 ID，出现在玩家可见文本里就是 bug。
const SENSITIVE = [
    'classId', 'quality', 'aptitudeTier', 'heroId', 'blueprintId',
    'itemUid', 'slot', 'camp', 'status',
];
// 允许的中文转换函数：走这些函数说明已经翻成中文了。
const MAPPER = /(Name|NameOf|term|qualityName|slotName|className|campName|aptitudeName|statusName)\s*\(/;
const CJK = /[\u4e00-\u9fa5]/;
// 文本构造点：函数名 → 文本参数下标（0 基）。
const TEXT_CALLS = {
    label: 1, labelLeft: 1, labelRight: 1, button: 1, chip: 1, toast: 0,
};

function walk(dir, out) {
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, out);
        else if (entry.name.endsWith('.ts')) out.push(full);
    }
    return out;
}

/** 解析一次调用的参数列表（括号配对 + 顶层逗号切分）。 */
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
        if (ch === '(' || ch === '[' || ch === '{') { depth += 1; if (depth === 1) continue; current += ch; continue; }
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

/** 取出一段源码里的模板字符串插值表达式（只看 ${...} 内部）。 */
function interpolations(source) {
    const result = [];
    for (let i = 0; i < source.length; i += 1) {
        if (source[i] !== '`') continue;
        let j = i + 1;
        let depth = 0;
        let expr = '';
        while (j < source.length) {
            const ch = source[j];
            if (ch === '\\') { j += 2; continue; }
            if (ch === '{' && depth === 0) {
                depth = 1; j += 1; expr = '';
                while (j < source.length && depth > 0) {
                    if (source[j] === '{') depth += 1;
                    else if (source[j] === '}') {
                        depth -= 1;
                        if (depth === 0) break;
                    }
                    expr += source[j];
                    j += 1;
                }
                result.push(expr);
                i = j;
                break;
            }
            if (ch === '`') break;
            j += 1;
        }
    }
    return result;
}

const violations = [];
for (const file of roots.flatMap((dir) => walk(dir, []))) {
    const source = fs.readFileSync(file, 'utf8');
    for (const [name, textIndex] of Object.entries(TEXT_CALLS)) {
        const re = new RegExp(`(^|[^\\w.])${name}\\s*\\(`, 'g');
        let match;
        while ((match = re.exec(source)) !== null) {
            const openIndex = match.index + match[0].length - 1;
            const args = parseArgs(source, openIndex);
            const textArg = args[textIndex];
            if (!textArg || !textArg.includes('`')) continue;
            const lineNo = source.slice(0, openIndex).split(/\r?\n/).length;
            for (const expr of interpolations(textArg)) {
                if (CJK.test(expr)) continue;
                if (MAPPER.test(expr)) continue;
                const hit = SENSITIVE.find((field) => new RegExp(`\\b${field}\\b`).test(expr));
                if (!hit) continue;
                violations.push({
                    file: path.relative(project, file),
                    line: lineNo,
                    field: hit,
                    text: textArg.trim().replace(/\s+/g, ' '),
                });
            }
        }
    }
}

if (violations.length > 0) {
    console.error(`文案门禁未通过：${violations.length} 处内部键可能直接上屏`);
    for (const v of violations) {
        console.error(`  ${v.file}:${v.line}  [${v.field}]  ${v.text}`);
    }
    console.error('修法：用中文转换函数（slotName / equipmentQualityName / classNameOf / campName …）或加中文字面量说明。');
    process.exit(1);
}

console.log('文案门禁通过（UI 层无内部键直出）');
