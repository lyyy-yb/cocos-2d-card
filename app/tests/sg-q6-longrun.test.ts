import { professionTrial } from '../assets/scripts/standalone/domain/lineupTrial';
import { equipProblem } from '../assets/scripts/standalone/domain/weaponRules';
/** S1：固定起点，分别预留下一次建筑费用或优先配装。SG_Q6_STEPS=6000 启用。 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GameState, Result } from '../assets/scripts/standalone/domain';
import { config, expectOk, newWorld, playBattleTraced, stepGrid } from './sg-testkit';
import { battleReview } from '../assets/scripts/standalone/domain/battle';
import { buildNodeBattle, southPairUnit } from '../assets/scripts/standalone/domain/battle-adapter';
import { productionRates } from '../assets/scripts/standalone/domain/production';
import { climbTower } from './sg-tower-route';
import { interleavedRoute } from './sg-interleaved';
import { formationHealth } from '../assets/scripts/standalone/domain/session';

const ROOT = resolve(__dirname, '..', '..');
// 默认运行写临时报告。只有显式传入批次才归档，永不覆盖 A 批。
const batch = process.env.SG_Q6_BATCH;
const auto = process.env.SG_Q6_AUTO === '1';
const battleMode = auto ? 'auto' : 'manual';
if (batch && !/^[a-z0-9-]+$/.test(batch)) throw new Error('无效批次');
// E1：自定义证据目录（仓库内相对路径，只允许字母数字连字符斜杠）。
const evidenceDir = process.env.SG_Q6_DIR;
if (evidenceDir && !/^[a-zA-Z0-9_][a-zA-Z0-9_\/\u4e00-\u9fa5-]*$/.test(evidenceDir)) throw new Error('无效证据目录');
// E1：固定新档起点。saveId 由 now() 派生，起点=基准时间 + seed×1 天；同 seed 完全可复现。
const seedNo = Number(process.env.SG_Q6_SEED ?? 0);
if (!Number.isInteger(seedNo) || seedNo < 0 || seedNo > 999) throw new Error('无效种子');
const lenient = process.env.SG_Q6_LENIENT === '1';
// E2 单因素实验：初始草药 3（默认）→ 5，只动这一个数。
const herbInitial = process.env.SG_Q6_HERB === undefined ? undefined : Number(process.env.SG_Q6_HERB);
if (herbInitial !== undefined && (!Number.isInteger(herbInitial) || herbInitial < 0 || herbInitial > 99)) throw new Error('无效草药数');
const WORLD_BASE = 1764547200000;
const EVIDENCE_DIR = evidenceDir ? join(ROOT, evidenceDir) : batch ? join(ROOT, auto ? 'docs/evidence/2026-12-18-兵种克制阵法与武将协同' : 'docs/evidence/2026-12-17-S7-转职与套装', batch) : join(ROOT, '_tmp', 'q6');
const branchPolicy = process.env.SG_Q6_BRANCH;
const camps = process.env.SG_Q6_CAMPS === '1';
if (branchPolicy && !['first','second','mixed'].includes(branchPolicy)) throw new Error('无效转职策略');
const protectUnlock = process.env.SG_Q6_UNLOCK !== '0';
const springs = process.env.SG_Q6_SPRINGS === '1';
const refit = process.env.SG_Q6_REFIT === '1';
const saveIron = process.env.SG_Q6_SAVE_IRON === '1';
const workers = process.env.SG_Q6_WORKERS === '1';
const healer = process.env.SG_Q6_HEALER === '1';
const MAX_STEPS = Number(process.env.SG_Q6_STEPS ?? 0);
// P0-1 南中连败复现：SG_Q6_SNAP=1 保存三处现场快照（首败前/换人后/同格三败撤退后）与逐步事件流；
// SG_Q6_BASELINE 指向基线 repro 文件，复跑后自动定位首次分歧。输出经 uniqueWrite 落独立文件，重跑不覆盖历史。
const snap = process.env.SG_Q6_SNAP === '1';
const baselinePath = process.env.SG_Q6_BASELINE;
if (baselinePath && !snap) throw new Error('SG_Q6_BASELINE 需与 SG_Q6_SNAP=1 同用');
// P1-2 解锁核对：SG_Q6_UNLOCK_TRACE=1 时按步记录建筑升级、地图解锁与「无可打图」时刻的缺口账
// （各锁图的前置是否满足、建筑差额、升级报价与按现产量的预计备齐分钟数）。
const unlockTrace = process.env.SG_Q6_UNLOCK_TRACE === '1';
// P1-3 培养观察：SG_Q6_OBSERVE=1 时按「寻访/强化/转职优先 × MIX × 种子」独立落盘，
// 记录逐章全名册、转职事件链（首次符合/尝试/成功/失败原因）与省钱策略的推迟步数；
// 放宽「必须转职/必须招募」断言——未通、未转都如实记录，不因未转职中断后续种子。
const observe = process.env.SG_Q6_OBSERVE === '1';
const BUILD_ORDER = ['warehouse', 'tavern', 'manor', 'workshop'];
/** 与正式集成门禁同口径：同一格连败即回城 */
const RETREAT_AFTER_LOSSES = 3;

function attempt<T>(result: Result<T>): boolean {
    return result.ok;
}

interface LongReport {
    steps: number;
    battles: number;
    losses: number;
    waits: number;
    waitedHours: number;
    forged: number;
    promoted: number;
    recruited: number;
    firstClearSteps: Record<string, number>;
    lossMap: Record<string, number>;
    finalMaps: Record<string, string>;
    finalRoster: string[];
    finalResources: Record<string, number>;
}


type Investment = 'search' | 'enhance' | 'profession';
function runLong(reserve: boolean, policy?: Investment) {
    const world = newWorld({ startNow: WORLD_BASE + seedNo * 86400000, herbInitial });
    const mix = process.env.SG_Q6_MIX;
    const route = mix === undefined ? undefined : interleavedRoute(world, Number(mix), auto);
    const jobs: Array<{step:number;uid:string;branch:string}> = [];
    const session = world.session;
    const development: Record<string, unknown> = {};
    const jades: Array<{step:number;mapId:string;uid:string;name:string}> = [];
    const chapter = () => config.maps.find(m => !session.state.maps[m.id].firstCleared)?.id ?? 'end';
    const wornCount = () => session.state.formation.reduce((n, id) =>
        n + (id ? Object.keys(session.state.heroes[id].equipment).length : 0), 0);
    const stock = (state: Readonly<GameState>): Record<string, number> => ({...state.resources, essence: state.essence});
    const initial = stock(session.state);
    let last = initial;
    const gained: Record<string, number> = {};
    const spent: Record<string, number> = {};
    // 按每次落档的库存净变动记账，避免一步多条命令冲抵。
    let pending: Readonly<GameState> | undefined;
    session.subscribe(state => {
        if (policy && state.expedition?.pendingSettlementKey) pending = state;
        const now = stock(state);
        for (const key of Object.keys(initial)) {
            const delta = now[key] - last[key];
            const book = delta > 0 ? gained : spent;
            book[key] = (book[key] ?? 0) + Math.abs(delta);
        }
        last = now;
        // P0-1：南中首败「首败前」现场。战斗待结算落档时暂存信封与结算键；本场获胜即作废；
        // 结算落败的提交里写成文件（此刻 report 还没记账，判定要用 settlements 的实际结果）。
        if (snap) {
            const pending = state.expedition?.pendingSettlementKey;
            if (pending) {
                if (state.expedition!.mapId === 'map-07' && !report.lossMap['map-07']) {
                    preLossEnvelope = world.storage.get('sgcity.save.main') ?? null;
                    preLossKey = pending;
                } else {
                    preLossEnvelope = null;
                    preLossKey = null;
                }
            } else if (preLossEnvelope && preLossKey) {
                if (state.settlements[preLossKey]?.outcome === 'lose') {
                    snapshotFiles.push({kind: 'pre-first-nanzhong-loss',
                        file: writeEnvelopeSnapshot('pre-first-nanzhong-loss', preLossEnvelope)});
                }
                preLossEnvelope = null;
                preLossKey = null;
            }
        }
    });
    const snapshots: Record<string, unknown> = {};
    const byMap: Record<string, number> = {};
    const defeats: Record<string,number> = {};
    // E1 逐图指标：战损（倒地次数）、有效治疗、战败后等待分钟；另记第一次因伤换人。
    const downsByMap: Record<string, number> = {};
    const healByMap: Record<string, number> = {};
    const waitsByMap: Record<string, number> = {};
    let firstSwap: {step:number; map:string; removed:string[]; added:string[]} | null = null;
    let previousFormation: Array<string | null> | null = null;
    // E2 停点记录：每次等待时记下完整处境（草药/食物/银两/队伍等级/伤员/板凳健康），用于定位「第一次必须停下」。
    const stops: Array<Record<string, unknown>> = [];
    const mapEntries: Array<Record<string, unknown>> = [];
    const stopSnapshot = (kind: string, mapId: string, minutes: number) => {
        const st = session.state;
        stops.push({
            step: report.steps, kind, map: mapId, minutes,
            herb: st.resources.herb, food: st.resources.food, silver: st.resources.silver,
            levels: st.formation.filter((u): u is string => !!u).map(u => st.heroes[u].level),
            injured: st.formation.filter(u => u && (st.heroes[u].injured ?? 0) > 0).length,
            benchHealthy: Object.values(st.heroes).filter(h => (h.injured ?? 0) === 0 && !st.formation.includes(h.uid)).length,
        });
    };
    const entrySnapshot = (mapId: string) => {
        const st = session.state;
        const row = config.maps.find(m => m.id === mapId);
        mapEntries.push({
            step: report.steps, map: mapId, recommended: row?.recommendedLevel,
            levels: st.formation.filter((u): u is string => !!u).map(u => st.heroes[u].level),
            herb: st.resources.herb, food: st.resources.food, silver: st.resources.silver,
        });
    };
    const probes: Record<string,unknown> = {};
    const trials: Record<string, unknown> = {};
    let equippedInBattle = 0;
    let replacements = 0;
    const recent: string[] = [];
    const repeatedRoutes: string[][] = [];
    let affordable = 0;
    const snapshot = () => {
        const st = session.state;
        const resources = stock(st);
        for (const key of Object.keys(initial)) {
            expect(initial[key] + (gained[key] ?? 0) - (spent[key] ?? 0)).toBe(resources[key]);
        }
        const heroes = Object.values(st.heroes);
        const worn = (team: typeof heroes) => team.reduce((n,h) => n + Object.values(h.equipment).filter(Boolean).length,0);
        return { step: report.steps, battles: report.battles, losses: report.losses, waitedHours: report.waitedHours,
            operationSeconds: report.steps * 20, resources, gained: {...gained}, spent: {...spent},
            carried: st.expedition?.carried ?? {}, known: st.knownBlueprintIds.length, affordable, forged: report.forged,
            mainWorn: worn(heroes.filter(h => st.formation.includes(h.uid))), allWorn: worn(heroes), equippedInBattle };
    };
    const report: LongReport = {
        steps: 0, battles: 0, losses: 0, waits: 0, waitedHours: 0,
        forged: 0, promoted: 0, recruited: 0,
        firstClearSteps: {}, lossMap: {}, finalMaps: {}, finalRoster: [], finalResources: {},
    };
    const lossesAtNode: Record<string, number> = {};
    let idleSteps = 0;
    // P0-1：复现档机制。快照 = 信封 + 处境元数据；事件流记每步走向；同格重试与撤退重入分计（南中按敌组分列）。
    const snapLabel = (reserve ? 'reserve' : 'gear') + (mix !== undefined ? '-mix' + mix : '') + '-seed' + seedNo;
    const snapped: Record<string, boolean> = {};
    const snapshotFiles: Array<{kind: string; file: string}> = [];
    let preLossEnvelope: string | null = null;
    let preLossKey: string | null = null;
    const events: Array<Record<string, unknown>> = [];
    const battleLog: Array<Record<string, unknown>> = [];
    const retryByFoes: Record<string, number> = {};
    const reentryByFoes: Record<string, number> = {};
    let sameCellRetries = 0;
    let retreatReentries = 0;
    // 按「入图 visit」分计：visit 内再打同格 = 同格重试；离场后（含全军重伤强制回城）再打 = 撤退重入。
    let visitSeq = 0;
    const cellVisit = new Map<string, number>();
    const heroRecord = (uid: string, st: Readonly<GameState>) => {
        const h = st.heroes[uid];
        return {
            uid, hero: h.heroId, level: h.level, promotion: h.promotion, injured: h.injured ?? 0,
            equip: Object.fromEntries(Object.entries(h.equipment)
                .map(([slot, itemUid]) => [slot, st.items[itemUid]?.blueprintId ?? null])),
        };
    };
    const benchOf = (st: Readonly<GameState>) =>
        Object.values(st.heroes).filter(h => !st.formation.includes(h.uid)).map(h => heroRecord(h.uid, st));
    const writeEnvelopeSnapshot = (kind: string, envelope: string): string => {
        const st = (JSON.parse(envelope) as { state: GameState }).state;
        const bench = Object.values(st.heroes).filter(h => !st.formation.includes(h.uid));
        const waitTag = process.env.SG_Q6_SHORT === '1' ? 'w5' : 'w60';
        const meta = {
            kind, wait: waitTag, step: report.steps, map: chapter(),
            formation: st.formation.filter((u): u is string => !!u).map(uid => heroRecord(uid, st)),
            bench: bench.map(h => heroRecord(h.uid, st)),
            resources: {...st.resources}, essence: st.essence,
            rations: st.expedition?.rations ?? null,
            pos: st.expedition?.pos ?? null,
            lossesByMap: {...report.lossMap},
            // P1-1 诊断输入：当时的合法恢复手段与缺口。
            legalActions: {
                herb: st.resources.herb, food: st.resources.food,
                healthyBench: bench.filter(h => (h.injured ?? 0) === 0).length,
                wounded: st.formation.filter((u): u is string => !!u && (st.heroes[u].injured ?? 0) > 0)
                    .map(uid => ({uid, injured: st.heroes[uid].injured ?? 0})),
                canCamp: !!st.expedition && st.resources.food > 0,
                silver: st.resources.silver, iron: st.resources.iron, wood: st.resources.wood,
            },
        };
        const file = uniqueWrite(`snapshot-${snapLabel}-${waitTag}-${kind}.json`,
            JSON.stringify({meta, envelope: JSON.parse(envelope)}, null, 2) + '\n');
        return file;
    };
    const snapshotNow = (kind: string): void => {
        if (!snap || snapped[kind]) return;
        snapped[kind] = true;
        snapshotFiles.push({kind, file: writeEnvelopeSnapshot(kind, world.storage.get('sgcity.save.main')!)});
    };
    // 重跑不覆盖：目标名已存在时追加 -r2/-r3 后缀。
    const uniqueWrite = (file: string, data: string): string => {
        let path = join(EVIDENCE_DIR, file);
        for (let n = 2; existsSync(path); n++) path = join(EVIDENCE_DIR, file.replace(/\.json$/, `-r${n}.json`));
        writeFileSync(path, data);
        return path;
    };
    // P1-2 解锁核对：缺口账。锁图按 order 排，报出建筑差额、升级报价与按现产量预计备齐分钟。
    const unlockLedger: Array<Record<string, unknown>> = [];
    let lastIdleTraceStep = -9;
    const lockedGaps = (): Array<Record<string, unknown>> => {
        const st = session.state;
        const rates = productionRates(st, config, {});
        return config.maps
            .filter(m => !st.maps[m.id]?.unlocked)
            .sort((a, b) => a.order - b.order)
            .map(m => {
                const bossOk = !m.unlock.bossMapId || !!st.maps[m.unlock.bossMapId]?.firstCleared;
                let buildingGap: Record<string, unknown> | null = null;
                if (m.unlock.buildingId && (st.buildings[m.unlock.buildingId] ?? 0) < (m.unlock.buildingLevel ?? 1)) {
                    const need = m.unlock.buildingLevel ?? 1;
                    const cur = st.buildings[m.unlock.buildingId] ?? 0;
                    const quote = session.costOf('building', m.unlock.buildingId);
                    const missing = (quote.ok ? quote.value.missing : {}) as Record<string, number>;
                    const worstMinutes: Array<number> = [];
                    for (const [key, lack] of Object.entries(missing)) {
                        if (!lack || lack <= 0) continue;
                        const rate = rates[key] ?? 0;
                        if (rate <= 0) { worstMinutes.length = 0; worstMinutes.push(Number.NaN); break; }
                        worstMinutes.push((lack / rate) * 60);
                    }
                    const afford = worstMinutes.some(n => Number.isNaN(n)) ? null
                        : worstMinutes.length ? Math.ceil(Math.max(...worstMinutes)) : 0;
                    buildingGap = { buildingId: m.unlock.buildingId, need, current: cur,
                        cost: quote.ok ? quote.value.cost : null, missing, affordMinutes: afford };
                }
                return { mapId: m.id, name: m.name, bossOk, buildingGap };
            });
    };
    const traceIdle = (kind: string): void => {
        if (!unlockTrace || report.steps - lastIdleTraceStep <= 1) return;
        lastIdleTraceStep = report.steps;
        unlockLedger.push({ step: report.steps, kind, map: chapter(), gaps: lockedGaps(),
            resources: { ...session.state.resources } });
    };
    // P1-3：培养观察台账（policy 运行记录）。
    const professionObs: {
        heroes: Record<string, {heroId: string; firstEligibleStep: number; firstTryStep: number | null; firstOkStep: number | null; fails: Array<{step: number; code: string; message: string}>}>;
        savingSteps: { first: number | null; last: number | null; total: number };
        chapterRoster: Array<Record<string, unknown>>;
        buckets?: Record<string, string[]>;
        allClearStep?: number | null;
    } = {
        heroes: {},
        savingSteps: { first: null, last: null, total: 0 },
        chapterRoster: [],
    };
    const trainProfession = () => {
        if (branchPolicy) {
            for (const uid of session.state.formation) {
                if (!uid || session.state.heroes[uid].level < 30 || session.state.heroes[uid].branchId) continue;
                const preview = session.previewProfession(uid)!;
                const alternate = branchPolicy === 'mixed' && jobs.some(j => j.branch === preview.branches[0].id);
                const branch = preview.branches[branchPolicy === 'second' || alternate ? 1 : 0];
                // P1-3：转职事件链——首次符合、首次尝试、首次成功与失败原因逐条落盘。
                const rec = professionObs.heroes[uid] ??= {heroId: session.state.heroes[uid].heroId,
                    firstEligibleStep: report.steps, firstTryStep: null, firstOkStep: null, fails: []};
                if (rec.firstTryStep === null) rec.firstTryStep = report.steps;
                const r = session.changeProfession(uid,branch.id);
                if (r.ok) {
                    if (rec.firstOkStep === null) rec.firstOkStep = report.steps;
                    jobs.push({step:report.steps,uid,branch:branch.id});
                } else if (rec.fails.length === 0 || rec.fails[rec.fails.length - 1].step !== report.steps) {
                    rec.fails.push({step: report.steps, code: r.code, message: r.message});
                }
            }
        }
    };
    for (let step = 0; step < MAX_STEPS; step += 1) {
        if (config.maps.every(m => session.state.maps[m.id].firstCleared)) break;
        report.steps = step + 1;
        const prevBuildings: Record<string, number> = { ...session.state.buildings };
        let prevUnlocked = new Set(config.maps.filter(m => session.state.maps[m.id]?.unlocked).map(m => m.id));

        world.advanceClock(20000);
        session.collectProduction();
        if (policy && process.env.SG_Q6_JADES === '1' && !session.state.expedition?.pendingSettlementKey
            && !session.state.tower.pendingSettlementKey) {
            if (!development.trial && session.state.lastEncounter) {
                const uid = session.state.formation.find(id => id && !session.state.heroes[id].injured);
                if (uid) {
                    const pair = professionTrial(session.state, config, uid, 0);
                    if (pair) development.trial = {step:report.steps, map:session.state.lastEncounter.mapId,
                        uid, level:session.state.heroes[uid].level, enemy:pair.enemy, paths:pair.results};
                }
            }
            for (const m of config.maps) {
                if (!m.weaponJade || !session.state.maps[m.id]?.firstCleared || jades.some(j=>j.mapId===m.id)) continue;
                const uid = session.state.formation.find(id => id && session.state.heroes[id].equipment.weapon
                    && !session.state.heroes[id].weaponJadeMapId && !session.state.heroes[id].injured);
                if (!uid) continue;
                expectOk(session.setWeaponJade(uid, m.id), '镶玉');
                jades.push({step:report.steps, mapId:m.id, uid, name:m.weaponJade.name});
                development.jades = jades;
            }
        }
        const late = session.state.maps['map-06'].firstCleared;
        if (late && workers) {
            const max = session.getManorView().maxWorkers;
            if (session.state.manor.workers.iron !== max) expectOk(session.assignManorWorkers({iron:max}), '增派铁工');
        }
        const day = new Date(world.now());
        const today = [day.getFullYear(), String(day.getMonth()+1).padStart(2,'0'), String(day.getDate()).padStart(2,'0')].join('-');
        if (session.state.tavern.lastAutoRefreshDate !== today) expectOk(session.refreshTavern('daily'), '跨日换组');
        const upgrade = () => {
            for (const id of ['workshop', ...BUILD_ORDER.filter(x => x !== 'workshop')]) session.upgradeBuilding(id);
        };
        const saving = !!branchPolicy && session.state.formation.some(uid => uid
            && session.state.heroes[uid].level >= 26 && !session.state.heroes[uid].branchId);
        // P1-3：省钱策略的推迟步数（升级/打造/进阶都让位于首笔转职费用）。
        if (observe && saving) {
            professionObs.savingSteps.total += 1;
            professionObs.savingSteps.last = report.steps;
            if (professionObs.savingSteps.first === null) professionObs.savingSteps.first = report.steps;
        }
        if (reserve && !saving) upgrade();
        // D3 只通过正式命令投入。固定目标孙乾，三组均不直接招他，避免用首组免费候选代替寻访成本。
        if (policy && !development.hired && (policy === 'search'
            || (policy === 'enhance' && development.enhanced) || (policy === 'profession' && jobs.length))) {
            if (session.state.buildings.tavern < 2) session.upgradeBuilding('tavern');
            const price = session.searchPrice('H035');
            const hired = session.searchHero('H035');
            if (hired.ok) {
                expectOk(session.setTrainee(hired.value.uid), '安排孙乾见习');
                development.hired = {step:report.steps, map:chapter(), worn:wornCount(), price};
            }
        }
        if (policy === 'enhance' && !development.enhanced) {
            for (const item of Object.values(session.state.items)) {
                if (session.enhanceEquipment(item.uid).ok) {
                    development.enhanced = {step:report.steps, map:chapter(), worn:wornCount()};
                    break;
                }
            }
        }
        const blocked = config.maps.find(m => !session.state.maps[m.id].unlocked && m.unlock.buildingId
            && (!m.unlock.bossMapId || session.state.maps[m.unlock.bossMapId].firstCleared)
            && session.state.buildings[m.unlock.buildingId] < (m.unlock.buildingLevel ?? 1));
        const gate = protectUnlock ? blocked?.unlock.buildingId : undefined;
        const protectedCost = gate ? session.costOf('building', gate) : reserve
            ? ['workshop', 'warehouse', 'tavern', 'manor'].map(id => session.costOf('building', id)).find(r => r.ok)
            : undefined;
        const leavesBudget = (cost: Record<string, number | undefined>) => {
            if (!protectedCost?.ok) return true;
            const held: Record<string, number | undefined> = protectedCost.value.cost;
            const resources = stock(session.state);
            return Object.keys(cost).every(k => !cost[k] || resources[k] - cost[k]! >= (held[k] ?? 0));
        };
        let recruited = false;
        for (const candidate of session.state.tavern.candidates) {
            if (policy && (candidate.heroId === 'H035' || Object.keys(session.state.heroes).length >= 6)) continue;
            if (Object.keys(session.state.heroes).length >= config.balance.maxFormation * 2) break;
            if (session.state.heroes['hero:' + candidate.heroId] || !leavesBudget({silver: candidate.silverCost})) continue;
            if (session.recruitCandidate(candidate.candidateId).ok) {
                recruited = true;
                report.recruited++;
            }
        }
        if (recruited) {
            const arranged = session.autoFormation(undefined, healer);
            if (route && healer && !arranged.ok && arranged.code === 'INVALID_ARGUMENT') {
                expectOk(session.autoFormation(), '治疗武将休养时改用普通排布');
            } else expectOk(arranged, '招募后排布');
        }
        trainProfession();
        const training = late && saveIron && session.state.formation.some(uid => {
            if (!uid) return false;
            const q = session.costOf('promote', uid);
            return q.ok && !q.value.missing.level;
        });
        const refitting = refit && session.state.maps['map-06'].firstCleared;
        const recipes = session.state.knownBlueprintIds.slice();
        if (refitting) {
            const rank = (id: string) => config.equipment.find(e => e.id === id)!.quality;
            recipes.sort((a,b) => rank(b) - rank(a));
        }
        for (const id of recipes) {
            if (training || saving) break;
            const row = config.equipment.find(e => e.id === id)!;
            const st = session.state;
            const wearer = st.formation.map(uid => uid ? st.heroes[uid] : undefined)
                .find(h => {
                    if (!h || equipProblem(config,h.heroId,row)) return false;
                    const prev = h.equipment[row.slot];
                    if (!prev) return true;
                    if (!refitting) return false;
                    const old = config.equipment.find(e => e.id === st.items[prev].blueprintId)!;
                    return old.quality > 0 && old.quality < row.quality;
                });
            if (!wearer) continue;
            const quote = session.costOf('forge', id);
            if (!quote.ok || Object.values(quote.value.missing).some(x => x > 0)) continue;
            affordable++;
            if (!leavesBudget(quote.value.cost)) continue;
            const item = session.forge(id);
            if (!item.ok) continue;
            report.forged++;
            expectOk(session.equipItem(wearer.uid, item.value.uid), '佩戴');
            const previous = wearer.equipment[row.slot];
            if (previous) {
                replacements++;
                session.decomposeItems([previous]);
            }
        }
        const state = session.state;
        for (const uid of state.formation) {
            if (saving) break;
            if (!uid) continue;
            const cost = session.costOf('promote', uid);
            if (cost.ok && leavesBudget(cost.value.cost) && session.promoteHero(uid).ok) report.promoted++;
        }
        for (const item of Object.values(state.items)) {
            if (saving || (late && saveIron) || (policy && !development.hired)) break;
            const cost = session.costOf('enhance', item.uid);
            if (cost.ok && leavesBudget(cost.value.cost)) session.enhanceEquipment(item.uid);
        }
        if (gate) session.upgradeBuilding(gate);
        else if (!reserve && !saving) upgrade();
        // P1-2：建筑升级账（差分本步升级，含 gate 与常规两条路径）。
        if (unlockTrace) {
            for (const [id, level] of Object.entries(session.state.buildings)) {
                if ((prevBuildings[id] ?? 0) < level) {
                    const quote = session.costOf('building', id);
                    unlockLedger.push({ step: report.steps, kind: 'upgrade', building: id,
                        from: prevBuildings[id] ?? 0, to: level,
                        cost: quote.ok ? quote.value.cost : null });
                }
            }
        }
        const hasHealthy = () => session.state.formation
            .some((uid) => uid && (session.state.heroes[uid].injured || 0) === 0);
        const healWounded = (): void => {
            for (const hero of Object.values(session.state.heroes)) {
                if ((hero.injured || 0) > 0) attempt(session.recoverHero(hero.uid));
            }
        };
        if (!hasHealthy()) session.autoFormation();
        healWounded();
        if (route && process.env.SG_Q6_REST === '1' && !session.state.expedition?.pendingSettlementKey) {
            // 药不足时先等出战队伍恢复，不让自动脚本不断派残队送伤。
            const { seconds } = formationHealth(session);
            if (seconds > 0) {
                world.advanceClock(seconds*1000);
                report.waits++;
                report.waitedHours += seconds/3600;
                expectOk(session.refreshInjuries(), '等待足员再战');
            }
        }
        if (!hasHealthy()) session.autoFormation();
        if (!hasHealthy()) {
            if (attempt(session.emergencyRelief())) healWounded();
            session.autoFormation();
        }
        // E1：第一次因伤换人——编队成员变化且被换下者带伤（招募补员、装备调整不算）。
        if (!firstSwap && previousFormation) {
            const current = [...session.state.formation];
            const removed = previousFormation.filter((uid): uid is string => !!uid && !current.includes(uid));
            const added = current.filter((uid): uid is string => !!uid && !previousFormation!.includes(uid));
            if (removed.length > 0 && added.length > 0
                && removed.some(uid => (session.state.heroes[uid]?.injured ?? 0) > 0)) {
                firstSwap = { step: report.steps, map: chapter(), removed, added };
                snapshotNow('after-first-swap');
            }
        }
        previousFormation = [...session.state.formation];

        for (const uid of state.formation) {
            const hero = uid ? state.heroes[uid] : undefined;
            if (auto || !hero || hero.tactics) continue;
            const row = config.heroes.find((h) => h.id === hero.heroId);
            if (!row) continue;
            attempt(session.setTactics(hero.uid, { [row.basicSkillId]: { target: 'backEnemy' } }));
        }

        if (!session.state.expedition) {
            if (route?.nextFloor()) continue;
            const target = config.maps
                .filter((m) => session.state.maps[m.id].unlocked && !session.state.maps[m.id].firstCleared)
                .sort((a, b) => b.order - a.order)[0];
            if (!target) {
                if (snap) events.push({step: report.steps, kind: 'idle', map: chapter(), minutes: 30});
                traceIdle('idle');
                world.advanceClock(30 * 60 * 1000);
                report.waits += 1;
                report.waitedHours += 0.5;
                stopSnapshot('idle', chapter(), 30);
                idleSteps += 1;
                if (idleSteps > 200) break;
                continue;
            }

            if (!session.state.resources.food) {
                if (snap) events.push({step: report.steps, kind: 'food', map: chapter(), minutes: 30});
                traceIdle('food');
                stopSnapshot('food', chapter(), 30);
                world.advanceClock(1800000);
                report.waitedHours += 0.5;
                report.waits++;
                continue;
            }
            route?.enterMap(target.id);
            if (auto && !formationHealth(session).wounded) expectOk(session.autoDeploy(session.state.activeSquadId), '一键布阵');
            entrySnapshot(target.id);
            expectOk(session.startExpedition(target.id), '进入 ' + target.id);
            if (snap) visitSeq += 1;
        }
        const exp = session.state.expedition!;
        const key = [exp.id, exp.pos?.x, exp.pos?.y, exp.visible?.length, exp.visited?.length,
            exp.clearedCells?.length, exp.pendingEventId, exp.flags?.join(','), exp.rations,
            JSON.stringify(exp.carried), JSON.stringify(session.state.resources)].join('/');
        if (recent.includes(key)) {
            repeatedRoutes.push([...recent, key]);
            expectOk(session.retreat(), '重复路线退出');
            recent.length = 0;
            continue;
        }
        recent.push(key);
        if (recent.length > 12) recent.shift();
        // 只读分叉，替补用实有等级与自带装备，保留同一敌情。判断标准为同胜且不多倒地。
        const move = stepGrid(session, battleMode, true, springs, camps);
        if (policy && move.kind === 'battle' && pending?.traineeUid && !development.ready
            && pending.expedition?.pendingSettlementKey === move.settlementKey) {
            const st = pending;
            const uid = pending.traineeUid;
            const init = move.battleInit;
            if (init?.allies.some(a => a.uid === 'hero:H140') && !st.formation.includes(uid)) {
                const sub = buildNodeBattle({...st, formation:st.formation.map(id => id === 'hero:H140' ? uid : id)}, config)!;
                const before = playBattleTraced(init,battleMode);
                const after = playBattleTraced(sub,battleMode);
                if (before.summary.outcome === 'win' && after.summary.outcome === 'win'
                    && battleReview(sub, after).downs <= battleReview(init, before).downs) {
                    development.ready = {map:exp.mapId, cell:st.expedition!.pendingGridCell, fight:report.battles + 1,
                        level:st.heroes[uid].level, leader:st.heroes['hero:H140'].level, worn:wornCount(),
                        hp:[before.summary.allyHpPermille, after.summary.allyHpPermille]};
                }
            }
        }
        if (move.kind !== 'blocked') idleSteps = 0;
        if (move.kind === 'battle') {
            route?.record(move);
            recent.length = 0;
            report.battles++;
            const id = move.mapId!;
            byMap[id] = (byMap[id] ?? 0) + 1;
            // E1：本场我方战损与有效治疗按图累计（unitStats 顺序与开场一致，只取 ally 侧）。
            const allyStats = (move.summary?.unitStats ?? []).filter(u => u.side === 'ally');
            downsByMap[id] = (downsByMap[id] ?? 0) + allyStats.reduce((n, u) => n + u.downedCount, 0);
            healByMap[id] = (healByMap[id] ?? 0) + allyStats.reduce((n, u) => n + u.healingDone, 0);
            equippedInBattle = move.equippedInBattle!;
            const cell = move.encounter!;
            const battle = move.battleInit!;
            const foes = battle.enemies.map(e => e.uid.split(':')[0]).join('+');
            // P0-1：事件流每步一条走向；战详只留南中全部与全局败场（其余胜场太占体积）。
            if (snap) {
                events.push({step: report.steps, kind: move.outcome === 'win' ? 'battle' : 'loss',
                    map: id, cell, foes, hp: move.hpLeft ?? null});
                if (id === 'map-07' || move.outcome !== 'win') {
                    battleLog.push({
                        step: report.steps, map: id, cell, foes, outcome: move.outcome,
                        hp: move.hpLeft ?? null, ticks: move.battleTicks ?? null,
                        downs: allyStats.reduce((n, u) => n + u.downedCount, 0),
                        healing: allyStats.reduce((n, u) => n + u.healingDone, 0),
                        reason: move.reason ?? null,
                        herb: state.resources.herb, food: state.resources.food,
                        rations: state.expedition?.rations ?? null, pos: state.expedition?.pos ?? null,
                        team: state.formation.filter((u): u is string => !!u).map(uid => heroRecord(uid, state)),
                        bench: benchOf(state),
                    });
                }
            }
            if (id === 'map-07' && foes.includes('e0790')) {
                const level = Math.min(...battle.allies.map(u => state.heroes[u.uid].level));
                if (process.env.SG_Q6_MATRIX === '1' && !trials[level]) {
                    // 固定本次敌我阵容、队伍实装、随机种子和出手策略。各分支独立重放，不落档。
                    const replay = (hp: number, atk: number, wells: number, relief: number) => {
                        const enemies = battle.enemies.map(e => {
                            const base = config.enemies.find(row => row.id === e.uid.split(':')[0])!.stats;
                            return {...e, stats: {...base, hp: Math.floor(base.hp * hp / 100),
                                atk: Math.floor(base.atk * atk / 100) - wells * 20},
                                skills:e.skills.map(s => ({...s, effects:config.skills.find(t => t.id === s.id)!.effects.map(f => f.type === 'dot'
                                    ? {...f,power:Math.floor(f.power * (100 - wells * relief) / 100)} : f)}))};
                        });
                        const r = playBattleTraced({...battle,enemies}, battleMode);
                        return [r.summary.outcome, battleReview(battle,r).downs];
                    };
                    trials[level] = {seed:battle.seed, step:report.steps,
                        hp:[100,60,50,40].map(h => replay(h,100,0,0)),
                        atk:[100,85,75,65,55].map(a => replay(100,a,0,0)),
                        both:[100,90,80,70,60].map(a => [0,1,2].map(w => replay(50,a,w,30)))};
                }
                const phase = move.outcome === 'win' ? 'firstWin' : 'firstLoss';
                if (!probes[phase]) {
                    const sample = (init: typeof battle) => {
                        const r = playBattleTraced(init,battleMode);
                        return {outcome:r.summary.outcome, ticks:r.summary.ticks, ...battleReview(init,r)};
                    };
                    probes[phase] = {step:report.steps, prepared:move.prepared, team:battle.allies.map(u=>({
                        uid:u.uid, level:state.heroes[u.uid].level, stats:u.stats,
                    })), normal:sample(battle), front:sample({...battle,allies:battle.allies.map(u=>({
                        ...u,tactics:{...u.tactics,attackPreference:'currentTarget' as const},
                    }))}), springs:[0,1,2].map(count => sample({...battle,
                        enemies:battle.enemies.map(e => southPairUnit(config,e,count))}))};
                }
            }
            // P0-1：同格重试与撤退重入分计（纯记账，不影响任何决策）。
            if (snap) {
                const lastVisit = cellVisit.get(cell);
                if (lastVisit === visitSeq) {
                    sameCellRetries++;
                    if (id === 'map-07') retryByFoes[foes] = (retryByFoes[foes] ?? 0) + 1;
                } else if (lastVisit !== undefined) {
                    retreatReentries++;
                    if (id === 'map-07') reentryByFoes[foes] = (reentryByFoes[foes] ?? 0) + 1;
                }
                cellVisit.set(cell, visitSeq);
            }
            if (move.outcome === 'win') delete lossesAtNode[cell];
            else {
                report.losses++;
                defeats[foes] = (defeats[foes] || 0) + 1;
                report.lossMap[id] = (report.lossMap[id] ?? 0) + 1;
                lossesAtNode[cell] = (lossesAtNode[cell] ?? 0) + 1;
                // P0-1：同格连败第 3 场的现场。南中常态是败即全军重伤强制回城（settleBattle），
                // 「三败撤退」分支对灭团败局走不到；这里按「同格第 3 败」取现场，语义对齐 P0-1。
                if (snap && lossesAtNode[cell] === RETREAT_AFTER_LOSSES) snapshotNow('after-retreat3');
                if (lossesAtNode[cell] >= RETREAT_AFTER_LOSSES && session.state.expedition) {
                    session.retreat();
                    delete lossesAtNode[cell];
                }
                if (!session.state.expedition) route?.regroup(id);
                const minutes = route && process.env.SG_Q6_SHORT === '1' ? 5 : 60;
                waitsByMap[id] = (waitsByMap[id] ?? 0) + minutes;
                stopSnapshot('loss', id, minutes);
                world.advanceClock(minutes * 60 * 1000);
                report.waits += 1;
                report.waitedHours += minutes/60;
            }
        } else if (move.kind === 'retreat' || move.kind === 'blocked') {
            if (snap) {
                const pos = exp?.pos ?? null;
                events.push({step: report.steps, kind: move.kind, map: exp?.mapId ?? chapter(),
                    cell: pos ? `${pos.x},${pos.y}` : null, reason: move.reason ?? null, minutes: 30});
            }
            traceIdle(move.kind === 'blocked' ? 'blocked' : 'retreat');
            stopSnapshot(move.kind, exp?.mapId ?? chapter(), 30);
            world.advanceClock(30 * 60 * 1000);
            report.waits += 1;
            report.waitedHours += 0.5;
            if (move.kind === 'blocked') {
                idleSteps += 1;
                if (idleSteps > 200) break;
                continue;
            }
        }

        // P0-1：普通移动/事件/扎营步的走向（战后回城时坐标记 null）。
        if (snap && (move.kind === 'move' || move.kind === 'event' || move.kind === 'camp')) {
            const pos = session.state.expedition?.pos ?? null;
            events.push({step: report.steps, kind: move.kind, map: exp?.mapId ?? chapter(),
                cell: pos ? `${pos.x},${pos.y}` : null, reason: move.reason ?? null});
        }

        // P1-2：地图解锁差分（解锁时机与触发步）。
        if (unlockTrace) {
            for (const m of config.maps) {
                if (session.state.maps[m.id]?.unlocked && !prevUnlocked.has(m.id)) {
                    unlockLedger.push({ step: report.steps, kind: 'unlock', mapId: m.id });
                }
            }
            prevUnlocked = new Set(config.maps.filter(m => session.state.maps[m.id]?.unlocked).map(m => m.id));
        }

        // 首通记录：stepGrid 结算胜利后主目标达成会自动回城，这里事后核对首通步数。
        for (const map of config.maps) {
            if (world.session.state.maps[map.id]?.firstCleared && report.firstClearSteps[map.id] === undefined) {
                report.firstClearSteps[map.id] = step + 1;
                snapshots[map.id] = snapshot();
                if (policy) development[map.id] = {worn:wornCount(), level:session.state.heroes['hero:H035']?.level};
                // P1-3：逐章全名册与在阵最高等级。
                if (policy && observe) {
                    const st = world.session.state;
                    professionObs.chapterRoster.push({
                        map: map.id, step: step + 1,
                        formationMaxLevel: Math.max(0, ...st.formation.filter(Boolean).map(id => st.heroes[id!].level)),
                        roster: Object.values(st.heroes).map(h => ({
                            hero: h.heroId, level: h.level, promotion: h.promotion, branch: h.branchId ?? null})),
                    });
                }
                route?.cleared(map.id);
            }
        }
    }
    // 最后一场首通可能刚好升到 30 级，交替路线计入回城后的转职机会。
    if (route) trainProfession();
    const final = world.session.state;
    for (const map of config.maps) {
        report.finalMaps[map.id] = final.maps[map.id]?.firstCleared ? '首通' : (final.maps[map.id]?.unlocked ? '已解锁' : '未解锁');
    }
    report.finalRoster = Object.values(final.heroes)
        .filter((hero) => final.formation.includes(hero.uid))
        .map((hero) => `${hero.heroId}:Lv${hero.level}+${hero.promotion}`);
    report.finalResources = { ...final.resources } as Record<string, number>;
    // P1-3：主队终局分桶（已转/通关后才转/未到30/尝试未成/未尝试）与整跑「步数耗尽未通」标记。
    if (observe && policy) {
        const allClearStep = Object.keys(report.firstClearSteps).length === config.maps.length
            ? Math.max(...Object.values(report.firstClearSteps)) : null;
        const buckets: Record<string, string[]> = {};
        for (const uid of final.formation.filter((u): u is string => !!u)) {
            const h = final.heroes[uid];
            const rec = professionObs.heroes[uid];
            let bucket: string;
            if (h.branchId) {
                bucket = rec && rec.firstOkStep !== null && allClearStep !== null && rec.firstOkStep > allClearStep
                    ? '通关后才转' : '已转';
            } else if (h.level < 30) {
                bucket = '未到30';
            } else if (rec && rec.firstTryStep !== null) {
                bucket = '尝试未成（' + (rec.fails.length ? rec.fails[rec.fails.length - 1].code : '未知') + '）';
            } else {
                bucket = '未尝试';
            }
            (buckets[bucket] ??= []).push(h.heroId);
        }
        professionObs.buckets = buckets;
        professionObs.allClearStep = allClearStep;
    }

    expect(Object.values(byMap).reduce((n,x) => n+x,0)).toBe(report.battles);
    if (route && !policy) {
        const name = (reserve ? 'reserve' : 'gear') + '-mix' + mix + '-seed' + seedNo;
        const data = route.data();
        if (MAX_STEPS >= 6000 && protectUnlock && !lenient) {
            expect(data.entries).toHaveLength(config.maps.length);
            expect(data.branches).toHaveLength(config.maps.length);
            expect(final.tower.floorRun).toBeNull();
            expect(final.tower.pendingSettlementKey).toBeNull();
            expect(final.expedition).toBeNull();
            expect(data.end.floor).toBeLessThanOrEqual((config.maps.length-1) * data.quota + Object.values(data.returns).reduce((sum, n) => sum+n*3, 0));
            if (data.quota > 0) expect(data.end.floor).toBeGreaterThan(0);
        }
        // P0-1：主报告在复现模式下也走不覆盖写入，避免同目录两次调用互相覆盖（short 与对照共用 mix 标签）。
        const reportJson = JSON.stringify({report,...data, downsByMap, healByMap, waitsByMap, firstSwap, stops, mapEntries, herbInitial: herbInitial ?? config.balance.herbInitial ?? 3, seed: seedNo, saveId: world.session.state.saveId},null,2)+'\n';
        if (snap) uniqueWrite(name + '.json', reportJson);
        else writeFileSync(join(EVIDENCE_DIR, name + '.json'), reportJson);
        // P0-1：复现档输出。SG_Q6_BASELINE 指向基线 repro 文件时，复跑自动定位首次分歧。
        if (snap) {
            const reproFile = uniqueWrite(name + '.repro.json', JSON.stringify({
                label: name, budget: reserve ? 'reserve' : 'gear', mix, seed: seedNo,
                short: process.env.SG_Q6_SHORT === '1',
                counters: {sameCellRetries, retreatReentries, retryByFoes, reentryByFoes},
                defeats, snapshots: snapshotFiles, battles: battleLog, events,
            }, null, 2) + '\n');
            if (baselinePath) {
                const base = JSON.parse(readFileSync(baselinePath, 'utf8')) as {events?: Array<Record<string, unknown>>};
                const be = base.events ?? [];
                let divergedAt = -1;
                for (let i = 0; i < Math.min(be.length, events.length); i++) {
                    if (JSON.stringify(be[i]) !== JSON.stringify(events[i])) { divergedAt = i; break; }
                }
                const div = {baseline: baselinePath, run: reproFile, divergedAt,
                    baselineEvent: be[divergedAt] ?? null, currentEvent: events[divergedAt] ?? null,
                    note: be.length !== events.length
                        ? `长度不同 ${be.length} vs ${events.length}`
                        : divergedAt < 0 ? '完全一致' : '首个分歧步见 divergedAt'};
                uniqueWrite(name + '.divergence.json', JSON.stringify(div, null, 2) + '\n');
                console.log('DIVERGENCE', name, JSON.stringify(div));
            }
        }
        if (unlockTrace) {
            uniqueWrite(name + '.unlock.json', JSON.stringify({ label: name, ledger: unlockLedger }, null, 2) + '\n');
        }
    }
    expect(Object.values(report.lossMap).reduce((n,x) => n+x,0)).toBe(report.losses);
    if (process.env.SG_Q6_TOWER === '1') {
        expect(Object.keys(report.firstClearSteps)).toHaveLength(config.maps.length);
        climbTower(world, EVIDENCE_DIR, (reserve ? 'reserve' : 'gear') + (route ? '-mix'+mix : ''));
    }
    const tower = route?.data();
    return {tower, development, initial, report, byMap, snapshots, repeatedRoutes, protectUnlock, springs, camps, refit, replacements, saveIron, workers, healer, jobs, branchPolicy, defeats, probes, trials, downsByMap, healByMap, waitsByMap, firstSwap, stops, mapEntries, professionObs, herbInitial: herbInitial ?? config.balance.herbInitial ?? 3, seed: seedNo, saveId: world.session.state.saveId, final: snapshot()};
}

describe('S1 同起点长测', () => {
    it.skipIf(MAX_STEPS <= 0)('两种预算策略的逐图收支', () => {
        mkdirSync(EVIDENCE_DIR, { recursive: true });
        // P1-3：观察入口——三条策略各自独立落盘，放宽「必须转职/必须招募/必须八图全通」断言，
        // 未通、未转、未尝试都如实记录（不能因未转职中断后续种子）。原达标断言只在非观察模式执行。
        if (observe) {
            const mixLabel = process.env.SG_Q6_MIX ?? 'x';
            for (const policy of ['search', 'enhance', 'profession'] as const) {
                const {report, development, jobs, tower, firstSwap, professionObs} = runLong(false, policy);
                const allClear = Object.keys(report.firstClearSteps).length === config.maps.length;
                const result = {policy, mix: mixLabel, seed: seedNo, battleMode,
                    clears: report.firstClearSteps, clearedAll: allClear, steps: report.steps,
                    battles: report.battles, losses: report.losses, forged: report.forged,
                    jobs, firstJob: jobs[0] ?? null, firstSwap,
                    towerBattles: tower?.battles ?? null, towerCleared: tower?.end.floor ?? null,
                    ...development, professionObs};
                let file = join(EVIDENCE_DIR, `training-${policy}-mix${mixLabel}-seed${seedNo}.json`);
                for (let n = 2; existsSync(file); n++) {
                    file = join(EVIDENCE_DIR, `training-${policy}-mix${mixLabel}-seed${seedNo}-r${n}.json`);
                }
                writeFileSync(file, JSON.stringify(result, null, 2) + '\n');
                console.log('P13', policy, 'mix' + mixLabel, 'seed' + seedNo,
                    'clears=' + Object.keys(report.firstClearSteps).length, 'jobs=' + jobs.length,
                    'buckets=' + JSON.stringify(professionObs.buckets ?? {}));
            }
            return;
        }
        if (process.env.SG_Q6_DEVELOP === '1') {
            for (const policy of ['search','enhance','profession'] as const) {
                const {report,development,jobs,tower} = runLong(false,policy);
                const result = {policy, ...(auto ? {battleMode, towerBattles:tower?.battles, towerCleared:tower?.end.floor} : {}), ...development, firstJob:jobs[0], clears:report.firstClearSteps,
                    final:report.finalRoster,battles:report.battles,losses:report.losses,forged:report.forged};
                writeFileSync(join(EVIDENCE_DIR, 'training-' + policy + '.json'), JSON.stringify(result,null,2)+'\n');
                console.log(JSON.stringify(result));
                if (process.env.SG_Q6_JADES === '1') {
                    expect(development.trial).toBeDefined();
                    expect(development.jades).toHaveLength(3);
                }
                expect(development.hired).toBeDefined();
                expect(jobs.length).toBeGreaterThan(0);
                expect(Object.keys(report.firstClearSteps)).toHaveLength(8);
                expect(report.finalRoster.filter(id => /^(H001|H008|H014|H140):/.test(id)).length).toBeGreaterThanOrEqual(2);
            }
            return;
        }
        for (const reserve of [true, false]) {
            const result = runLong(reserve);
            const name = reserve ? 'reserve' : 'gear';
            writeFileSync(join(EVIDENCE_DIR, name + '.json'), JSON.stringify(result, null, 2) + '\n');
            console.log(name, result.report.firstClearSteps, result.report.lossMap, result.report.forged);
            expect(result.report.steps).toBeGreaterThan(0);
            if (MAX_STEPS >= 6000 && protectUnlock) {
                expect(Object.keys(result.report.firstClearSteps).sort()).toEqual(config.maps.map(m => m.id).sort());
                expect(result.final.equippedInBattle).toBeGreaterThan(0);
                if (branchPolicy) expect(result.jobs.length).toBeGreaterThan(0);
                for (const snapshot of [...Object.values(result.snapshots), result.final] as typeof result.final[]) {
                    for (const amount of Object.values(snapshot.resources)) {
                        expect(Number.isSafeInteger(amount) && amount >= 0).toBe(true);
                    }
                }
            }
        }
    }, 3600000);
});
