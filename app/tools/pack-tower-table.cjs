// 只去重有序的键名，不合并对象或推算数值。数组标记为 -1，避免把空数组和空对象混为一谈。
function packTowerTable(floors) {
    if (!Array.isArray(floors) || !floors.length) throw new Error('塔层源表应为非空数组');
    const fields = [];
    const ids = new Map();
    function encode(value) {
        if (value === null || typeof value !== 'object') return value;
        if (Array.isArray(value)) return [-1, ...value.map(encode)];
        const keys = Object.keys(value);
        const signature = JSON.stringify(keys);
        let id = ids.get(signature);
        if (id === undefined) {
            id = fields.length;
            ids.set(signature, id);
            fields.push(keys);
        }
        return [id, ...keys.map(k => encode(value[k]))];
    }
    const rows = floors.map(encode);
    return { towerFormat: 1, fields, rows };
}

module.exports = { packTowerTable };
