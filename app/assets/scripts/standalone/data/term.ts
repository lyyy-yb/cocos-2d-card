/**
 * zh-CN 枚举显示映射（CA-05 / F-15）。
 *
 * <p>只读显示表：领域状态和战斗存档继续保存稳定 ID，这里不参与任何结算。
 * 职业名继续由 class.json 提供；已有中文的普通文案不迁移，不引入多语言框架。
 */
import type { ValidationError } from './types';

export interface TermTable {
    version: string;
    categories: Record<string, Record<string, string>>;
}

export function getTerm(table: TermTable, category: string, id: string | number): string | undefined {
    return table.categories[category]?.[String(id)];
}

/** 缺映射、重复映射与孤儿键都在加载前拦截，避免把内部键直接送上屏。 */
export function validateTermTable(raw: unknown, knownIds: Record<string, Iterable<string | number>> = {}): {
    ok: boolean; errors: ValidationError[]; table?: TermTable;
} {
    const errors: ValidationError[] = [];
    const obj = raw as Partial<TermTable> | null;
    if (!obj || typeof obj !== 'object' || typeof obj.version !== 'string'
        || !obj.categories || typeof obj.categories !== 'object') {
        return { ok: false, errors: [{ table: 'term', rowId: '-', field: 'root', message: '术语表结构非法' }] };
    }
    const categories: Record<string, Record<string, string>> = {};
    for (const [category, entries] of Object.entries(obj.categories)) {
        if (!entries || typeof entries !== 'object' || Array.isArray(entries)) {
            errors.push({ table: 'term', rowId: category, field: 'entries', message: '分类不是映射表' });
            continue;
        }
        categories[category] = {};
        const seen = new Set<string>();
        for (const [key, value] of Object.entries(entries)) {
            if (typeof value !== 'string' || !value.trim()) {
                errors.push({ table: 'term', rowId: category, field: key, message: '缺少中文名' });
                continue;
            }
            if (seen.has(value)) {
                errors.push({ table: 'term', rowId: category, field: key, message: `重复映射：${value}` });
            }
            seen.add(value);
            categories[category][key] = value;
        }
        const known = knownIds[category];
        if (known) {
            for (const id of known) {
                if (!categories[category][String(id)]) {
                    errors.push({ table: 'term', rowId: category, field: String(id), message: '配置枚举缺中文映射' });
                }
            }
            for (const key of Object.keys(categories[category])) {
                const exists = Array.from(known).some((id) => String(id) === key);
                if (!exists) {
                    errors.push({ table: 'term', rowId: category, field: key, message: '孤儿映射键' });
                }
            }
        }
    }
    return errors.length > 0
        // 校验不通过也把已解析的表带出去：缺一个映射只让该项走内置兜底，
        // 不能因为一条错映射就整张表作废、把全站文案打回内部键。
        ? { ok: false, errors, table: { version: obj.version, categories } }
        : { ok: true, errors, table: { version: obj.version, categories } };
}
