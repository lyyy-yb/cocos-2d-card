'use strict';
/**
 * 给三张图补齐网格布局与采集奖励模板。
 *
 * 背景：sg4c 只给 map-01 做了网格，map-02/map-03 仍走线性节点；
 * 而且 map-01 的扰动格没有内容——90 个扰动格里约 11 格是「战斗」却不带任何敌人与奖励，
 * 采集格也拿不出东西，玩家在网格上走了半天什么也没发生。
 *
 * 这里按每图自己的节点与敌人量级生成网格：手工格固定入口/Boss/门槛/任务点/资源点，
 * 扰动格按权重铺战斗、事件、采集。奖励量级对齐本图节点，避免两张图的产出差一个档。
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..', '..', '..');
const target = path.join(root, 'shared-config', 'sgcity', 'map.json');
const maps = JSON.parse(fs.readFileSync(target, 'utf8'));

/**
 * 每图的采集与遭遇奖励模板。
 *
 * 扰动出的战斗格用这份「小奖励」，不借节点的整份奖励——一张图上有十几处遭遇，
 * 用节点全额会把产出翻好几倍。手工格仍然直接引用节点的奖励（它们本来就是关卡内容）。
 */
function lootFor(scale) {
    return {
        battle: [{ reward: { silver: 30 * scale, food: 1, wood: 6 * scale, iron: 3 * scale }, exp: 40 * scale }],
        elite: [{ reward: { silver: 60 * scale, food: 2, wood: 12 * scale, iron: 6 * scale }, exp: 80 * scale }],
        chest: [{ reward: { silver: 20 * scale, wood: 8 * scale, iron: 4 * scale }, exp: 0 }],
        mine: [{ reward: { wood: 6 * scale, iron: 3 * scale }, exp: 0 }],
        herb: [{ reward: { herb: 1 }, exp: 0 }],
        forage: [{ reward: { ingredient: 2 * scale }, exp: 0 }],
    };
}

/**
 * 手工格布局。坐标按 9×12 摆：入口左下、Boss 右上、门槛挡在 Boss 前、
 * 资源点与任务点散在中间，保证从入口到 Boss 有路可走。
 */
function manualCells(map, opts) {
    const battle = map.nodes.filter((n) => n.kind === 'battle');
    const elite = map.nodes.filter((n) => n.kind === 'elite');
    const boss = map.nodes.find((n) => n.kind === 'boss');
    const chest = map.nodes.find((n) => n.kind === 'chest');
    const cells = [];
    const push = (x, y, type, extra) => {
        cells.push(Object.assign({ x, y, type, reward: {}, blueprintIds: [], exp: 0 }, extra || {}));
    };
    // 入口与 Boss
    push(0, 11, 'entry');
    push(8, 0, 'boss', {
        nodeId: boss.id,
        enemyIds: boss.enemyIds.slice(),
        reward: boss.reward,
        blueprintIds: boss.blueprintIds.slice(),
        exp: boss.exp,
    });
    // 门槛：属性门槛格，挡住 Boss 前的一段路
    push(7, 1, 'gate', { gate: { stat: 'str', required: opts.gateRequired } });
    // 战斗与精英
    if (battle[0]) push(2, 9, 'battle', {
        nodeId: battle[0].id,
        enemyIds: battle[0].enemyIds.slice(),
        reward: battle[0].reward,
        blueprintIds: battle[0].blueprintIds.slice(),
        exp: battle[0].exp,
    });
    if (battle[1]) push(4, 7, 'battle', {
        nodeId: battle[1].id,
        enemyIds: battle[1].enemyIds.slice(),
        reward: battle[1].reward,
        blueprintIds: battle[1].blueprintIds.slice(),
        exp: battle[1].exp,
    });
    if (elite[0]) push(6, 4, 'elite', {
        nodeId: elite[0].id,
        enemyIds: elite[0].enemyIds.slice(),
        reward: elite[0].reward,
        blueprintIds: elite[0].blueprintIds.slice(),
        exp: elite[0].exp,
    });
    // 宝箱与任务点：任务点的奖励直接入仓，避免随机布局丢掉关键进度
    push(3, 10, 'chest', {
        nodeId: chest.id,
        reward: chest.reward,
        blueprintIds: chest.blueprintIds.slice(),
        exp: chest.exp,
    });
    push(5, 9, 'quest', { reward: { silver: 120 * opts.scale, herb: 1 } });
    // 采集点
    push(4, 5, 'herb', { reward: { herb: 2 } });
    push(6, 7, 'herb', { reward: { herb: 2 } });
    push(1, 6, 'mine', { reward: { wood: 6 * opts.scale, iron: 3 * opts.scale } });
    push(7, 8, 'mine', { reward: { wood: 5 * opts.scale, iron: 4 * opts.scale } });
    push(2, 7, 'forage', { reward: { ingredient: 3 * opts.scale } });
    push(0, 9, 'forage', { reward: { ingredient: 4 * opts.scale } });
    // 事件点
    push(7, 2, 'event');
    push(5, 6, 'event');
    push(1, 9, 'event');
    // 隐藏格：踩上去才现形
    push(8, 4, 'hidden', {
        reward: { silver: 100 * opts.scale, blueprint: 1 },
        revealsAs: 'chest',
    });
    return cells;
}

/** 扰动权重：大部分是空地，其余铺战斗与事件、少量采集。 */
const SHUFFLE_POOL = {
    empty: 700,
    battle: 120,
    event: 80,
    herb: 40,
    forage: 40,
    chest: 20,
};

const OPTIONS = {
    'map-01': { scale: 1, gateRequired: 30, shufflePool: SHUFFLE_POOL },
    'map-02': { scale: 2, gateRequired: 60, shufflePool: { ...SHUFFLE_POOL, battle: 130, event: 70 } },
    'map-03': { scale: 3, gateRequired: 90, shufflePool: { ...SHUFFLE_POOL, battle: 140, event: 60, elite: 20 } },
};

for (const map of maps) {
    const opts = OPTIONS[map.id];
    if (!opts) throw new Error(`没有为 ${map.id} 准备网格参数`);
    const events = map.id.replace('map-', 'event-');
    map.grid = {
        width: 9,
        height: 12,
        cells: manualCells(map, opts),
        shufflePool: opts.shufflePool,
        eventPool: [
            `${events}-refugees`,
            `${events}-caravan`,
            `${events}-supplies`,
            `${events}-ambush`,
            `${events}-artisan`,
            `${events}-intel`,
            `${events}-cache`,
            `${events}-scout`,
        ],
        loot: lootFor(opts.scale),
    };
}

fs.writeFileSync(target, JSON.stringify(maps, null, 2) + '\n');
console.log('已写入网格：', maps.map((m) => `${m.id}(${m.grid.cells.length} 手工格)`).join(' '));
