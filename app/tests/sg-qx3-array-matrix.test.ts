/**
 * QX3-c 阵法对照矩阵（2B）。默认跳过；SG_QX3_MATRIX=1 时运行，
 * 结果写 docs/evidence/2026-12-19-质量复核/qx3-array-matrix/（重跑 -r2 另存，不覆盖）。
 *
 * 三支队伍（首发 / 替补续航 / 后排输出）× 七个遭遇（虎牢 Boss、赤壁 Boss、南中普通遭遇、
 * 塔 150/650/1150/1500）× 四阵（平/鱼鳞/锋矢/雁行），共 84 组；每队每场再跑一组「只改站位」对照。
 * 每场按对应进度固定养成、装备、站位、敌情与种子；留存胜负、倒地、余血、用时与前后排承伤，
 * 另按阵法规则做方向核对，并复现 12-18 文档的虎牢种子 77 换位翻盘。
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { config, newWorld, reopen } from './sg-testkit';
import { rehearse, battleReview } from '../assets/scripts/standalone/domain/battle';
import { equipProblem } from '../assets/scripts/standalone/domain/weaponRules';
import { tacticReport } from '../assets/scripts/standalone/domain/fieldTactics';
import { guardRun } from '../assets/scripts/standalone/domain/tower';
import { buildNodeBattle, buildTowerBattle } from '../assets/scripts/standalone/domain/battle-adapter';
import type { BattleInit, ArrayStyle } from '../assets/scripts/standalone/contract/battle';

const ROOT = resolve(__dirname, '..', '..');
const OUT = join(ROOT, 'docs', 'evidence', '2026-12-19-质量复核', 'qx3-array-matrix');
const run = process.env.SG_QX3_MATRIX === '1';
const KEY = 'sgcity.save.main';
const BASE_NOW = 1764547200000;
const STYLES: ArrayStyle[] = ['plain', 'scale', 'arrow', 'wing'];
const STYLE_NAMES: Record<ArrayStyle, string> = { plain: '平阵', scale: '鱼鳞', arrow: '锋矢', wing: '雁行' };

const writeOnce = (name: string, data: string): string => {
    let p = join(OUT, name);
    if (existsSync(p)) {
        const dot = name.lastIndexOf('.');
        const base = dot > 0 ? name.slice(0, dot) : name;
        const ext = dot > 0 ? name.slice(dot) : '';
        let n = 2;
        do { p = join(OUT, `${base}-r${n}${ext}`); n += 1; } while (existsSync(p));
    }
    writeFileSync(p, data);
    return p;
};

/** 三支对照队（六槽）。front = 前三槽。 */
const TEAMS: Array<{ id: string; label: string; slots: Array<string | null> }> = [
    { id: 'core', label: '首发', slots: ['H001', 'H008', 'h10001', 'H014', 'H140', null] },
    { id: 'sustain', label: '替补续航', slots: ['H001', 'H004', 'h10001', 'H014', 'H035', 'H140'] },
    { id: 'rear', label: '后排输出', slots: ['H001', 'H008', 'h10001', 'R1', 'R2', 'R3'] },
];

/** 后排输出队的弓/谋替补：从酒馆池按资质与等级确定性地挑。 */
function rearPicks(): string[] {
    return config.heroes
        .filter(h => h.acquire === 'tavern' && (h.classId === 'archer' || h.classId === 'strategist')
            && !['h10001', 'H014', 'H140'].includes(h.id))
        .sort((a, b) => (a.requiredTavernLevel ?? 1) - (b.requiredTavernLevel ?? 1) || a.id.localeCompare(b.id))
        .slice(0, 3)
        .map(h => h.id);
}

/** 按队伍与目标等级构造一个世界：全队定级、白武器 + 白甲、定进阶，装备用 equipProblem 校验可穿。 */
function buildTeamWorld(teamSlots: Array<string | null>, level: number, opts: { jades?: Array<{ hero: string }> } = {}): ReturnType<typeof newWorld> {
    // unlockAllMaps：矩阵按「对应进度」只固定养成与装备，不重走解锁链。
    const world = newWorld({ startNow: BASE_NOW + 7 * 86400000, unlockAllMaps: true });
    const raw = JSON.parse(world.storage.get(KEY)!);
    const st = raw.state as {
        heroes: Record<string, Record<string, unknown>>;
        formation: Array<string | null>;
        squads: Array<{ id: string; slots: Array<string | null>; arrayStyle?: string }>;
        items: Record<string, Record<string, unknown>>;
        nextItemSeq: number;
    };
    let seq = 1;
    const weapons = config.equipment.filter(e => e.slot === 'weapon' && e.quality === 1);
    const armor = config.equipment.filter(e => e.slot === 'armor' && e.quality === 1);
    const picks = rearPicks();
    const resolved = teamSlots.map(s => (s === 'R1' ? picks[0] : s === 'R2' ? picks[2] ?? picks[1] : s === 'R3' ? picks[1] : s));
    for (const id of resolved) {
        if (!id) continue;
        const uid = `hero:${id}`;
        const row = config.heroes.find(h => h.id === id)!;
        st.heroes[uid] = {
            uid, heroId: id, level, exp: 0, promotion: 1,
            equipment: {}, aptitudeTier: row.aptitudeTier ?? 3,
            professionId: row.classId, professionRank: 0,
        };
    }
    st.formation = resolved.map(id => id ? `hero:${id}` : null);
    while (st.formation.length < 6) st.formation.push(null);
    // 白武器与白甲：可穿即配。
    for (const uid of st.formation.filter(Boolean) as string[]) {
        const hero = st.heroes[uid] as { heroId: string; equipment: Record<string, string> };
        const w = weapons.find(x => !equipProblem(config, hero.heroId, x));
        if (w) {
            const itemUid = `item:m:${seq++}`;
            st.items[itemUid] = { uid: itemUid, blueprintId: w.id, enhanceLevel: 0, affixes: [], createdSeq: seq };
            hero.equipment.weapon = itemUid;
        }
        const a = armor.find(x => !equipProblem(config, hero.heroId, x));
        if (a) {
            const itemUid = `item:m:${seq++}`;
            st.items[itemUid] = { uid: itemUid, blueprintId: a.id, enhanceLevel: 0, affixes: [], createdSeq: seq };
            hero.equipment.armor = itemUid;
        }
    }
    // 周仓镶涿郡兵玉（虎牢种子 77 复现用）。
    for (const jade of opts.jades ?? []) {
        (st.heroes[`hero:${jade.hero}`] as { weaponJadeMapId?: string }).weaponJadeMapId = 'map-01';
    }
    st.squads[0].slots = st.formation.slice();
    world.storage.set(KEY, JSON.stringify(raw));
    world.session = reopen(world);
    return world;
}

/** 野外指定格战斗的 BattleInit：进图、拨种子、走到目标格。 */
function expeditionCellInit(world: ReturnType<typeof newWorld>, mapId: string, seed: number, x: number, y: number): BattleInit {
    const s = world.session;
    expectStart(s, mapId);
    const env = JSON.parse(world.storage.get(KEY)!);
    (env.state as { expedition: { seed: number; attempt: number } }).expedition.seed = seed;
    (env.state as { expedition: { attempt: number } }).expedition.attempt = 1;
    world.storage.set(KEY, JSON.stringify(env));
    world.session = reopen(world);
    const env2 = JSON.parse(world.storage.get(KEY)!);
    const exp2 = (env2.state as { expedition: Record<string, unknown> }).expedition;
    exp2.pos = { x, y: y + 1 };
    exp2.visible = [`${x},${y + 1}`, `${x},${y}`];
    exp2.rations = 60;
    world.storage.set(KEY, JSON.stringify(env2));
    world.session = reopen(world);
    const moved = world.session.moveTo(x, y);
    if (!moved.ok || !moved.value.settlementKey) throw new Error(`${mapId}(${x},${y}) 推进失败：` + (!moved.ok ? moved.code : '非战斗格'));
    const init = world.session.nodeBattle();
    if (!init) throw new Error(`${mapId}(${x},${y}) 战斗装配失败`);
    return init;
}

/** 野外 Boss 战的 BattleInit：进图、拨种子、走到 Boss 格。 */
function expeditionBossInit(world: ReturnType<typeof newWorld>, mapId: string, seed: number): BattleInit {
    const boss = config.maps.find(m => m.id === mapId)!.grid!.cells.find(c => c.type === 'boss')!;
    return expeditionCellInit(world, mapId, seed, boss.x, boss.y);
}

function expectStart(s: ReturnType<typeof newWorld>['session'], mapId: string): void {
    const r = s.startExpedition(mapId);
    if (!r.ok) throw new Error('进入 ' + mapId + ' 失败：' + r.code + ' ' + r.message);
}

/** 塔守关战 BattleInit。 */
function towerInit(world: ReturnType<typeof newWorld>, floor: number): BattleInit {
    const s = world.session;
    const guard = guardRun(config, floor, 0, s.state.formation, s.state.squads[0].arrayStyle as ArrayStyle ?? 'plain', s.state.settlements);
    if (!guard) throw new Error('塔 ' + floor + ' 守关不可用');
    const init = buildTowerBattle({ ...s.state, tower: { ...s.state.tower, floorRun: guard.run, pendingSettlementKey: guard.key } }, config);
    if (!init) throw new Error('塔 ' + floor + ' 战斗装配失败');
    return init;
}

interface Row {
    team: string; encounter: string; style: ArrayStyle; swapped: boolean;
    outcome: string; ticks: number; hp: number; downs: number;
    frontTaken: number; backTaken: number; frontDealt: number; backDealt: number;
    /** 普攻（非技能/非 dot）对我方前排/后排的每次均伤：阵法修正是按次千分比，聚合总量会被时长稀释。 */
    normalFrontHits: number; normalFrontSum: number; normalBackHits: number; normalBackSum: number;
    restrain: number; restrainTaken: number; synergy: number;
}

/** 对一份 BattleInit 跑四阵并记前后排承伤。 */
function runFourStyles(init: BattleInit, team: string, encounter: string, swapped: boolean): Row[] {
    const rows: Row[] = [];
    for (const style of STYLES) {
        const battle: BattleInit = { ...init, allies: init.allies.map(a => ({ ...a, arrayStyle: style })) };
        const run = rehearse(battle, []);
        const { outcome, ticks, allyHpPermille, unitStats } = run.summary;
        const downs = (unitStats ?? []).reduce((n, u) => n + (u.side === 'ally' ? u.downedCount : 0), 0);
        // 空槽和统计行顺序都不影响归属，按实际参战槽位划分前后排。
        const slotOf = new Map(init.allies.map(a => [a.uid, a.slot]));
        let frontTaken = 0;
        let backTaken = 0;
        let frontDealt = 0;
        let backDealt = 0;
        (unitStats ?? []).filter(u => u.side === 'ally').forEach(u => {
            const slot = slotOf.get(u.uid);
            if (slot === undefined) throw new Error('缺少参战槽位 ' + u.uid);
            if (slot < 3) { frontTaken += u.damageTaken; frontDealt += u.damageDealt; }
            else { backTaken += u.damageTaken; backDealt += u.damageDealt; }
        });
        const report = tacticReport(battle, run.events);
        // 普攻均伤：阵法修正在 damage 事件的普攻次上按千分比生效，按次均伤才反映得出方向。
        let normalFrontHits = 0;
        let normalFrontSum = 0;
        let normalBackHits = 0;
        let normalBackSum = 0;
        for (const e of run.events) {
            if (e.type !== 'damage') continue;
            const d = e.data as { kind?: string; target?: string; amount?: number; shieldAbsorbed?: number };
            if (!d || d.kind !== 'attack' || !d.target) continue;
            const idx = slotOf.get(d.target);
            if (idx === undefined) continue;
            const hit = (d.amount ?? 0) + (d.shieldAbsorbed ?? 0);
            if (idx < 3) { normalFrontHits += 1; normalFrontSum += hit; }
            else { normalBackHits += 1; normalBackSum += hit; }
        }
        rows.push({ team, encounter, style, swapped, outcome, ticks, hp: allyHpPermille,
            downs, frontTaken, backTaken, frontDealt, backDealt,
            normalFrontHits, normalFrontSum, normalBackHits, normalBackSum,
            restrain: report.dealt, restrainTaken: report.taken,
            synergy: Array.from(report.activity.values()).reduce((sum, n) => sum + n, 0) });
    }
    return rows;
}

/** 虎牢种子 77：12-18 文档的换位翻盘复现。两个编队各建各的世界——只改 uid 不换属性是无效对照。 */
function hulaoFlip(): { original: string; swapped: string } {
    const docTeam = ['h10001', 'H008', 'H001', 'H014', 'H140', null];
    const swappedTeam = ['H001', 'H008', 'h10001', 'H014', 'H140', null];
    const side = (slots: Array<string | null>) => {
        const world = buildTeamWorld(slots, 12, { jades: [{ hero: 'H001' }] });
        const init = expeditionBossInit(world, 'map-02', 77);
        const run = rehearse({ ...init, allies: init.allies.map(a => ({ ...a, arrayStyle: 'plain' as const })) }, []);
        return run.summary.outcome;
    };
    return { original: side(docTeam), swapped: side(swappedTeam) };
}

describe('QX3-c · 阵法对照矩阵', () => {
    it.skipIf(!run)('84 组对照 + 站位对照 + 规则方向核对 + 虎牢种子 77 翻盘', () => {
        mkdirSync(OUT, { recursive: true });
        // 虎牢种子 77：原位（关羽前排）平阵应败，换位（周仓前排）平阵应胜——12-18 文档实测。
        const flip = hulaoFlip();
        expect(flip.original).toBe('lose');
        expect(flip.swapped).toBe('win');

        const ENCOUNTERS: Array<{ id: string; label: string; level: number; kind: 'expedition' | 'tower';
            mapId?: string; floor?: number; seed?: number; cell?: [number, number] }> = [
            { id: 'hulao', label: '虎牢 Boss', level: 12, kind: 'expedition', mapId: 'map-02', seed: 77 },
            { id: 'chibi', label: '赤壁 Boss', level: 20, kind: 'expedition', mapId: 'map-03', seed: 3 },
            { id: 'nanzhong-normal', label: '南中普通遭遇', level: 30, kind: 'expedition', mapId: 'map-07', seed: 11, cell: [2, 6] },
            { id: 'tower-150', label: '塔 150', level: 28, kind: 'tower', floor: 150 },
            { id: 'tower-650', label: '塔 650', level: 45, kind: 'tower', floor: 650 },
            { id: 'tower-1150', label: '塔 1150', level: 55, kind: 'tower', floor: 1150 },
            { id: 'tower-1500', label: '塔 1500', level: 60, kind: 'tower', floor: 1500 },
        ];
        const rows: Row[] = [];
        for (const enc of ENCOUNTERS) {
            for (const team of TEAMS) {
                const world = buildTeamWorld(team.slots, enc.level);
                const init = enc.kind === 'expedition'
                    ? (enc.cell
                        ? expeditionCellInit(world, enc.mapId!, enc.seed ?? 1, enc.cell[0], enc.cell[1])
                        : expeditionBossInit(world, enc.mapId!, enc.seed ?? 1))
                    : towerInit(world, enc.floor!);
                if (!init?.allies.length) throw new Error(enc.id + ' 装配失败');
                if (enc.id === 'nanzhong-normal') {
                    const foes = init.enemies.map(e => e.uid.split(':')[0]);
                    expect(foes).toContain('e0701');
                    expect(foes).toContain('e0702');
                }
                rows.push(...runFourStyles(init, team.label, enc.label, false));
                // 按真实槽位换人。缺人、重复或未换位均应使对照失败。
                const a0 = init.allies.find(a => a.slot === 0);
                const a3 = init.allies.find(a => a.slot === 3);
                if (!a0 || !a3 || a0.uid === a3.uid) throw new Error('缺少可交换的前后排单位');
                const moved: BattleInit = { ...init, allies: init.allies.map(a =>
                    a.slot === 0 ? { ...a3, slot: 0 } : a.slot === 3 ? { ...a0, slot: 3 } : a) };
                expect(moved.allies.find(a => a.uid === a0.uid)?.slot).toBe(3);
                expect(moved.allies.find(a => a.uid === a3.uid)?.slot).toBe(0);
                rows.push(...runFourStyles(moved, team.label, enc.label, true));
            }
        }
        writeOnce('matrix.json', JSON.stringify({ teams: TEAMS.map(t => ({ ...t, slots: t.slots.map(s =>
            s === 'R1' ? rearPicks()[0] : s === 'R2' ? rearPicks()[2] ?? rearPicks()[1] : s === 'R3' ? rearPicks()[1] : s) })),
            rows }, null, 2) + '\n');
        const real = rows;
        expect(real).toHaveLength(168);
        expect(new Set(real.map(r => [r.team, r.encounter, r.style, r.swapped].join('/'))).size).toBe(168);
        const pairs = real.filter(r => !r.swapped).map(original => {
            const swapped = real.find(r => r.swapped && r.team === original.team &&
                r.encounter === original.encounter && r.style === original.style);
            if (!swapped) throw new Error('缺少同阵换位对照');
            return { original, swapped };
        });
        const positionChanges = pairs.filter(({ original: a, swapped: b }) =>
            a.outcome !== b.outcome || a.downs !== b.downs || a.hp !== b.hp || a.ticks !== b.ticks);
        const positionFlips = pairs.filter(({ original, swapped }) => original.outcome !== swapped.outcome);
        const positions = real.filter(r => r.style === 'plain');
        const styleFlips = positions.filter(base => real.some(r => r.team === base.team &&
            r.encounter === base.encounter && r.swapped === base.swapped && r.outcome !== base.outcome));
        expect(pairs).toHaveLength(84);
        expect(positions).toHaveLength(42);
        expect(positionChanges.length).toBeGreaterThan(0);
        // 按实现的阵法规则核对方向（effects.ts：鱼鳞前排受普攻-12%/后排+12%；锋矢前排普攻与受普攻+12%；
        // 雁行后排普攻+15%/前排受普攻+10%）。修正按普攻次生效，用「每次普攻均伤」对照才不被战斗时长稀释。
        const nAvg = (style: ArrayStyle, side: 'front' | 'back') => {
            const rowsOf = real.filter(r => r.style === style && !r.swapped);
            const hits = rowsOf.reduce((n, r) => n + (side === 'front' ? r.normalFrontHits : r.normalBackHits), 0);
            const sum = rowsOf.reduce((n, r) => n + (side === 'front' ? r.normalFrontSum : r.normalBackSum), 0);
            return hits ? Math.round(sum / hits) : 0;
        };
        const notes: string[] = [];
        const d = (label: string, a: number, b: number, expect: '低' | '高', rule: string) =>
            notes.push(`${label}：${a} vs 平阵 ${b}（${expect === '低' ? (a < b ? '更低 ✓' : '更高 ✗') : (a > b ? '更高 ✓' : '更低 ✗')}，${rule}）`);
        d('鱼鳞前排每次普攻承伤', nAvg('scale', 'front'), nAvg('plain', 'front'), '低', '前排受普攻 −12%');
        d('鱼鳞后排每次普攻承伤', nAvg('scale', 'back'), nAvg('plain', 'back'), '高', '后排受普攻 +12%');
        d('锋矢前排每次普攻承伤', nAvg('arrow', 'front'), nAvg('plain', 'front'), '高', '前排受普攻 +12%');
        d('雁行前排每次普攻承伤', nAvg('wing', 'front'), nAvg('plain', 'front'), '高', '前排受普攻 +10%');
        writeOnce('summary.md', [
            '# QX3-c 阵法对照矩阵', '',
            `- ${real.length} 个不同组合，覆盖 ${ENCOUNTERS.length} 场 × ${TEAMS.length} 队 × 4 阵 × 2 种站位。`,
            `- 同阵换位 ${pairs.length} 对，${positionChanges.length} 对的战果、倒地、余血或用时有变化，${positionFlips.length} 对战果变化。`,
            `- 固定队伍、敌情、站位后，${positions.length} 组中有 ${styleFlips.length} 组因阵法不同而战果不同。`,
            '- 独立复现虎牢种子 77，平阵下关羽在首位时败，周仓在首位时胜。',
            '- 以下均伤只统计原站位，方向核对不用于反推倍率。', ...notes.map(n => `  - ${n}`), '',
        ].join('\n'));
        expect(nAvg('scale', 'front')).toBeLessThan(nAvg('plain', 'front'));
        expect(nAvg('scale', 'back')).toBeGreaterThan(nAvg('plain', 'back'));
        expect(nAvg('arrow', 'front')).toBeGreaterThan(nAvg('plain', 'front'));
        expect(nAvg('wing', 'front')).toBeGreaterThan(nAvg('plain', 'front'));
        expect(real.some(r => r.restrain > 0)).toBe(true);
        expect(real.some(r => r.synergy > 0)).toBe(true);
    });
});
