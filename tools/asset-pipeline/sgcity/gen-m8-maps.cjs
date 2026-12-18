// M8 场景生成器：按《三国模拟城池-探索与试炼塔玩法总表 v1.1》补齐八个探索场景。
//
// 输入：总表第 4 章（八个场景总览）与第 5 章（每图的 ASCII 底图 + 配置表）。
// 输出：shared-config/sgcity/ 下的 map.json / enemy.json / event.json / skill.json，
//       并把 13 款唯一奇物的固定来源接到对应场景上。
//
// 为什么用生成器：
// - 底图是 ASCII，坐标、墙、内容格都是确定的，生成比手抄可靠；
// - 每张图的敌人数值、节点奖励按「推荐等级」线性放大，规则只有一处；
// - 主路径由总表的「主路径」行给出，生成器按它开路，
//   避免出现「Boss 在墙后面进不去」这种要真机才发现的坑。
//
// 幂等：同样的总表 + 同样的旧配置 → 同样的输出。
//
// 用法：node tools/asset-pipeline/sgcity/gen-m8-maps.cjs [--dry]
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const CONFIG_DIR = path.join(ROOT, 'shared-config', 'sgcity');
const TABLE = path.join(ROOT, 'docs', '三国模拟城池-探索与试炼塔玩法总表-v1.md');
const DRY = process.argv.includes('--dry');

/**
 * 场景与 id 的对应。
 *
 * <p>map-01/02/03 是已经调好数值、并且被平衡门禁按 id 引用着的三张图，不动；
 * 新增的五张按总表第 5 章的顺序接在后面（洛阳 → 官渡 → 荆州 → 南中 → 五丈原）。
 */
const SCENES = [
    { key: 'MAP-ZHUO', name: '涿郡近郊', id: 'map-01', order: 1, existing: true },
    { key: 'MAP-HULAO', name: '虎牢古道', id: 'map-02', order: 2, existing: true },
    { key: 'MAP-CHIBI', name: '赤壁水寨', id: 'map-03', order: 3, existing: true },
    { key: 'MAP-LUOYANG', name: '洛阳火城', id: 'map-04', order: 4 },
    { key: 'MAP-GUANDU', name: '官渡古战场', id: 'map-05', order: 5 },
    { key: 'MAP-JINGZHOU', name: '荆州迷阵', id: 'map-06', order: 6 },
    { key: 'MAP-NANZHONG', name: '南中毒林', id: 'map-07', order: 7 },
    { key: 'MAP-WUZHANG', name: '五丈原星台', id: 'map-08', order: 8 },
];

/** 图例 → 格子类型。空格与未知符号按普通可探索格处理。 */
const LEGEND = {
    S: 'entry', B: 'boss', E: 'elite', N: 'battle', C: 'chest',
    R: 'forage', F: 'event', H: 'hidden', G: 'gate', K: 'gate',
    T: 'empty', D: 'empty', '.': 'empty', f: 'empty', p: 'empty',
};
/** 不可通行：墙与水面。 */
const WALLS = new Set(['#', '~']);

/** 每张图的敌人与 Boss 机制（总表第 4、5 章的「普通敌阵」「Boss」行）。 */
const SCENE_CONTENT = {
    'map-04': {
        enemies: [['洛阳守军', 'normal'], ['洛阳弓手', 'normal'], ['西凉铁骑', 'elite']],
        boss: { name: '董卓', mechanic: 'charge+phase', phases: [1000, 600, 300] },
    },
    'map-05': {
        enemies: [['袁军步卒', 'normal'], ['袁军弩手', 'normal'], ['粮道护卫', 'elite']],
        // 每个 Boss 的技能必须有一条 phaseTable，初始值 1000 表示单阶段。
        boss: { name: '袁绍', mechanic: 'charge+phase', phases: [1000, 400] },
    },
    'map-06': {
        enemies: [['荆州守军', 'normal'], ['八阵步卒', 'normal'], ['幻术师', 'elite']],
        boss: { name: '诸葛亮', mechanic: 'phase', phases: [1000, 500] },
    },
    'map-07': {
        enemies: [['南中蛮兵', 'normal'], ['毒瘴猎手', 'normal'], ['蛮王护卫', 'elite']],
        boss: { name: '孟获', mechanic: 'phase', phases: [1000, 500] },
    },
    'map-08': {
        enemies: [['魏军锐士', 'normal'], ['星台术士', 'normal'], ['五丈原亲卫', 'elite']],
        boss: { name: '司马懿', mechanic: 'charge+phase', phases: [1000, 600, 300] },
    },
};

/** 事件模板：每张图八条，标题与选项沿用现有三张图的口径。 */
const EVENT_TEMPLATES = [
    ['refugees', '流民求粮', '城外的人守着空锅，等候城中援手。',
        [['aid', '交付粮草', { food: 6 }, { silver: 100 }], ['leave', '安抚后离开', {}, {}]]],
    ['caravan', '商队求路', '一支商队愿意用盘缠换一条安全路线。',
        [['escort', '护送一段', {}, { silver: 140, food: 2 }], ['pass', '指个方向', {}, {}]]],
    ['supplies', '遗弃的辎重', '路边散落着还能用的粮袋与木料。',
        [['take', '收拾带走', {}, { food: 4, wood: 12 }], ['leave', '不动', {}, {}]]],
    ['ambush', '林间伏兵', '灌木后有动静，可能是哨兵，也可能是劫路的。',
        [['fight', '迎战', {}, { exp: 60 }], ['detour', '绕路', { food: 4 }, {}]]],
    ['artisan', '游方工匠', '工匠能修补装备，但要收钱。',
        [['fix', '请他修补', { silver: 80 }, { exp: 40 }], ['decline', '不必', {}, {}]]],
    ['intel', '斥候回报', '斥候带回一段前方情报。',
        [['pay', '赏钱问路', { silver: 60 }, { exp: 80 }], ['free', '听他说完', {}, { exp: 100 }]]],
    ['cache', '废弃仓库', '仓库里还剩着一些能用的东西。',
        [['open', '打开看看', {}, { wood: 20, iron: 8 }], ['skip', '不动它', {}, {}]]],
    ['scout', '山路岔口', '前有两条山路，一条远，一条险。',
        [['safe', '绕远路', {}, { exp: 30 }], ['risk', '走险路', {}, { exp: 90, silver: 60 }]]],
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

/** 解析总表：第 4 章总览 + 第 5 章每图的 ASCII 底图与配置行。 */
function parseTable() {
    const lines = fs.readFileSync(TABLE, 'utf8').split(/\r?\n/);
    const overview = {};
    const blocks = {};
    const rows = {};
    let section = null;
    let inBlock = false;
    for (const line of lines) {
        const head = line.match(/^### 5\.\d ([^：]+)：/);
        if (head) {
            section = head[1].trim();
            blocks[section] = [];
            rows[section] = {};
            inBlock = false;
            continue;
        }
        if (section && line.startsWith('```text')) {
            inBlock = true;
            continue;
        }
        if (section && inBlock) {
            if (line.startsWith('```')) {
                inBlock = false;
                continue;
            }
            blocks[section].push(line);
            continue;
        }
        if (section && line.startsWith('|')) {
            const cells = line.split('|').map((c) => c.trim());
            if (cells.length >= 3 && cells[1] && cells[1] !== '项目' && cells[1].indexOf('---') !== 0) {
                rows[section][cells[1]] = cells[2];
            }
            continue;
        }
        const ov = line.match(/^\|\s*`?(MAP-[A-Z]+)`?\s*\|\s*([^|]+?)\s*\|\s*([0-9～~-]+)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|/);
        if (ov) {
            overview[ov[1]] = {
                name: ov[2].trim(),
                levelRange: ov[3].trim(),
                mechanic: ov[4].trim(),
                boss: ov[5].trim(),
                firstClear: ov[6].trim(),
                curios: ov[7].trim(),
            };
        }
    }
    return { overview, blocks, rows };
}

/** ASCII 底图 → 格子（沿用总表自身的朝向：横向为 x、纵向为 y）。 */
function parseGrid(lines) {
    const rows = lines.filter((l) => /^\d\d\s/.test(l.trim()));
    const header = lines.find((l) => l.trim().indexOf('x\\y') === 0);
    const cols = header ? header.trim().split(/\s+/).length - 1 : 0;
    const raw = [];
    for (const line of rows) {
        const parts = line.trim().split(/\s+/);
        raw.push(parts.slice(1, 1 + cols));
    }
    const height = raw.length;
    const width = raw[0] ? raw[0].length : 0;
    return { width, height, at: (x, y) => raw[y][x] };
}

/** 主路径行 → 坐标序列（"(2,8)" 形式）。 */
function parsePath(text) {
    const out = [];
    if (!text) {
        return out;
    }
    const re = /\((\d+)\s*,\s*(\d+)\)/g;
    let m = re.exec(text);
    while (m) {
        out.push({ x: Number(m[1]), y: Number(m[2]) });
        m = re.exec(text);
    }
    return out;
}

/** 两点之间开一条 L 形通路（先横后纵），返回经过的坐标。 */
function carve(from, to) {
    const cells = [];
    let x = from.x;
    let y = from.y;
    while (x !== to.x) {
        x += x < to.x ? 1 : -1;
        cells.push({ x, y });
    }
    while (y !== to.y) {
        y += y < to.y ? 1 : -1;
        cells.push({ x, y });
    }
    return cells;
}

/** 四邻接可达性：从 from 出发能不能走到 to（openAt 决定能不能走）。 */
function bfsReaches(grid, openAt, from, to) {
    const queue = [from];
    const seen = new Set([`${from.x},${from.y}`]);
    while (queue.length > 0) {
        const cur = queue.shift();
        if (cur.x === to.x && cur.y === to.y) {
            return true;
        }
        for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
            const nx = cur.x + dx;
            const ny = cur.y + dy;
            const key = `${nx},${ny}`;
            if (seen.has(key) || !openAt(nx, ny)) {
                continue;
            }
            seen.add(key);
            queue.push({ x: nx, y: ny });
        }
    }
    return false;
}

/**
 * 允许拆墙的最短路：开放格代价 1、墙代价 20，
 * 返回要拆的墙坐标（不含起点与终点）。
 */
function bfsRoute(grid, openAt, from, to) {
    const dist = new Map();
    const prev = new Map();
    const start = `${from.x},${from.y}`;
    dist.set(start, 0);
    const queue = [from];
    while (queue.length > 0) {
        queue.sort((a, b) => (dist.get(`${a.x},${a.y}`) || 0) - (dist.get(`${b.x},${b.y}`) || 0));
        const cur = queue.shift();
        const curKey = `${cur.x},${cur.y}`;
        if (cur.x === to.x && cur.y === to.y) {
            break;
        }
        for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
            const nx = cur.x + dx;
            const ny = cur.y + dy;
            if (nx < 0 || ny < 0 || nx >= grid.width || ny >= grid.height) {
                continue;
            }
            const key = `${nx},${ny}`;
            const cost = (dist.get(curKey) || 0) + (openAt(nx, ny) ? 1 : 20);
            if (dist.has(key) && (dist.get(key) || 0) <= cost) {
                continue;
            }
            dist.set(key, cost);
            prev.set(key, curKey);
            queue.push({ x: nx, y: ny });
        }
    }
    const out = [];
    let key = `${to.x},${to.y}`;
    while (key !== start && prev.has(key)) {
        const [x, y] = key.split(',').map(Number);
        if (!openAt(x, y)) {
            out.push({ x, y });
        }
        key = prev.get(key);
    }
    return out;
}

/** 需要新生成的五张图。 */
function scenesToAdd() {
    return SCENES.filter((s) => !s.existing);
}

/** 上一张图的 id（解锁链）。 */
function previousMapId(id) {
    const index = SCENES.findIndex((s) => s.id === id);
    return index > 0 ? SCENES[index - 1].id : '';
}

/** 推荐等级取区间下限（总表给的是「1～8」这种区间）。 */
function lowerLevel(range) {
    const m = range.match(/(\d+)/);
    return m ? Number(m[1]) : 1;
}

/**
 * 敌人数值：沿用已调好的三张图的量级做线性外推，不用指数。
 *
 * <p>实测量级（map-01/02/03）：普通 4500/8200/9000（Lv2/8/13），
 * 精英 10500/13500/14000，Boss 22000/22000/38000。
 * 指数放大在 Lv16 就会给出二十几万血，推荐等级的武将根本打不动。
 */
function enemyStats(kind, level, index) {
    if (kind === 'boss') {
        return {
            hp: 22000 + level * 1200,
            atk: Math.round(80 + level * 5),
            def: Math.round(20 + level * 1.5),
            spd: 96,
        };
    }
    if (kind === 'elite') {
        return {
            hp: 10500 + level * 500,
            atk: Math.round(82 + level * 4),
            def: Math.round(18 + level),
            spd: 82,
        };
    }
    return {
        hp: 3800 + index * 300 + level * 250,
        atk: Math.round(58 + index * 6 + level * 3),
        def: Math.round(10 + index * 4 + level * 0.8),
        spd: 88 + index * 8,
    };
}

function main() {
    const table = parseTable();
    const maps = readJson(path.join(CONFIG_DIR, 'map.json'));
    const enemies = readJson(path.join(CONFIG_DIR, 'enemy.json'));
    const events = readJson(path.join(CONFIG_DIR, 'event.json'));
    const equipment = readJson(path.join(CONFIG_DIR, 'equipment.json'));
    const skills = readJson(path.join(CONFIG_DIR, 'skill.json'));

    // 生成器自己产出的行先清掉，保证可以反复运行。
    const ownedEnemyIds = new Set();
    for (const scene of scenesToAdd()) {
        const index = scene.id.slice(-2);
        SCENE_CONTENT[scene.id].enemies.forEach((entry, i) => ownedEnemyIds.add(`e${index}${String(i + 1).padStart(2, '0')}`));
        ownedEnemyIds.add(`e${index}90`);
    }
    const nextEnemies = enemies.filter((e) => !ownedEnemyIds.has(e.id));
    // 先清掉旧图里由生成器放的 cache/scout 两条，再按同一套模板重建，
    // 保证「每个事件模板在每张图都有对应条目」这条门禁继续成立。
    const nextEvents = events.filter((e) => !/-0[4-8]-/.test(e.id)
        // 旧图里的 cache/scout 由生成器补上，先按 id 清掉再重建（它们的 template
        // 可能沿用 supplies/intel，按 template 过滤是抓不到的）。
        && !/^event-0[1-3]-(cache|scout)$/.test(e.id));
    const nextSkills = skills.filter((s) => !/^skill-e0[4-8]/.test(s.id));
    const nextMaps = maps.filter((m) => !ownedEnemyIds.size || !scenesToAdd().some((s) => s.id === m.id));

    // 旧三张图缺的两个模板补上（内容沿用现有事件，不动它们原有的模板）。
    for (const scene of SCENES.filter((s) => s.existing)) {
        const index = scene.id.slice(-2);
        for (const key of ['cache', 'scout']) {
            const tpl = EVENT_TEMPLATES.find((t) => t[0] === key);
            nextEvents.push({
                id: `event-${index}-${tpl[0]}`,
                mapId: scene.id,
                template: tpl[0],
                title: `${scene.name}·${tpl[1]}`,
                text: tpl[2],
                options: tpl[3].map((opt) => ({
                    id: opt[0],
                    label: opt[1],
                    cost: opt[2],
                    reward: Object.fromEntries(Object.entries(opt[3]).filter(([k]) => k !== 'exp')),
                    blueprintIds: [],
                    exp: opt[3].exp ?? 20,
                })),
            });
        }
    }

    for (const scene of scenesToAdd()) {
        const info = table.overview[scene.key];
        if (!info) {
            throw new Error(`总表里没有 ${scene.key}`);
        }
        const grid = parseGrid(table.blocks[scene.name] || []);
        const sceneRows = table.rows[scene.name] || {};
        const path = parsePath(sceneRows['主路径']);
        const content = SCENE_CONTENT[scene.id];
        const level = lowerLevel(info.levelRange);
        const index = scene.id.slice(-2);

        // ---- 底图：墙与内容格 ----
        const walls = [];
        const fixed = [];
        for (let y = 0; y < grid.height; y += 1) {
            for (let x = 0; x < grid.width; x += 1) {
                const ch = grid.at(x, y);
                if (WALLS.has(ch)) {
                    walls.push({ x, y });
                    continue;
                }
                const type = LEGEND[ch];
                if (!type || type === 'empty') {
                    continue;
                }
                fixed.push({ x, y, type, ch });
            }
        }

        // ---- 连通性：底图的开放格能不能从入口走到 Boss ----
        // 底图本身是连通的（墙是孤立柱子），所以优先不动墙；
        // 真走不通时才沿最短路径拆墙，并记下拆了哪些。
        const wallKeys = new Set(walls.map((w) => `${w.x},${w.y}`));
        const entry = fixed.find((f) => f.type === 'entry');
        const bossCell = fixed.find((f) => f.type === 'boss');
        const openAt = (x, y) => x >= 0 && y >= 0 && x < grid.width && y < grid.height && !wallKeys.has(`${x},${y}`);
        const reachable = entry && bossCell && bfsReaches(grid, openAt, entry, bossCell);
        if (!reachable && entry && bossCell) {
            const route = bfsRoute(grid, openAt, entry, bossCell);
            for (const c of route) {
                wallKeys.delete(`${c.x},${c.y}`);
            }
        }
        const fixedKeys = new Set(fixed.map((f) => `${f.x},${f.y}`));
        for (const p of path) {
            if (!fixedKeys.has(`${p.x},${p.y}`)) {
                fixed.push({ x: p.x, y: p.y, type: 'empty', ch: '.' });
            }
        }

        // ---- 敌人与 Boss ----
        const enemyRows = content.enemies.map((entry, i) => {
            const name = entry[0];
            const kind = entry[1];
            const id = `e${index}${String(i + 1).padStart(2, '0')}`;
            const basicId = `skill-${id}-basic`;
            nextSkills.push({
                id: basicId,
                name: `${name}·突进`,
                manual: false,
                energyCost: 0,
                cooldownTicks: 0,
                auto: 'basicAttack',
                target: 'frontEnemy',
                intervalTicks: 30,
                effects: [{ type: 'damage', power: 1000 }],
            });
            const row = {
                id,
                name,
                mapId: scene.id,
                // 新图暂无专门立绘：走 role bundle 的 `_fallback` 占位图，
                // 但 artId 本身必须是非空字符串，否则配置校验会直接拒绝。
                artId: `sgc${index}${String(i + 1).padStart(2, '0')}`,
                kind,
                stats: enemyStats(kind, level, i),
                basicSkillId: basicId,
                skillIds: [],
            };
            nextEnemies.push(row);
            return row;
        });
        const bossId = `e${index}90`;
        const bossBasicId = `skill-${bossId}-basic`;
        nextSkills.push({
            id: bossBasicId,
            name: `${content.boss.name}·本色`,
            manual: false,
            energyCost: 0,
            cooldownTicks: 0,
            auto: 'basicAttack',
            target: 'frontEnemy',
            intervalTicks: 30,
            effects: [{ type: 'damage', power: 1000 }],
            ...(content.boss.phases.length >= 2
                ? { phaseTable: content.boss.phases.map((hp, i) => ({ index: i + 1, hpPermille: hp })) }
                : {}),
        });
        const bossSkillIds = [];
        if (content.boss.mechanic.indexOf('charge') >= 0) {
            const cid = `skill-${bossId}-charge`;
            nextSkills.push({
                id: cid,
                name: `${content.boss.name}·蓄势`,
                manual: false,
                energyCost: 0,
                cooldownTicks: 420,
                auto: 'autoCast',
                target: 'allEnemies',
                autoEnergyThreshold: 500,
                priority: 20,
                charge: { ticks: 60 },
                effects: [{ type: 'aoeDamage', power: 420, target: 'allEnemies' }],
            });
            bossSkillIds.push(cid);
        }
        if (content.boss.mechanic.indexOf('phase') >= 0) {
            const pid = `skill-${bossId}-phase`;
            nextSkills.push({
                id: pid,
                name: `${content.boss.name}·变阵`,
                manual: false,
                energyCost: 0,
                cooldownTicks: 360,
                auto: 'autoCast',
                target: 'allEnemies',
                autoEnergyThreshold: 500,
                priority: 20,
                phase: 2,
                charge: { ticks: 30 },
                effects: [{ type: 'aoeDamage', power: 800, target: 'allEnemies' }],
            });
            bossSkillIds.push(pid);
        }
        nextEnemies.push({
            id: bossId,
            name: content.boss.name,
            mapId: scene.id,
            artId: `sgc${index}90`,
            kind: 'boss',
            stats: enemyStats('boss', level, 0),
            basicSkillId: bossBasicId,
            skillIds: bossSkillIds,
        });

        // ---- 事件 ----
        const eventIds = [];
        for (const tpl of EVENT_TEMPLATES) {
            const id = `event-${index}-${tpl[0]}`;
            eventIds.push(id);
            nextEvents.push({
                id,
                mapId: scene.id,
                template: tpl[0],
                title: tpl[1],
                text: tpl[2],
                options: tpl[3].map((opt) => ({
                    id: opt[0],
                    label: opt[1],
                    cost: opt[2],
                    // reward 只放资源；exp 是事件行自己的字段，不能混在资源包里。
                    reward: Object.fromEntries(Object.entries(opt[3]).filter(([key]) => key !== 'exp')),
                    blueprintIds: [],
                    exp: opt[3].exp ?? Math.round(level * 4),
                })),
            });
        }

        // ---- 节点与奖励 ----
        const nodes = [];
        let nodeIndex = 0;
        const scale = (base) => Math.round(base * (1 + level * 0.12));
        const addNode = (kind, enemyIds, reward, blueprintIds, exp) => {
            nodeIndex += 1;
            const id = `n${String(nodeIndex).padStart(2, '0')}`;
            nodes.push({ id, kind, enemyIds, reward, blueprintIds, exp });
            return id;
        };
        const battleNodeId = addNode('battle', [enemyRows[0].id, enemyRows[1].id],
            { silver: scale(90), food: 4, wood: scale(24), iron: scale(8) }, [], scale(110));
        const eventNodeId = addNode('event', [], {}, [], 0);
        const eliteNodeId = addNode('elite', [enemyRows[2].id, enemyRows[0].id],
            { silver: scale(150), food: 6, wood: scale(36), iron: scale(16) }, [], scale(170));
        const chestNodeId = addNode('chest', [],
            { silver: scale(80), wood: scale(35), iron: scale(24), blueprint: 1 }, [], 0);
        const bossNodeId = addNode('boss', [bossId],
            { silver: scale(300), food: 12, wood: scale(70), iron: scale(35), blueprint: 2 }, [], scale(300));

        // ---- 网格内容格 ----
        const gridCells = [];
        const typeToNode = {
            battle: battleNodeId, elite: eliteNodeId, event: eventNodeId,
            chest: chestNodeId, boss: bossNodeId,
        };
        for (const f of fixed) {
            const cell = { x: f.x, y: f.y, type: f.type, reward: {}, blueprintIds: [], exp: 0 };
            if (typeToNode[f.type]) {
                const node = nodes.find((n) => n.id === typeToNode[f.type]);
                cell.nodeId = node.id;
                cell.reward = { ...node.reward };
                cell.blueprintIds = node.blueprintIds.slice();
                cell.exp = node.exp;
                if (f.type === 'battle' || f.type === 'elite' || f.type === 'boss') {
                    cell.enemyIds = node.enemyIds.slice();
                }
                if (f.type === 'event') {
                    cell.eventId = eventIds[0];
                }
            }
            gridCells.push(cell);
        }
        // 入口与 Boss 各只留一个（底图里若有多个，取第一个）。
        const dedupe = (type) => {
            const list = gridCells.filter((c) => c.type === type);
            for (let i = 1; i < list.length; i += 1) {
                const c = list[i];
                c.type = 'empty';
                delete c.nodeId;
                delete c.enemyIds;
                delete c.eventId;
            }
        };
        dedupe('entry');
        dedupe('boss');

        // ---- 固定奇物来源 ----
        const curios = info.curios.split('、').map((s) => s.trim()).filter(Boolean);
        for (const [x, y, herb] of [[3, 7, 2], [9, 3, 3]]) {
            if (wallKeys.has(`${x},${y}`) || gridCells.some(c => c.x === x && c.y === y)) {
                throw new Error(`草药格冲突 ${scene.id} ${x},${y}`);
            }
            gridCells.push({x, y, type: 'herb', reward: {herb}, blueprintIds: [], exp: 0});
        }
        const bossAnchor = gridCells.find((c) => c.type === 'boss');
        const chestAnchor = gridCells.find((c) => c.type === 'chest');
        const anchorCells = [bossAnchor, chestAnchor];
        curios.forEach((name, i) => {
            const item = equipment.find((e) => e.name === name);
            const anchor = anchorCells[i];
            if (item && anchor) {
                anchor.uniqueItemId = item.id;
            }
            if (item) {
                item.sourceMapId = scene.id;
            }
        });

        const mapRow = {
            id: scene.id,
            estate: maps.find(m => m.id === scene.id)?.estate,
            name: info.name,
            order: scene.order,
            recommendedLevel: level,
            recommendedPower: Math.round(9000 * Math.pow(1.55, level / 8)),
            foodCost: 2 + Math.floor(level / 8),
            unlock: { bossMapId: previousMapId(scene.id) },
            bossEnemyId: bossId,
            nodes,
            objective: {
                main: { text: `击败${info.boss}，完成${info.name}主线`, hint: info.mechanic, kind: 'boss', target: bossId },
                full: { text: `走遍${info.name}，取得全部固定奖励` },
                mechanic: { name: info.mechanic, text: info.firstClear },
            },
            grid: {
                width: grid.width,
                height: grid.height,
                cells: gridCells,
                // wallKeys 里是「还站着的墙」：被主路径拆掉的不再出现在地图里。
                walls: walls.filter((w) => wallKeys.has(`${w.x},${w.y}`)),
                shufflePool: { empty: 700, battle: 120, event: 80, herb: 40, forage: 40, chest: 20 },
                eventPool: eventIds,
                loot: {
                    battle: [{ reward: { silver: scale(30), food: 1, wood: scale(6), iron: scale(3) }, exp: scale(40) }],
                    elite: [{ reward: { silver: scale(60), food: 2, wood: scale(12), iron: scale(6) }, exp: scale(80) }],
                    chest: [{ reward: { silver: scale(20), wood: scale(8), iron: scale(4) }, exp: 0 }],
                    mine: [{ reward: { wood: scale(6), iron: scale(3) }, exp: 0 }],
                    herb: [{ reward: { herb: 1 }, exp: 0 }],
                    forage: [{ reward: { ingredient: 2 }, exp: 0 }],
                },
            },
        };
        nextMaps.push(mapRow);
        console.log(`生成场景 ${scene.id} ${info.name}：${grid.width}×${grid.height}，内容格 ${gridCells.length}，墙 ${mapRow.grid.walls.length}，推荐等级 ${level}`);
    }

    // 奇物来源补全：总表给了每张图的固定奇物，没落地的按名称对上。
    for (const scene of SCENES) {
        const info = table.overview[scene.key];
        if (!info) {
            continue;
        }
        const curios = info.curios.split('、').map((s) => s.trim()).filter(Boolean);
        for (const name of curios) {
            const item = equipment.find((e) => e.name === name);
            if (item && !item.sourceMapId) {
                item.sourceMapId = scene.id;
            }
        }
    }

    nextMaps.sort((a, b) => a.order - b.order);
    validate(nextMaps, nextEnemies, nextEvents, nextSkills, equipment);
    writeJson(path.join(CONFIG_DIR, 'map.json'), nextMaps);
    writeJson(path.join(CONFIG_DIR, 'enemy.json'), nextEnemies);
    writeJson(path.join(CONFIG_DIR, 'event.json'), nextEvents);
    writeJson(path.join(CONFIG_DIR, 'skill.json'), nextSkills);
    writeJson(path.join(CONFIG_DIR, 'equipment.json'), equipment);
}

/** 生成结果的静态校验：数量、id 唯一、引用不悬空。 */
function validate(maps, enemies, events, skills, equipment) {
    const problems = [];
    if (maps.length !== 8) {
        problems.push(`场景数 ${maps.length} ≠ 8`);
    }
    const mapIds = maps.map((m) => m.id);
    if (new Set(mapIds).size !== mapIds.length) {
        problems.push('场景 id 重复');
    }
    const orders = maps.map((m) => m.order).sort((a, b) => a - b);
    for (let i = 0; i < orders.length; i += 1) {
        if (orders[i] !== i + 1) {
            problems.push(`场景顺序不连续：${orders.join(',')}`);
        }
    }
    const enemyIds = new Set(enemies.map((e) => e.id));
    if (enemyIds.size !== enemies.length) {
        problems.push('敌人 id 重复');
    }
    const skillIds = new Set(skills.map((s) => s.id));
    if (skillIds.size !== skills.length) {
        problems.push('技能 id 重复');
    }
    const eventIds = new Set(events.map((e) => e.id));
    if (eventIds.size !== events.length) {
        problems.push('事件 id 重复');
    }
    for (const map of maps) {
        if (!enemyIds.has(map.bossEnemyId)) {
            problems.push(`${map.id} 的 Boss ${map.bossEnemyId} 不存在`);
        }
        if (!map.grid || map.grid.cells.length === 0) {
            problems.push(`${map.id} 没有网格内容格`);
        }
        if (!map.grid.cells.some((c) => c.type === 'entry')) {
            problems.push(`${map.id} 没有入口格`);
        }
        if (!map.grid.cells.some((c) => c.type === 'boss')) {
            problems.push(`${map.id} 没有 Boss 格`);
        }
        for (const node of map.nodes) {
            for (const id of node.enemyIds) {
                if (!enemyIds.has(id)) {
                    problems.push(`${map.id}/${node.id} 引用了不存在的敌人 ${id}`);
                }
            }
        }
        for (const id of map.grid.eventPool) {
            if (!eventIds.has(id)) {
                problems.push(`${map.id} 的事件池引用了不存在的事件 ${id}`);
            }
        }
        for (const cell of map.grid.cells) {
            if (cell.uniqueItemId && !equipment.some((e) => e.id === cell.uniqueItemId)) {
                problems.push(`${map.id} 的格子引用了不存在的奇物 ${cell.uniqueItemId}`);
            }
        }
    }
    for (const enemy of enemies) {
        if (!skillIds.has(enemy.basicSkillId)) {
            problems.push(`${enemy.id} 的普攻 ${enemy.basicSkillId} 不存在`);
        }
        for (const id of enemy.skillIds) {
            if (!skillIds.has(id)) {
                problems.push(`${enemy.id} 的技能 ${id} 不存在`);
            }
        }
    }
    if (problems.length > 0) {
        throw new Error(`场景生成校验失败：\n  - ${problems.join('\n  - ')}`);
    }
    console.log(`场景校验通过：${maps.length} 张图 / 敌人 ${enemies.length} / 事件 ${events.length} / 技能 ${skills.length}`);
}

main();
