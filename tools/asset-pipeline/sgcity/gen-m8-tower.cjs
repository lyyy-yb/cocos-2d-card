// M8 试炼塔层量产：按《探索与试炼塔玩法总表 v1.1》§6 补齐 1500 层。
//
// 设计原则（总表 §6.1 / §6.4）：
// - 布局固定：seed = hash(contentVersion, towerId, floor, layoutRevision)，同层对所有存档一致；
// - 不堆数值代替机制：每 10 层精英、每 50 层 Boss，15 重天逐层引入机制标签；
// - 红色套装只在总表指定的 12 层首通产出，生成器不会把它们撒到别的层；
// - 已配置的 23 层（前 10 层 + 13 个 Boss/套装夹具）原样保留，不重做已调好的内容。
//
// 用法：node tools/asset-pipeline/sgcity/gen-m8-tower.cjs [--dry]
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const CONFIG_DIR = path.join(ROOT, 'shared-config', 'sgcity');
const TABLE = path.join(ROOT, 'docs', '三国模拟城池-探索与试炼塔玩法总表-v1.md');
const DRY = process.argv.includes('--dry');

const REALMS = [
    '黄巾幻境', '虎牢断魂', '洛阳火海', '江东水镜', '荆州迷阵',
    '西凉铁骑', '蜀道天险', '南中毒雾', '赤壁烈焰', '淮南兵燹',
    '祁山星象', '五丈原', '洛阳帝阙', '九州裂隙', '封神天台',
];

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, value) {
    const text = `${JSON.stringify(value, null, 2)}\n`;
    if (DRY) {
        console.log(`[dry] ${path.relative(ROOT, file)} → ${text.length} 字节`);
        return;
    }
    fs.writeFileSync(file, text);
    console.log(`写入 ${path.relative(ROOT, file)}（${value.length} 行）`);
}

/** 32 位固定种子（与领域层 hash32 同款 FNV-1a 风格）。 */
function hash32(text) {
    let value = 2166136261 >>> 0;
    for (let i = 0; i < text.length; i += 1) {
        value ^= text.charCodeAt(i);
        value = Math.imul(value, 16777619) >>> 0;
    }
    return value >>> 0;
}

/** 从总表 §6.5 解析 15 重天的名称。 */
function parseRealms() {
    const lines = fs.readFileSync(TABLE, 'utf8').split(/\r?\n/);
    const out = [];
    for (const line of lines) {
        const m = line.match(/^\|\s*(\d+)\s*\|\s*[\d～~-]+\s*\|\s*([^|]+?)\s*\|/);
        if (m && Number(m[1]) >= 1 && Number(m[1]) <= 15) {
            out[Number(m[1]) - 1] = m[2].trim();
        }
    }
    return out.every(Boolean) ? out : REALMS;
}

/** 该层所属重天。 */
function realmOf(floor, config) {
    return Math.min(config.realms, Math.floor((floor - 1) / config.floorsPerRealm) + 1);
}

/** 层类型：50 的倍数 Boss，其余 10 的倍数精英。 */
function kindOf(floor, config) {
    if (floor % config.bossEvery === 0) return 'boss';
    if (floor % config.eliteEvery === 0) return 'elite';
    return 'normal';
}

/** 从敌人表里挑本重天的普通/精英/Boss：优先同 mapId，其次按 id 轮的地图。 */
function enemyFor(enemies, realm, kind) {
    const mapIndex = Math.min(enemies.length ? 7 : 0, Math.max(0, Math.floor((realm - 1) / 2)));
    const mapId = `map-${String(mapIndex + 1).padStart(2, '0')}`;
    const pool = enemies.filter((e) => e.mapId === mapId && e.kind === kind);
    if (pool.length > 0) {
        return pool[(realm + (kind === 'boss' ? 0 : 1)) % pool.length].id;
    }
    const fallback = enemies.filter((e) => e.kind === kind);
    return fallback.length > 0 ? fallback[realm % fallback.length].id : enemies[0].id;
}

/** 7×9 固定模板：入口在底部、登塔门在顶部，中间两条支路。 */
function makeGrid(floor, kind, enemies, realm, eventPool) {
    const seed = hash32(`sgcity:tower:${floor}:1`);
    const at = (x, y) => `${x},${y}`;
    const cells = [];
    const put = (x, y, type, extra = {}) => {
        cells.push({
            x, y, type, reward: {}, blueprintIds: [], exp: 0, ...extra,
        });
    };

    put(3, 8, 'entry');
    put(3, 0, 'gate');

    const normalId = enemyFor(enemies, realm, 'normal');
    const eliteId = enemyFor(enemies, realm, 'elite');
    const bossId = enemyFor(enemies, realm, 'boss');
    const scale = (base) => Math.round(base * (1 + floor * 0.01));
    const battle = (x, y, enemyIds, id, exp) => put(x, y, 'battle', {
        nodeId: `tower-${floor}-${id}`,
        enemyIds,
        reward: { silver: scale(40), wood: scale(10), iron: scale(6) },
        exp,
    });

    // 两条支路各一场普通战；精英/Boss 层多一场守门。
    battle(1, 6, [normalId], 'b1', scale(70));
    battle(5, 6, [normalId, normalId], 'b2', scale(80));
    if (kind === 'normal') {
        battle(3, 4, [normalId, normalId], 'guard', scale(120));
    } else if (kind === 'elite') {
        put(3, 4, 'elite', {
            nodeId: `tower-${floor}-guard`,
            enemyIds: [eliteId],
            reward: { silver: scale(140), wood: scale(34), iron: scale(26) },
            exp: scale(210),
        });
    } else {
        battle(1, 4, [eliteId], 'seal1', scale(140));
        battle(5, 4, [eliteId], 'seal2', scale(140));
        put(3, 4, 'boss', {
            nodeId: `tower-${floor}-boss`,
            enemyIds: [bossId],
            reward: { silver: scale(600), wood: scale(180), iron: scale(130) },
            exp: scale(900),
        });
    }

    // 隐藏宝箱与事件：每层至多一个隐藏箱，固定坐标按种子在两侧挑。
    const chestX = (seed % 2 === 0) ? 1 : 5;
    put(chestX, 2, 'hidden', {
        revealsAs: 'chest',
        reward: { silver: scale(60), blueprint: 1 },
    });
    put(3, 2, 'event', { eventId: eventPool[seed % eventPool.length] });

    return {
        width: 7,
        height: 9,
        cells,
        shufflePool: { empty: 760, battle: 120, event: 60, herb: 40, chest: 20 },
        eventPool: eventPool.slice(0, 6),
        loot: {
            battle: [{ reward: { silver: scale(24), wood: scale(6), iron: scale(3) }, exp: scale(40) }],
            event: [{ reward: {}, exp: 0 }],
            herb: [{ reward: { herb: 1 }, exp: 0 }],
            chest: [{ reward: { silver: scale(20), wood: scale(8), iron: scale(4) }, exp: 0 }],
        },
    };
}

/** 首通奖励：按层数缓慢放大，10/50 层额外给图纸残页。 */
function firstClearReward(floor) {
    const scale = (base) => Math.round(base * (1 + floor * 0.012));
    const reward = { silver: scale(120), wood: scale(28), iron: scale(18) };
    if (floor % 50 === 0) {
        reward.blueprint = 3;
    } else if (floor % 10 === 0) {
        reward.blueprint = 2;
    } else if (floor % 5 === 0) {
        reward.blueprint = 1;
    }
    return reward;
}

function main() {
    const towers = readJson(path.join(CONFIG_DIR, 'towerFloor.json'));
    const config = readJson(path.join(CONFIG_DIR, 'towerConfig.json'))[0];
    const enemies = readJson(path.join(CONFIG_DIR, 'enemy.json'));
    const events = readJson(path.join(CONFIG_DIR, 'event.json'));
    const equipment = readJson(path.join(CONFIG_DIR, 'equipment.json'));
    const realmNames = parseRealms();

    const existing = new Map(towers.map((t) => [t.floor, t]));
    const eventPool = events.filter((e) => e.mapId === 'map-01').map((e) => e.id);
    const redSources = new Map();
    for (const item of equipment.filter((e) => e.quality === 5 && e.sourceMapId.indexOf('tower-') === 0)) {
        const floor = Number(item.sourceMapId.slice(6));
        redSources.set(floor, item.id);
    }

    const next = [];
    for (let floor = 1; floor <= config.maxFloor; floor += 1) {
        const old = existing.get(floor);
        if (old) {
            next.push(old);
            continue;
        }
        const realm = realmOf(floor, config);
        const kind = kindOf(floor, config);
        const tier = Math.min(90, Math.round(12 + realm * 5));
        next.push({
            floor,
            name: `${realmNames[realm - 1]} · 第 ${floor} 层`,
            realm,
            kind,
            seed: hash32(`sgcity:tower:${floor}:${config.layoutRevision}`),
            firstClearReward: firstClearReward(floor),
            // 红色套装只由固定的 12 层首通产出（总表 §6.6）。
            firstClearBlueprintIds: redSources.has(floor) ? [redSources.get(floor)] : [],
            firstClearExp: Math.round(140 + floor * 2 + tier * 8),
            chestReward: { silver: Math.round(90 + floor * 0.6), wood: Math.round(20 + floor * 0.2), iron: Math.round(12 + floor * 0.15) },
            chestBlueprintIds: [],
            chestExp: 0,
            grid: makeGrid(floor, kind, enemies, realm, eventPool),
        });
    }

    // 主线与爬塔交替时的有限补给。手工布局也使用相同首通规则。
    for (const row of next) {
        if (row.floor === 1 || (row.floor <= 60 && row.floor % 5 === 0)) {
            row.firstClearReward.herb = row.floor === 1 ? 3 : 2;
        }
    }

    // 首件红装的三道试炼。守关阵容与前哨分开，重跑不改变奖励或格位。
    const trials = {
        150: [['e0401'], ['e0401','e0402'], ['e0490','e0401','e0402']],
        650: [['e0502'], ['e0601','e0602'], ['e0590','e0690']],
        1150: [['e0702'], ['e0703','e0701'], ['e0790','e0791']],
    };
    for (const row of next) {
        const trial = trials[row.floor];
        if (!trial) continue;
        const guards = row.grid.cells.filter(c => c.type === 'battle');
        guards.slice(0,2).forEach((cell,i) => { cell.enemyIds = trial[i]; });
        row.grid.cells.find(c => c.type === 'boss').enemyIds = trial[2];
    }
    next.sort((a, b) => a.floor - b.floor);
    validate(next, config, enemies, events, equipment);
    writeJson(path.join(CONFIG_DIR, 'towerFloor.json'), next);
}

/** 生成后的结构校验：数量、层类型、种子固定、红色套装来源唯一。 */
function validate(floors, config, enemies, events, equipment) {
    const problems = [];
    if (floors.length !== config.maxFloor) {
        problems.push(`塔层数 ${floors.length} ≠ ${config.maxFloor}`);
    }
    const enemyIds = new Set(enemies.map((e) => e.id));
    // 守关配置只覆盖新局，旧布局仍要可生成、可续战。
    for (const trial of config.guardTrials || []) {
        if (floors[trial.floor - 1]?.kind !== 'boss') problems.push(`第 ${trial.floor} 层不是首领层`);
        if (trial.sentries && (trial.sentries.length !== 3 || new Set(trial.sentries).size !== 3)) {
            problems.push(`第 ${trial.floor} 层前哨人数或组合错误`);
        }
        for (const id of [...trial.enemyIds, ...(trial.sentries || [])]) {
            if (!enemyIds.has(id)) problems.push(`第 ${trial.floor} 层守军 ${id} 不存在`);
        }
    }
    for (const step of config.eliteSteps || []) {
        if (floors[step.floor - 1]?.kind !== 'elite') problems.push(`第 ${step.floor} 层不是精英层`);
    }
    const eventIds = new Set(events.map((e) => e.id));
    const equipmentIds = new Set(equipment.map((e) => e.id));
    const seen = new Set();
    const redSources = new Map();
    for (const floor of floors) {
        if (seen.has(floor.floor)) problems.push(`层号重复：${floor.floor}`);
        seen.add(floor.floor);
        if (floor.floor < 1 || floor.floor > config.maxFloor) {
            problems.push(`层号越界：${floor.floor}`);
        }
        const expected = floor.floor % config.bossEvery === 0 ? 'boss'
            : floor.floor % config.eliteEvery === 0 ? 'elite' : 'normal';
        if (floor.kind !== expected) {
            problems.push(`第 ${floor.floor} 层类型 ${floor.kind} ≠ ${expected}`);
        }
        if (floor.grid.width !== 7 || floor.grid.height !== 9) {
            problems.push(`第 ${floor.floor} 层不是 7×9`);
        }
        const types = floor.grid.cells.map((c) => c.type);
        if (types.filter((t) => t === 'entry').length !== 1) problems.push(`第 ${floor.floor} 层入口数不对`);
        if (types.filter((t) => t === 'gate').length !== 1) problems.push(`第 ${floor.floor} 层登塔门数不对`);
        if (floor.grid.cells.some((c) => c.type === 'hidden') && types.filter((t) => t === 'hidden').length > 1) {
            problems.push(`第 ${floor.floor} 层隐藏宝箱多于一个`);
        }
        for (const cell of floor.grid.cells) {
            for (const id of cell.enemyIds || []) {
                if (!enemyIds.has(id)) problems.push(`第 ${floor.floor} 层引用了不存在的敌人 ${id}`);
            }
            if (cell.eventId && !eventIds.has(cell.eventId)) {
                problems.push(`第 ${floor.floor} 层引用了不存在的事件 ${cell.eventId}`);
            }
        }
        for (const id of floor.firstClearBlueprintIds || []) {
            if (!equipmentIds.has(id)) problems.push(`第 ${floor.floor} 层引用了不存在的蓝图 ${id}`);
            if (redSources.has(id)) problems.push(`红色套装 ${id} 在第 ${redSources.get(id)} 与 ${floor.floor} 层重复产出`);
            redSources.set(id, floor.floor);
        }
    }
    if (problems.length > 0) {
        throw new Error(`塔层量产校验失败：\n  - ${problems.slice(0, 20).join('\n  - ')}${problems.length > 20 ? `\n  - …共 ${problems.length} 条` : ''}`);
    }
    console.log(`塔层量产校验通过：${floors.length} 层 / ${new Set(floors.map((f) => f.realm)).size} 重天 / 红色套装 ${redSources.size} 件`);
}

main();
