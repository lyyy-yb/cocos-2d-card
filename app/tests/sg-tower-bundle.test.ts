import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';
import { unpackTowerTable } from '../assets/scripts/standalone/data/towerBundle';

const { packTowerTable } = createRequire(import.meta.url)('../tools/pack-tower-table.cjs');

it('全部 1500 层经过分包写入与读取，字段、顺序与原始表逐层一致', () => {
    const source = JSON.parse(readFileSync(resolve(__dirname, '../../shared-config/sgcity/towerFloor.json'), 'utf8'));
    const text = JSON.stringify(packTowerTable(source));
    expect(Buffer.byteLength(text)).toBeLessThan(Buffer.byteLength(JSON.stringify(source)) * 0.6);
    const restored = unpackTowerTable(JSON.parse(text));
    expect(restored).toHaveLength(1500);
    expect(restored.length).toBe(source.length);
    for (let i = 0; i < source.length; i++) {
        expect(JSON.stringify(restored[i]), '第 ' + (i + 1) + ' 层').toBe(JSON.stringify(source[i]));
    }
});

it('兼容旧表并区分空对象、空数组、缺省值和相同内容的独立奖励', () => {
    const raw = [{ reward:{}, cells:[], key:null }, { cells:[-1,0,false,'弓'], reward:{} }];
    expect(unpackTowerTable(raw)).toBe(raw);
    const copy = unpackTowerTable(packTowerTable(raw)) as typeof raw;
    expect(copy).toStrictEqual(raw);
    expect(copy[0].reward).not.toBe(copy[1].reward);
});

it('未知版本、缺失列、无效字段和错误行标记在装配前就报错', () => {
    const table = packTowerTable([{floor:1}]);
    for (const broken of [{towerFormat:2},{rows:[[0]]},{rows:[[99,1]]},{fields:[['__proto__']]},
        {fields:[['x','x']]},{rows:[{}]},{rows:[]}]) {
        expect(() => unpackTowerTable({...table,...broken})).toThrow(/试炼塔/);
    }
});
