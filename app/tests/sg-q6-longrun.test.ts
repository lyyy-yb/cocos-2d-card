/**
 * Q6（2026-12-16 复核）· 长程模拟变体：Q1 修复后的八图基线。
 *
 * 为什么存在：正式集成门禁只断言前三图（1500 步）。复核把步数扩到 6000 后发现
 * 最好只通六图、荆州累计 333 败、全程只主动打造 1 件——中后期培养节奏存疑。
 * Q1 修复（伤员不再参战）改变了长程动态，本文件在**同一套无头机器人策略**下
 * 重跑 6000 步，产出 Q1 后的逐图基线，作为下一轮「配装/转职/机关/寻路策略对照」的参照。
 *
 * 默认跳过（6000 步会拖慢门禁套件）；跑法：
 *   SG_Q6_STEPS=6000 npx vitest run tests/sg-q6-longrun.test.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Result } from '../assets/scripts/standalone/domain';
import { config, expectOk, newWorld, reopen, stepGrid } from './sg-testkit';
import type { ManualPolicy, World } from './sg-testkit';

const ROOT = resolve(__dirname, '..', '..');
const EVIDENCE_DIR = join(ROOT, 'docs', 'evidence', '2026-12-16-开发质量复核');
const MAX_STEPS = Number(process.env.SG_Q6_STEPS ?? 0);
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

function runLong(policy: ManualPolicy): LongReport {
    const world = newWorld();
    const report: LongReport = {
        steps: 0, battles: 0, losses: 0, waits: 0, waitedHours: 0,
        forged: 0, promoted: 0, recruited: 0,
        firstClearSteps: {}, lossMap: {}, finalMaps: {}, finalRoster: [], finalResources: {},
    };
    const lossesAtNode: Record<string, number> = {};
    let idleSteps = 0;
    for (let step = 0; step < MAX_STEPS; step += 1) {
        report.steps = step + 1;
        const session = world.session;
        const state = session.state;

        session.collectProduction();
        const lockedNeeds = config.maps
            .filter((m) => !session.state.maps[m.id].unlocked && m.unlock.buildingId)
            .map((m) => m.unlock.buildingId as string);
        for (const id of [...new Set([...lockedNeeds, ...BUILD_ORDER])]) session.upgradeBuilding(id);

        let recruited = false;
        for (const hero of config.heroes) {
            if (hero.acquire === 'tavern' && !state.heroes[`hero:${hero.id}`] && attempt(session.recruitHero(hero.id))) {
                recruited = true;
                report.recruited += 1;
            }
        }
        if (recruited) session.autoFormation();

        for (const blueprintId of state.knownBlueprintIds) {
            const row = config.equipment.find((e) => e.id === blueprintId)!;
            if (Object.values(state.items).some((item) => item.blueprintId === blueprintId)) continue;
            if (state.resources.blueprint < 1) continue;
            const forged = session.forge(blueprintId);
            if (!forged.ok) continue;
            report.forged += 1;
            const wearer = state.formation
                .map((uid) => (uid ? state.heroes[uid] : undefined))
                .find((hero) => hero && !hero.equipment[row.slot]);
            if (wearer) session.equipItem(wearer.uid, forged.value.uid);
        }
        for (const item of Object.values(state.items)) session.enhanceEquipment(item.uid);
        for (const uid of state.formation) {
            if (uid && attempt(session.promoteHero(uid))) report.promoted += 1;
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
        if (!hasHealthy()) session.autoFormation();
        if (!hasHealthy()) {
            if (attempt(session.emergencyRelief())) healWounded();
            session.autoFormation();
        }

        for (const uid of state.formation) {
            const hero = uid ? state.heroes[uid] : undefined;
            if (!hero || hero.tactics) continue;
            const row = config.heroes.find((h) => h.id === hero.heroId);
            if (!row) continue;
            attempt(session.setTactics(hero.uid, { [row.basicSkillId]: { target: 'backEnemy' } }));
        }

        if (!session.state.expedition) {
            const target = config.maps
                .filter((m) => session.state.maps[m.id].unlocked && !session.state.maps[m.id].firstCleared)
                .sort((a, b) => b.order - a.order)[0];
            if (!target) {
                world.advanceClock(30 * 60 * 1000);
                report.waits += 1;
                report.waitedHours += 0.5;
                idleSteps += 1;
                if (idleSteps > 200) break;
                continue;
            }
            idleSteps = 0;
            expectOk(session.startExpedition(target.id), `进入 ${target.id}`);
        }

        const move = stepGrid(session, policy);
        if (move.kind === 'battle') {
            report.battles += 1;
            if (move.outcome !== 'win') {
                report.losses += 1;
                const lossMapId = (move.settlementKey || '').split(':')[1] ?? 'unknown';
                report.lossMap[lossMapId] = (report.lossMap[lossMapId] || 0) + 1;
                lossesAtNode[move.settlementKey || 'unknown'] = (lossesAtNode[move.settlementKey || 'unknown'] || 0) + 1;
                if (lossesAtNode[move.settlementKey || 'unknown'] >= RETREAT_AFTER_LOSSES && session.state.expedition) {
                    session.retreat();
                    lossesAtNode[move.settlementKey || 'unknown'] = 0;
                }
                world.advanceClock(60 * 60 * 1000);
                report.waits += 1;
                report.waitedHours += 1;
            }
        } else if (move.kind === 'retreat' || move.kind === 'blocked') {
            world.advanceClock(30 * 60 * 1000);
            report.waits += 1;
            report.waitedHours += 0.5;
            if (move.kind === 'blocked') {
                idleSteps += 1;
                if (idleSteps > 200) break;
                continue;
            }
        }

        // 首通记录：stepGrid 结算胜利后主目标达成会自动回城，这里事后核对首通步数。
        for (const map of config.maps) {
            if (world.session.state.maps[map.id]?.firstCleared && report.firstClearSteps[map.id] === undefined) {
                report.firstClearSteps[map.id] = step + 1;
            }
        }
    }
    const final = world.session.state;
    for (const map of config.maps) {
        report.finalMaps[map.id] = final.maps[map.id]?.firstCleared ? '首通' : (final.maps[map.id]?.unlocked ? '已解锁' : '未解锁');
    }
    report.finalRoster = Object.values(final.heroes)
        .filter((hero) => final.formation.includes(hero.uid))
        .map((hero) => `${hero.heroId}:Lv${hero.level}+${hero.promotion}`);
    report.finalResources = { ...final.resources } as Record<string, number>;
    return report;
}

describe('Q6 · 6000 步长程基线（Q1 后，SG_Q6_STEPS 触发）', () => {
    it.skipIf(MAX_STEPS <= 0)('无头机器人长程跑，产出逐图基线证据', () => {
        const report = runLong('manual');
        mkdirSync(EVIDENCE_DIR, { recursive: true });
        writeFileSync(join(EVIDENCE_DIR, 'q6-longrun-post-q1.json'),
            JSON.stringify({ steps: MAX_STEPS, policy: 'manual', report }, null, 2) + '\n', 'utf8');
        // 只做健康性断言（这条是测量，不是门禁）：不变量由正式集成测试把守。
        expect(report.steps).toBeGreaterThan(0);
    }, 3600000);
});
