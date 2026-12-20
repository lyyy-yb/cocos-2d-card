/**
 * P1-1 败后恢复对照（2B）。默认跳过；SG_P11_RECOVERY=1 时运行，
 * 结果写 docs/evidence/2026-12-19-质量复核/p11-recovery/（重跑 -r2 后缀另存，不覆盖）。
 *
 * 方法（按计划）：三场景（南中普通遭遇 / 南中双首领 / 虎牢两败后）各自固定现场，
 * 变体每次只做一件事（等待足员 / 用药 / 换健康替补 / 补装 / 调战术 / 扎营 / 仅重试基线），
 * 之后同一条确定性自动循环打到目标敌组首次获胜为止，记录首次可战、首次获胜、
 * 战斗数、败场、等待、药与银两消耗。不可用记原因，不凭空补资源。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { config, expectOk, newWorld, playBattle, reopen, stepGrid } from './sg-testkit';
import { formationHealth } from '../assets/scripts/standalone/domain/session';
import { equipProblem } from '../assets/scripts/standalone/domain/weaponRules';

const ROOT = resolve(__dirname, '..', '..');
const OUT = join(ROOT, 'docs', 'evidence', '2026-12-19-质量复核', 'p11-recovery');
const run = process.env.SG_P11_RECOVERY === '1';
const KEY = 'sgcity.save.main';
const BASE_NOW = 1764547200000;
const WIN_CAP = 120;

const writeOnce = (name: string, data: string): string => {
    let p = join(OUT, name);
    if (existsSync(p)) {
        // 后缀替换对任意扩展名都成立：README.md 这类非 .json 名之前会原地死循环。
        const dot = name.lastIndexOf('.');
        const base = dot > 0 ? name.slice(0, dot) : name;
        const ext = dot > 0 ? name.slice(dot) : '';
        let n = 2;
        do { p = join(OUT, `${base}-r${n}${ext}`); n += 1; } while (existsSync(p));
    }
    writeFileSync(p, data);
    return p;
};

interface RecoveryResult {
    variant: string;
    applicable: boolean;
    note: string;
    firstFightStep: number | null;
    firstWinStep: number | null;
    fights: number;
    targetFights: number;
    losses: number;
    waitMinutes: number;
    herbUsed: number;
    silverSpent: number;
}

/** 从信封重建会话。时钟拨到存档时间之后：落后于存档时，伤病恢复的 timestamp-since 永远为负。 */
function loadEnvelope(envelope: { state: { updatedAt?: number } }): ReturnType<typeof newWorld> {
    const savedAt = envelope.state.updatedAt ?? BASE_NOW;
    const world = newWorld({ startNow: Math.max(BASE_NOW, savedAt + 60000) });
    world.storage.set(KEY, JSON.stringify(envelope));
    world.session = reopen(world);
    return world;
}

function enemyGroup(enemies: { uid: string }[]): string {
    return enemies.map(e => e.uid.split(':')[0]).sort().join('+');
}

/** 把进行中的待结算战斗自动打完并结算；返回敌组与胜负。 */
function settlePending(world: ReturnType<typeof newWorld>): { foes: string; win: boolean } | null {
    const s = world.session;
    const exp = s.state.expedition;
    if (!exp?.pendingSettlementKey) return null;
    const init = s.nodeBattle();
    if (!init) return null;
    const foes = enemyGroup(init.enemies);
    const played = playBattle(init, 'auto');
    expectOk(s.settleBattle(exp.pendingSettlementKey, played.summary, played.timeline), '结算现场战斗');
    return { foes, win: played.summary.outcome === 'win' };
}

/** 应用单变量恢复动作。返回是否可用、说明与显式等待分钟数。 */
function applyVariant(world: ReturnType<typeof newWorld>, variant: string): { ok: boolean; note: string; waitMinutes: number } {
    const s = world.session;
    const st = s.state;
    if (variant === 'retry-only') return { ok: true, note: '基线：不做任何恢复，直接按原样重试', waitMinutes: 0 };
    if (variant === 'wait-full') {
        const health = formationHealth(s);
        if (!health.wounded) return { ok: false, note: '无人带伤，无需等待', waitMinutes: 0 };
        // 等到全员可战（伤病按时间自然恢复），不消耗任何资源。
        let guard = 0;
        while (formationHealth(s).wounded > 0 && guard < 96) {
            world.advanceClock(30 * 60000);
            s.collectProduction();
            s.refreshInjuries();
            guard += 1;
        }
        if (formationHealth(s).wounded) return { ok: false, note: '等待到上限仍有伤员', waitMinutes: guard * 30 };
        return { ok: true, note: `等待 ${guard * 30} 分钟到足员（不耗资源）`, waitMinutes: guard * 30 };
    }
    if (variant === 'herb-all') {
        let used = 0;
        for (const hero of Object.values(st.heroes)) {
            if ((hero.injured ?? 0) > 0) {
                const r = s.recoverHero(hero.uid);
                if (r.ok) used += 1;
            }
        }
        if (!used) {
            // 草药见底时的游戏内兜底：应急救助补足差额草药，再恢复伤势最轻的一人。
            const relief = s.emergencyRelief();
            if (relief.ok) {
                const hero = Object.values(st.heroes).slice()
                    .sort((a, b) => (a.injured ?? 0) - (b.injured ?? 0))
                    .find(h => (h.injured ?? 0) > 0);
                if (hero && s.recoverHero(hero.uid).ok) {
                    return { ok: true, note: `应急救助补 ${relief.value.herbGranted} 草药恢复 1 人`, waitMinutes: 0 };
                }
            }
        }
        return used > 0 ? { ok: true, note: `用药恢复 ${used} 人`, waitMinutes: 0 } : { ok: false, note: '用药与应急救助均不可用', waitMinutes: 0 };
    }
    if (variant === 'bench-in') {
        const healthyBench = Object.values(st.heroes).filter(h => (h.injured ?? 0) === 0 && !st.formation.includes(h.uid));
        if (!healthyBench.length) return { ok: false, note: '无可换的健康替补', waitMinutes: 0 };
        let swapped = 0;
        let lastCode = '';
        const squad = s.state.squads.find(x => x.id === s.state.activeSquadId)!;
        for (let i = 0; i < squad.slots.length && healthyBench.length; i += 1) {
            const uid = squad.slots[i];
            if (uid && (st.heroes[uid].injured ?? 0) > 0) {
                const r = s.replaceFormationSlot(s.state.activeSquadId, i, healthyBench.shift()!.uid);
                if (r.ok) swapped += 1;
                else lastCode = r.code + ':' + r.message;
            }
        }
        return swapped > 0 ? { ok: true, note: `换上 ${swapped} 名健康替补`, waitMinutes: 0 } : { ok: false, note: '换人全部失败：' + lastCode, waitMinutes: 0 };
    }
    if (variant === 'gear-up') {
        let forged = 0;
        let silver = 0;
        for (const id of st.knownBlueprintIds) {
            if (forged >= 3) break;
            const quote = s.costOf('forge', id);
            if (!quote.ok || Object.keys(quote.value.missing).length) continue;
            const row = config.equipment.find(e => e.id === id)!;
            const wearer = s.state.formation.map(uid => uid ? s.state.heroes[uid] : undefined)
                .find(h => !!h && !h.equipment[row.slot] && !equipProblem(config, h.heroId, row));
            if (!wearer) continue;
            const item = s.forge(id);
            if (!item.ok) continue;
            expectOk(s.equipItem(wearer.uid, item.value.uid), '补装后穿戴');
            forged += 1;
            silver += quote.value.cost.silver ?? 0;
        }
        return forged > 0 ? { ok: true, note: `补装 ${forged} 件（银两 ${silver}）`, waitMinutes: 0 } : { ok: false, note: '无可打造或可穿的装备', waitMinutes: 0 };
    }
    if (variant === 'tactics') {
        let set = 0;
        for (const uid of st.formation) {
            if (!uid) continue;
            const hero = st.heroes[uid];
            const row = config.heroes.find(h => h.id === hero.heroId)!;
            const rules: Record<string, { target?: 'lowestHp'; healThresholdPermille?: number }> = {
                [row.basicSkillId]: { target: 'lowestHp' },
            };
            if (row.manualSkillId) rules[row.manualSkillId] = { healThresholdPermille: 600, target: 'lowestHp' };
            if (s.setTactics(uid, rules).ok) set += 1;
        }
        return set > 0 ? { ok: true, note: `调整 ${set} 人战术（集火最低血 + 治疗阈值 600）`, waitMinutes: 0 } : { ok: false, note: '战术设置全部失败', waitMinutes: 0 };
    }
    if (variant === 'camp') {
        if (!s.state.expedition) return { ok: false, note: '不在野外，扎营不可用', waitMinutes: 0 };
        const r = s.camp();
        return r.ok ? { ok: true, note: '扎营休整', waitMinutes: 0 } : { ok: false, note: '扎营失败：' + r.message, waitMinutes: 0 };
    }
    return { ok: false, note: '未知变体', waitMinutes: 0 };
}

/** 恢复循环：打到目标敌组首次获胜或到上限。 */
function recoveryLoop(world: ReturnType<typeof newWorld>, targetFoes: string[],
    targetMap: string, settleOutcome: { foes: string; win: boolean } | null,
    prepWaitMinutes = 0): Omit<RecoveryResult, 'variant' | 'applicable' | 'note' | 'herbUsed' | 'silverSpent'> {
    const s = world.session;
    const target = targetFoes.slice().sort().join('+');
    const result = { firstFightStep: null as number | null, firstWinStep: null as number | null,
        fights: settleOutcome ? 1 : 0, losses: settleOutcome && !settleOutcome.win ? 1 : 0,
        targetFights: settleOutcome?.foes === target ? 1 : 0, waitMinutes: prepWaitMinutes, lastEntryError: '' };
    if (settleOutcome?.win && settleOutcome.foes === target) {
        result.firstWinStep = 0;
        return result;
    }
    for (let step = 1; step <= WIN_CAP; step += 1) {
        if (process.env.SG_P11_TRACE === '1') console.log('LOOP', step, 'exp=', !!s.state.expedition,
            'map=', s.state.expedition?.mapId, 'pos=', JSON.stringify(s.state.expedition?.pos),
            'pending=', !!s.state.expedition?.pendingSettlementKey, 'food=', s.state.resources.food);
        const exp = s.state.expedition;
        if (!exp) {
            // 城里：进目标图（粮不够就等半小时并正式收城池产出）。
            const target = config.maps.find(m => m.id === targetMap);
            if (!target || !s.state.maps[targetMap]?.unlocked) break;
            if (!s.state.resources.food) {
                world.advanceClock(30 * 60000);
                s.collectProduction();
                s.refreshInjuries();
                result.waitMinutes += 30;
                continue;
            }
            // 不做一键布阵：它会把更高等级的伤员换上阵，正好触发 EXPEDITION_INJURED（验收实测）。
            const started = s.startExpedition(targetMap);
            if (!started.ok) {
                if (process.env.SG_P11_TRACE === '1') console.log('ENTER-FAIL', started.code, started.message,
                    'healthy=', s.state.formation.filter(uid => uid && (s.state.heroes[uid].injured ?? 0) === 0).length,
                    'wounded=', formationHealth(s).wounded);
                result.lastEntryError = started.code + ':' + started.message;
                world.advanceClock(30 * 60000);
                s.collectProduction();
                s.refreshInjuries();
                result.waitMinutes += 30;
            }
            continue;
        }
        if (exp.pendingEventId) {
            const event = config.events.find(e => e.id === exp.pendingEventId)!;
            const affordable = event.options.find(option =>
                Object.entries(option.cost).every(([key, need]) => s.state.resources[key as keyof typeof s.state.resources] >= (need ?? 0)));
            if (!affordable) { s.retreat(); continue; }
            s.chooseEventOption(affordable.id);
            continue;
        }
        const move = stepGrid(s, 'auto', true);
        // 按实际参战的完整敌组核对，避免共享一个兵种的其他遭遇被计为目标胜场。
        if (move.kind === 'battle') {
            if (!move.battleInit) throw new Error('战斗记录缺少参战单位');
            result.fights += 1;
            if (result.firstFightStep === null) result.firstFightStep = step;
            if (move.outcome !== 'win') result.losses += 1;
            if (enemyGroup(move.battleInit.enemies) === target) {
                result.targetFights += 1;
                if (move.outcome === 'win') {
                    result.firstWinStep = step;
                    break;
                }
            }
        }
        if (move.kind === 'retreat' || move.kind === 'blocked') {
            world.advanceClock(30 * 60000);
            s.refreshInjuries();
            result.waitMinutes += 30;
        }
    }
    return result;
}

/** 场景 A/B：按 gear 预算重放，直到目标敌组的待结算战斗出现，抓信封。 */
function captureEncounter(targetFoes: string[], startEnvelope?: { state: unknown }):
    { envelope: { state: unknown }; at: number } {
    // 从给定现场续打（默认从新档）：双首领场景从南中入口快照续打，复现真实最坏路线的首领战场次。
    const world = startEnvelope
        ? loadEnvelope(startEnvelope)
        : newWorld({ startNow: BASE_NOW + 4 * 86400000 });
    const s = world.session;
    // 战斗在 stepGrid 内部就结算完，顶层看不到待结算态：用订阅器在「落档待结算」瞬间抓信封（与长测同手法）。
    // 双首领场景抓第一场首领格待结算战斗（胜负不限）：恢复对照量的是「各变体能否拿下首领」，
    // 若基线即可胜，如实报告「该现场无恢复需求」（欠练队伍的首领卡点由短路线复现数据佐证）。
    const targetGroup = targetFoes.slice().sort().join('+');
    let captured: string | null = null;
    s.subscribe(state => {
        if (captured) return;
        const exp = state.expedition;
        if (!exp?.pendingSettlementKey || exp.mapId !== 'map-07' || !exp.pendingGridCell) return;
        const battle = s.nodeBattle();
        if (!battle || enemyGroup(battle.enemies) !== targetGroup) return;
        captured = world.storage.get(KEY);
    });
    let guard = 0;
    while (guard < 2400) {
        guard += 1;
        world.advanceClock(20000);
        s.collectProduction();
        // 与长测装备优先预算同口径：升级、打造上身、进阶，保证节奏与 40 组一致。
        for (const id of ['workshop', 'warehouse', 'tavern', 'manor']) s.upgradeBuilding(id);
        for (const id of s.state.knownBlueprintIds) {
            const row = config.equipment.find(e => e.id === id)!;
            const wearer = s.state.formation.map(uid => uid ? s.state.heroes[uid] : undefined)
                .find(h => !!h && !equipProblem(config, h.heroId, row) && !h.equipment[row.slot]);
            if (!wearer) continue;
            const quote = s.costOf('forge', id);
            if (!quote.ok || Object.values(quote.value.missing).some(x => x > 0)) continue;
            const item = s.forge(id);
            if (item.ok) s.equipItem(wearer.uid, item.value.uid);
        }
        for (const uid of s.state.formation) {
            if (!uid) continue;
            const cost = s.costOf('promote', uid);
            if (cost.ok && !cost.value.missing.level) s.promoteHero(uid);
        }
        // 疗伤（有药就医）、整编与招募：缺了这三样，一败即带伤无限循环（首轮实测卡死在此）。
        for (const hero of Object.values(s.state.heroes)) {
            if ((hero.injured ?? 0) > 0) s.recoverHero(hero.uid);
        }
        if (!s.state.formation.some(uid => uid && (s.state.heroes[uid].injured ?? 0) === 0)) s.autoFormation();
        for (const candidate of s.state.tavern.candidates) {
            if (Object.keys(s.state.heroes).length >= 12) break;
            if (s.state.heroes['hero:' + candidate.heroId]) continue;
            if (candidate.silverCost <= s.state.resources.silver) s.recruitCandidate(candidate.candidateId);
        }
        const today = new Date(world.now());
        const date = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
        if (s.state.tavern.lastAutoRefreshDate !== date) s.refreshTavern('daily');
        if (!s.state.expedition) {
            const target = config.maps
                .filter(m => s.state.maps[m.id].unlocked && !s.state.maps[m.id].firstCleared)
                .sort((a, b) => b.order - a.order)[0];
            if (!target) break;
            if (!s.state.resources.food) { world.advanceClock(1800000); continue; }
            if (!formationHealth(s).wounded) s.autoDeploy(s.state.activeSquadId);
            const started = s.startExpedition(target.id);
            if (!started.ok) { world.advanceClock(1800000); s.refreshInjuries(); continue; }
            continue;
        }
        if (captured) return { envelope: JSON.parse(captured), at: guard };
        if (s.state.expedition.pendingSettlementKey) {
            const init = s.nodeBattle();
            if (!init) { stepGrid(s, 'auto', true); continue; }
            const played = playBattle(init, 'auto');
            const settled = expectOk(s.settleBattle(s.state.expedition.pendingSettlementKey, played.summary, played.timeline), '重放结算');
            if (settled.objectiveDone && s.state.expedition) {
                const preview = expectOk(s.previewRewardReturn(), '战后收益');
                expectOk(s.returnWithRewards(preview), '带奖励回城');
            }
            continue;
        }
        if (s.state.expedition.pendingEventId) {
            const event = config.events.find(e => e.id === s.state.expedition.pendingEventId)!;
            const affordable = event.options.find(option =>
                Object.entries(option.cost).every(([key, need]) => s.state.resources[key as keyof typeof s.state.resources] >= (need ?? 0)));
            if (!affordable) { s.retreat(); continue; }
            s.chooseEventOption(affordable.id);
            continue;
        }
        const move = stepGrid(s, 'auto', true);
        if (move.kind === 'retreat' || move.kind === 'blocked') world.advanceClock(30 * 60000);
        if (captured) return { envelope: JSON.parse(captured), at: guard };
    }
    const d = s.state;
    throw new Error('重放未遇到目标敌组：' + targetFoes.join('+')
        + '；diag guard=' + guard + ' cleared=' + JSON.stringify(Object.keys(d.maps).filter(k => d.maps[k].firstCleared))
        + ' exp=' + JSON.stringify(d.expedition ? {map: d.expedition.mapId, pos: d.expedition.pos, pending: !!d.expedition.pendingSettlementKey} : null)
        + ' silver=' + d.resources.silver + ' food=' + d.resources.food
        + ' heroes=' + Object.keys(d.heroes).length + ' injured=' + Object.values(d.heroes).filter(h => (h.injured ?? 0) > 0).length);
}

const VARIANTS = ['retry-only', 'wait-full', 'herb-all', 'bench-in', 'gear-up', 'tactics', 'camp'];

describe('P1-1 · 败后恢复对照', () => {
    it.skipIf(!run)('三场景 × 单变量恢复对照', () => {
        mkdirSync(OUT, { recursive: true });
        const readme: string[] = [
            '# P1-1 败后恢复对照（2B）', '',
            `三个场景各自固定起点，每次只改变一项操作。之后按同一策略重试，直到战胜目标敌组或达到 ${WIN_CAP} 步。`,
            '首战步从整备后起算，首胜步只计完整目标敌组。0 表示现场已胜。总战斗及目标接战含现场。',
            '药和银按每次会话提交时的库存下降累加，等待包含整备与重试。不可用行仅记录原因和对照结果。', '',
        ];
        let normalRows: RecoveryResult[] = [];
        const scenarios: Array<{ id: string; source: 'capture' | 'file'; file?: string; targetFoes: string[]; targetMap: string; label: string }> = [
            // 南中普通用 P0-1 的「首败前」快照：它就是复核文档指定的主样本现场（第 219 步南中首败前）。
            { id: 'nanzhong-normal', source: 'file', file: 'repro/snapshot-gear-mix0-seed4-w5-pre-first-nanzhong-loss.json',
                targetFoes: ['e0701', 'e0702'], targetMap: 'map-07', label: '南中普通遭遇（蛮兵+猎手，首败前现场）' },
            { id: 'nanzhong-pair', source: 'capture', targetFoes: ['e0790', 'e0791'], targetMap: 'map-07', label: '南中双首领（孟获+祝融，首次接战）' },
            { id: 'hulao-two-losses', source: 'file', file: 'v1-scenes/虎牢两败.json',
                targetFoes: ['e0290', 'e0203'], targetMap: 'map-02', label: '虎牢（败两场后整备中）' },
        ];
        for (const scenario of scenarios) {
            const rows: RecoveryResult[] = [];
            let baseEnvelope: { state: unknown };
            if (scenario.source === 'file') {
                const raw = JSON.parse(readFileSync(join(OUT, '..', scenario.file!), 'utf8'));
                baseEnvelope = raw.envelope ?? raw;
            } else if (scenario.id === 'nanzhong-pair') {
                // 从普通遭遇前快照续打，捕获第一次双首领接战。
                const snap = JSON.parse(readFileSync(join(OUT, '..', 'repro',
                    'snapshot-gear-mix0-seed4-w5-pre-first-nanzhong-loss.json'), 'utf8'));
                baseEnvelope = captureEncounter(scenario.targetFoes, snap.envelope).envelope;
            } else {
                baseEnvelope = captureEncounter(scenario.targetFoes).envelope;
            }
            for (const variant of VARIANTS) {
                const world = loadEnvelope(baseEnvelope);
                const settleOutcome = settlePending(world);
                if (settleOutcome) expect(settleOutcome.foes).toBe(scenario.targetFoes.slice().sort().join('+'));
                let { herb, silver } = world.session.state.resources;
                let herbUsed = 0, silverSpent = 0;
                const stop = world.session.subscribe(({ resources }) => {
                    herbUsed += Math.max(0, herb - resources.herb);
                    silverSpent += Math.max(0, silver - resources.silver);
                    ({ herb, silver } = resources);
                });
                const prep = applyVariant(world, variant);
                const loop = recoveryLoop(world, scenario.targetFoes, scenario.targetMap, settleOutcome, prep.waitMinutes);
                stop();
                expect(loop.losses).toBeLessThanOrEqual(loop.fights);
                expect(loop.targetFights).toBeLessThanOrEqual(loop.fights);
                if (loop.firstWinStep !== null) expect(loop.targetFights).toBeGreaterThan(0);
                rows.push({ variant, applicable: prep.ok, note: prep.note, ...loop, herbUsed, silverSpent });
            }
            expect(rows).toHaveLength(VARIANTS.length);
            if (scenario.id === 'nanzhong-normal') normalRows = rows;
            writeOnce(`p11-${scenario.id}.json`, JSON.stringify({ scenario: scenario.id, label: scenario.label, rows }, null, 2) + '\n');
            readme.push(`## ${scenario.id} · ${scenario.label}`, '',
                '| 变体 | 可用 | 说明 | 整备后首战步 | 目标首胜步 | 战斗 | 目标接战 | 败场 | 等待分钟 | 药 | 银 |',
                '|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|');
            for (const r of rows) {
                const win = r.firstWinStep ?? (r.targetFights ? '未胜' : '未接敌');
                readme.push(`| ${r.variant} | ${r.applicable ? '是' : '否'} | ${r.note} | ${r.firstFightStep ?? '—'} | ${win} | ${r.fights} | ${r.targetFights} | ${r.losses} | ${r.waitMinutes} | ${r.herbUsed} | ${r.silverSpent} |`);
            }
            readme.push('');
        }
        writeOnce('README.md', readme.join('\n') + '\n');
        // 基线必须能胜（60 分钟口径的全路线复现里南中普通首格十余败内即胜），否则探针本身错了。
        expect(normalRows.find(r => r.variant === 'retry-only')?.firstWinStep ?? null).not.toBeNull();
    });
});
