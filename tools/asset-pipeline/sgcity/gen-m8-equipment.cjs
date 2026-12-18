// M8 装备生成器：按《装备与专属装备配置总表 v2.2》补齐 15 套防具与 120 款彩色专武。
//
// 现有 equipment.json 只有 38 行：13 奇物 + 3 套普通/红装防具 + 少量武器。
// 这里从 Markdown 总表读取 15 套四件防具的准确名称与红装层号，
// 再从 §6.3～6.7 读取 60 名绝世/封神的武器与战马名称，生成可重复的配置。
//
// 幂等：脚本保留奇物与现有关卡/塔首通引用，只重建生成的装备行。
//
// 用法：node tools/asset-pipeline/sgcity/gen-m8-equipment.cjs [--dry]
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const CONFIG = path.join(ROOT, 'shared-config', 'sgcity');
const TABLE = path.join(ROOT, 'docs', '三国模拟城池-装备与专武配置总表-v1.md');
const DRY = process.argv.includes('--dry');

const QUALITY_BY_SET = {
    'SET-YIYONG': 1, 'SET-YOULIE': 1, 'SET-RENXIN': 1,
    'SET-POZHEN': 2, 'SET-JIANSHOU': 2, 'SET-JIFENG': 2,
    'SET-CHIBI': 3, 'SET-DUCHAO': 3, 'SET-TIANCE': 3,
    'SET-WUSHUANG': 4, 'SET-BUMIE': 4, 'SET-HUANYING': 4,
    'SET-FENTIAN': 5, 'SET-SHENJI': 5, 'SET-ZHENGUO': 5,
};
const TOWER_FLOORS = {
    '离火盔': 'tower-150', '离火道袍': 'tower-200', '焚天绑腿': 'tower-250', '朱雀履': 'tower-300',
    '神机冠': 'tower-650', '八阵法袍': 'tower-700', '神机绑腿': 'tower-750', '天机履': 'tower-800',
    '镇国盔': 'tower-1150', '山河社稷铠': 'tower-1200', '镇国绑腿': 'tower-1250', '社稷靴': 'tower-1300',
};
const TOWER_IDS = {
    '离火盔': 'set-fentian-helm', '离火道袍': 'set-fentian-armor',
    '焚天绑腿': 'set-fentian-legs', '朱雀履': 'set-fentian-boots',
    '神机冠': 'set-shenji-helm', '八阵法袍': 'set-shenji-armor',
    '神机绑腿': 'set-shenji-legs', '天机履': 'set-shenji-boots',
    '镇国盔': 'set-zhenguo-helm', '山河社稷铠': 'set-zhenguo-armor',
    '镇国绑腿': 'set-zhenguo-legs', '社稷靴': 'set-zhenguo-boots',
};
const BASE_STATS = {
    helmet: { hp: 90, atk: 6, def: 30, spd: 2 },
    armor: { hp: 180, atk: 4, def: 42, spd: 1 },
    leggings: { hp: 110, atk: 5, def: 24, spd: 4 },
    boots: { hp: 70, atk: 8, def: 14, spd: 12 },
    weapon: { hp: 0, atk: 32, def: 0, spd: 4 },
    mount: { hp: 120, atk: 10, def: 12, spd: 18 },
};
const QUALITY_MUL = { 1: 1, 2: 1.5, 3: 2.2, 4: 3.2, 5: 4.5, 6: 5.2 };

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, value) {
    if (DRY) {
        console.log(`[dry] ${path.relative(ROOT, file)} → ${value.length} 行`);
        return;
    }
    fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function statsFor(slot, quality, factor = 1) {
    const base = BASE_STATS[slot];
    const mul = QUALITY_MUL[quality] * factor;
    return {
        hp: Math.round(base.hp * mul),
        atk: Math.round(base.atk * mul),
        def: Math.round(base.def * mul),
        spd: Math.round(base.spd * mul),
    };
}

function costFor(quality, slot) {
    const mul = QUALITY_MUL[quality];
    const base = slot === 'weapon' || slot === 'mount' ? 120 : 100;
    return {
        silver: Math.round(base * mul),
        iron: Math.round(18 * mul),
        blueprint: quality >= 4 ? 1 : 0,
    };
}

function enhanceCostFor(quality) {
    return { silver: Math.round(35 * QUALITY_MUL[quality]), iron: Math.round(5 * QUALITY_MUL[quality]) };
}

function decomposeFor(quality) {
    return { iron: Math.max(3, Math.round(6 * QUALITY_MUL[quality])) };
}

/** §3：解析 15 套四件防具。 */
function parseSets() {
    const lines = fs.readFileSync(TABLE, 'utf8').split(/\r?\n/);
    const out = [];
    for (const line of lines) {
        const m = line.match(/^\|\s*`?(SET-[A-Z]+)`?\s+([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|/);
        if (!m) continue;
        const setId = m[1];
        if (!QUALITY_BY_SET[setId]) continue;
        out.push({
            setId,
            name: m[2].trim().split(/\s+/)[0],
            pieces: [m[3].trim(), m[4].trim(), m[5].trim(), m[6].trim()],
        });
    }
    return out;
}

/** §6.3～6.7：解析 60 名绝世/封神的彩武与彩马。 */
function parseSignature() {
    const lines = fs.readFileSync(TABLE, 'utf8').split(/\r?\n/);
    const out = [];
    for (const line of lines) {
        const cells = line.split('|').map((c) => c.trim());
        if (cells.length < 6) continue;
        const weapon = cells[2];
        const mount = cells[4];
        if (!weapon || !mount || weapon === '彩色武器' || mount === '彩色战马') continue;
        const mountMatch = mount.match(/^(.+)（(.+?)型）$/);
        if (!mountMatch) continue;
        const story = (cells[5] || '').replace(/[《》]/g, '').trim();
        out.push({ heroName: cells[1], weapon, mount: mountMatch[1], mountType: mountMatch[2], story });
    }
    return out;
}

function main() {
    const current = readJson(path.join(CONFIG, 'equipment.json'));
    const heroes = readJson(path.join(CONFIG, 'hero.json'));
    const maps = readJson(path.join(CONFIG, 'map.json'));
    const tower = readJson(path.join(CONFIG, 'towerFloor.json'));
    const generated = new Set();

    // 旧的 3 套普通防具（含 tianxia）由总表 15 套覆盖，不再保留；
    // 只保留 13 款奇物、早期武器/军印和塔首通红装夹具。
    // 旧的红装夹具由总表重新生成；但塔首通配置按 id 引用它们，所以先记下引用，
    // 生成器会用完全相同的 id 和层号覆盖，不能改成别的 id。
    // eq-* 是关卡与图鉴引用的蓝图 id，必须原样保留（即便带旧 setId）。
    const keep = current.filter((row) => row.quality === 0
        || (row.id.startsWith('eq-') && !row.unique));
    for (const row of keep) generated.add(row.id);

    // 旧 eq-* 蓝图保留 id 供关卡引用，但清掉旧 setId；
    // 套装归属以总表 15 套为唯一来源。
    const rows = keep.map((row) => row.setId ? { ...row, setId: undefined } : row);
    // 奇物来源由 gen-m8-maps 按总表第 4 章写入；这里沿用当前配置，不重复分配。
    const add = (row) => {
        if (generated.has(row.id)) return;
        generated.add(row.id);
        rows.push(row);
    };

    // ---- 15 套 × 4 件防具 ----
    const sets = parseSets();
    if (sets.length !== 15) throw new Error(`解析到 ${sets.length} 套，应为 15`);
    const slots = ['helmet', 'armor', 'leggings', 'boots'];
    for (const set of sets) {
        const quality = QUALITY_BY_SET[set.setId];
        set.pieces.forEach((name, index) => {
            const slot = slots[index];
            const orange = { 'SET-BUMIE': 4, 'SET-HUANYING': 5, 'SET-WUSHUANG': 6 };
            const source = TOWER_FLOORS[name] || `map-0${orange[set.setId] || quality}`;
            add({
                // 红装的 id 必须与试炼塔首通夹具里已有的引用完全一致。
                id: quality >= 5
                    ? TOWER_IDS[name]
                    : `m8-${set.setId.toLowerCase().replace('set-', '')}-${slot}`,
                name: current.find(e => e.setId === set.setId && e.slot === slot)?.name ?? name,
                armorKind: current.find(e => e.setId === set.setId && e.slot === slot)?.armorKind,
                slot,
                quality,
                stats: statsFor(slot, quality),
                sourceMapId: source,
                forgeCost: costFor(quality, slot),
                enhanceBaseCost: enhanceCostFor(quality),
                decomposeReward: decomposeFor(quality),
                setId: set.setId,
            });
        });
    }

    // ---- 60 人 × 2 件彩色专武 ----
    const signatures = parseSignature();
    if (signatures.length !== 60) throw new Error(`解析到 ${signatures.length} 名彩装武将，应为 60`);
    const stories = signatures.map((s) => s.story);
    if (stories.some((s) => !s)) throw new Error('总表 §6.3～§6.7 有武将缺专属剧情名，无法生成 signatureUnlockId');
    if (new Set(stories).size !== stories.length) throw new Error('专属剧情名重复，signatureUnlockId 必须唯一');
    for (const entry of signatures) {
        const hero = heroes.find((h) => h.name === entry.heroName);
        if (!hero) throw new Error(`找不到武将 ${entry.heroName}`);
        if (hero.aptitudeTier < 4) throw new Error(`${entry.heroName} 低于绝世，不该有彩装`);
        const weaponId = `sig-${hero.id}-weapon`;
        const mountId = `sig-${hero.id}-mount`;
        add({
            id: weaponId,
            name: entry.weapon,
            weaponKind: hero.jobId,
            slot: 'weapon',
            quality: 6,
            stats: statsFor('weapon', 6),
            sourceMapId: `hero:${hero.id}`,
            forgeCost: { silver: 1800, iron: 220, blueprint: 2 },
            enhanceBaseCost: enhanceCostFor(6),
            decomposeReward: {},
            equipmentId: weaponId,
            unique: true,
            ownerHeroId: hero.id,
            unlockCondition: { professionRank: hero.aptitudeTier === 5 ? 3 : 2, workshopLevel: 5, signatureUnlockId: `story:${entry.story}` },
            description: `${entry.heroName} 绑定彩色武器。${entry.weapon}`,
        });
        add({
            id: mountId,
            name: entry.mount,
            slot: 'mount',
            quality: 6,
            stats: statsFor('mount', 6, entry.mountType === '铁骑型' || entry.mountType === '仁心型' ? 1.1 : 1),
            sourceMapId: `hero:${hero.id}`,
            forgeCost: { silver: 1800, iron: 220, blueprint: 2 },
            enhanceBaseCost: enhanceCostFor(6),
            decomposeReward: {},
            equipmentId: mountId,
            unique: true,
            ownerHeroId: hero.id,
            unlockCondition: { professionRank: hero.aptitudeTier === 5 ? 3 : 2, workshopLevel: 5, signatureUnlockId: `story:${entry.story}` },
            description: `${entry.heroName} 绑定彩色战马（${entry.mountType}型）。`,
        });
    }

    validate(rows, sets, signatures, heroes, maps, tower);
    rows.sort((a, b) => a.id.localeCompare(b.id));
    writeJson(path.join(CONFIG, 'equipment.json'), rows);
}

function validate(rows, sets, signatures, heroes, maps, tower) {
    const problems = [];
    const ids = new Set(rows.map((r) => r.id));
    if (ids.size !== rows.length) problems.push('装备 id 重复');
    const setRows = rows.filter((r) => r.setId);
    if (setRows.length !== 60) problems.push(`防具套装件数 ${setRows.length} ≠ 60`);
    for (const set of sets) {
        const pieces = setRows.filter((r) => r.setId === set.setId);
        if (pieces.length !== 4) problems.push(`${set.setId} 只有 ${pieces.length} 件`);
        if (new Set(pieces.map((p) => p.slot)).size !== 4) problems.push(`${set.setId} 槽位重复`);
    }
    const colored = rows.filter((r) => r.quality === 6);
    if (colored.length !== 120) problems.push(`彩色装备 ${colored.length} ≠ 120`);
    const equipmentIds = colored.map((r) => r.equipmentId);
    if (new Set(equipmentIds).size !== 120) problems.push('彩色 equipmentId 重复');
    const owners = new Set(colored.map((r) => r.ownerHeroId));
    if (owners.size !== 60) problems.push(`彩装武将 ${owners.size} ≠ 60`);
    for (const id of owners) {
        const hero = heroes.find((h) => h.id === id);
        if (!hero || hero.aptitudeTier < 4) problems.push(`${id} 没有彩装资格却有彩装`);
        if (colored.filter((r) => r.ownerHeroId === id).length !== 2) problems.push(`${id} 彩装不是两件`);
    }
    const mapIds = new Set(maps.map((m) => m.id));
    const towerSources = new Set(tower.map((t) => `tower-${t.floor}`));
    for (const row of rows) {
        const source = row.sourceMapId || '';
        if (row.quality === 0) continue;
        if (!source.startsWith('hero:') && !mapIds.has(source) && !towerSources.has(source)) {
            problems.push(`${row.id} 引用了不存在的来源 ${source}`);
        }
    }
    if (problems.length > 0) throw new Error(`装备生成校验失败：\n  - ${problems.join('\n  - ')}`);
    console.log(`装备生成校验通过：${rows.length} 行 / 15 套 60 件防具 / 60 人 120 款彩装`);
}

main();
