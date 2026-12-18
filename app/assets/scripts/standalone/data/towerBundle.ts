/** 分包只存一份重复键名。展开时保留对象顺序并给各层独立的格子和奖励。 */
export function unpackTowerTable(value: unknown): unknown[] {
    if (Array.isArray(value)) return value;
    const table = value as { towerFormat?: number; fields?: unknown[]; rows?: unknown[] } | null;
    if (table?.towerFormat !== 1 || !Array.isArray(table.fields) || !Array.isArray(table.rows) || !table.rows.length) {
        throw new Error('无法识别试炼塔配置包');
    }
    const fields = table.fields.map((names): string[] => {
        if (!Array.isArray(names) || names.some(k => typeof k !== 'string' || k === '__proto__')
            || new Set(names).size !== names.length) throw new Error('试炼塔配置字段无效');
        return names;
    });
    function decode(item: unknown): unknown {
        if (item === null || typeof item !== 'object') return item;
        if (!Array.isArray(item) || !Number.isInteger(item[0])) throw new Error('试炼塔配置标记无效');
        if (item[0] === -1) {
            const list: unknown[] = [];
            for (let i = 1; i < item.length; i++) list.push(decode(item[i]));
            return list;
        }
        const keys = fields[item[0]];
        if (!keys || keys.length + 1 !== item.length) throw new Error('试炼塔配置字段与数据不匹配');
        const result: Record<string, unknown> = {};
        for (let i = 0; i < keys.length; i++) result[keys[i]] = decode(item[i + 1]);
        return result;
    }
    return table.rows.map(decode);
}
