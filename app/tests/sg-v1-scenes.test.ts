/**
 * V1 首轮试玩固定场景档生成（P0-4）。默认跳过；SG_V1_SCENES=1 时运行，
 * 在 docs/evidence/2026-12-19-质量复核/v1-scenes/ 写出三个演练信封（纯 JSON，可直接核对/导入）
 * 与一份 README.md（构造方法与对账数据）。重跑以 -r2 后缀另存，不覆盖历史。
 *
 * - 全军重伤零药无替补：南中首败前现场（P0-1 快照）改成全员带伤、0 药。
 * - 虎牢两败：自动战斗战至虎牢首领，败两场后回城整备中的现场。
 * - 赤壁战前：虎牢已通、工坊一级、库存 420/120/30、团盾可造未拥有（QX1 冲突样例原话口径）。
 * - 塔页验证-650胜后：塔页跨组浏览与历史归属验证档（模拟器验证 T1/T2 用）。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { config, expectOk, newWorld, reopen, stepGrid } from './sg-testkit';

const ROOT = resolve(__dirname, '..', '..');
const OUT = join(ROOT, 'docs', 'evidence', '2026-12-19-质量复核', 'v1-scenes');
const run = process.env.SG_V1_SCENES === '1';
const KEY = 'sgcity.save.main';
const BASE_NOW = 1764547200000;

/** 重跑不覆盖：目标名存在时追加 -r2/-r3（支持任意扩展名）。 */
function writeOnce(name: string, data: string): string {
    let p = join(OUT, name);
    for (let n = 2; existsSync(p); n += 1) p = join(OUT, name.replace(/(\.[^.]+)$/, `-r${n}$1`));
    writeFileSync(p, data);
    return p;
}

function envelopeOf(world: ReturnType<typeof newWorld>): { state: Record<string, unknown> } {
    return JSON.parse(world.storage.get(KEY)!);
}

describe('V1 固定场景档', () => {
    it.skipIf(!run)('生成三个演练信封、塔页验证档与 README', () => {
        mkdirSync(OUT, { recursive: true });
        const readme: string[] = [
            '# V1 首轮试玩固定场景档（P0-4）', '',
            '由 `SG_V1_SCENES=1 npx vitest run tests/sg-v1-scenes.test.ts` 生成，信封为纯 JSON。',
            '演练用独立存储（导入演练档前先备份主档），进入、退出、强退重开后核对玩家主档未被覆盖。',
            '',
        ];

        // ---- 场景一：全军重伤零药无替补（南中，5 分钟等待口径）。 ----
        {
            const base = JSON.parse(readFileSync(join(ROOT, 'docs', 'evidence', '2026-12-19-质量复核',
                'repro', 'snapshot-gear-mix0-seed4-w5-pre-first-nanzhong-loss.json'), 'utf8')) as {
                envelope: { state: Record<string, unknown> };
            };
            const env = base.envelope;
            const st = env.state as { resources: Record<string, number>; heroes: Record<string, { injured?: number; recoverySince?: number }> };
            st.resources.herb = 0;
            let i = 0;
            for (const hero of Object.values(st.heroes)) {
                hero.injured = Math.max(1, (i % 3) + 1);
                delete hero.recoverySince;
                i += 1;
            }
            writeOnce('全军重伤零药无替补.json', JSON.stringify(env, null, 2) + '\n');
            readme.push('## 全军重伤零药无替补.json', '',
                '- 底版：P0-1 南中首败前现场（gear/seed4/w5 第 219 步），全员置 1~3 层重伤、草药清零。',
                '- 预期：玩家能独立找到出口（等待足员/医帐说明），医帐与战报给得出恢复条件。', '');
        }

        // ---- 场景二：虎牢两败。 ----
        {
            const world = newWorld({ startNow: BASE_NOW + 1 * 86400000 });
            const s = world.session;
            const boss = config.maps.find(m => m.id === 'map-02')!.grid!.cells.find(c => c.type === 'boss')!;
            const bossCell = 'map-02/' + boss.x + ',' + boss.y;
            let losses = 0;
            let guard = 0;
            const healAll = () => {
                for (const hero of Object.values(s.state.heroes)) {
                    if ((hero.injured ?? 0) > 0) s.recoverHero(hero.uid);
                }
            };
            while (losses < 2 && guard < 3000) {
                guard += 1;
                world.advanceClock(20000);
                s.collectProduction();
                healAll();
                if (!s.state.formation.some(uid => uid && (s.state.heroes[uid!].injured ?? 0) === 0)) {
                    s.autoFormation();
                }
                if (!s.state.expedition) {
                    const target = config.maps
                        .filter(m => s.state.maps[m.id].unlocked && !s.state.maps[m.id].firstCleared)
                        .sort((a, b) => b.order - a.order)[0];
                    if (!target) break;
                    if (!s.state.resources.food) { world.advanceClock(1800000); continue; }
                    if (target.id === 'map-02') {
                        // 有伤员时一键布阵会拒绝（EXPEDITION_INJURED）：保持当前编队直接进图，与长测同口径。
                        s.autoDeploy(s.state.activeSquadId);
                    }
                    const started = s.startExpedition(target.id);
                    if (!started.ok) {
                        // 全员重伤且无药：等伤病自然恢复（与玩家「等待足员」同一手段），下个循环再进。
                        world.advanceClock(30 * 60000);
                        s.refreshInjuries();
                    }
                    continue;
                }
                const move = stepGrid(s, 'auto', true);
                if (move.kind === 'battle' && move.encounter === bossCell && move.outcome === 'lose') losses += 1;
                if (move.kind === 'blocked' || move.kind === 'retreat') world.advanceClock(30 * 60000);
            }
            expect(losses).toBe(2);
            // 败两场后玩家会等待/整备：推进 5 分钟再落档，现场带伤员与余粮。
            world.advanceClock(5 * 60000);
            s.refreshInjuries();
            const env = envelopeOf(world);
            const st = env.state as {
                maps: Record<string, { firstCleared?: boolean }>;
                heroes: Record<string, { uid: string; heroId: string; injured?: number }>;
                resources: Record<string, number>;
            };
            expect(st.maps['map-01']?.firstCleared).toBe(true);
            expect(st.maps['map-02']?.firstCleared ?? false).toBe(false);
            writeOnce('虎牢两败.json', JSON.stringify(env, null, 2) + '\n');
            readme.push('## 虎牢两败.json', '',
                `- 自动战斗败于虎牢首领（${bossCell}）两场后回城整备，步骤上限 ${guard}。`,
                '- 伤员：' + Object.values(st.heroes).filter(h => (h.injured ?? 0) > 0)
                    .map(h => `${h.heroId}×${h.injured}`).join('、') + '。',
                `- 库存：草药 ${st.resources.herb}、粮 ${st.resources.food}、银 ${st.resources.silver}。`,
                '- 预期：玩家在虎牢主动调整（站位/阵法/换装/换人/治疗）并解释结果。', '');
        }

        // ---- 场景三：赤壁战前（QX1 冲突样例原话口径）。 ----
        {
            const world = newWorld({ startNow: BASE_NOW + 2 * 86400000 });
            const env = envelopeOf(world);
            const st = env.state as {
                maps: Record<string, { firstCleared?: boolean; unlocked?: boolean }>;
                buildings: Record<string, number>;
                resources: Record<string, number>;
            };
            st.maps['map-01'].firstCleared = true;
            st.maps['map-02'].firstCleared = true;
            st.maps['map-02'].unlocked = true;
            st.maps['map-03'].unlocked = false;
            st.buildings.workshop = 1;
            st.resources.silver = 420;
            st.resources.wood = 120;
            st.resources.iron = 30;
            env.state.lastProductionAt = BASE_NOW + 2 * 86400000;
            world.storage.set(KEY, JSON.stringify(env));
            world.session = reopen(world);
            const s = world.session;
            const up = s.costOf('building', 'workshop');
            expect(up.ok).toBe(true);
            const forge = s.costOf('forge', 'eq-01-shield');
            expect(forge.ok).toBe(true);
            if (!up.ok || !forge.ok) throw new Error('报价失败');
            // 与 QX1 已测样例对账：升级 360银/120木/30铁 全够，造盾 100银/18铁 全够，合计不够。
            expect(up.value.cost).toEqual({ silver: 360, wood: 120, iron: 30 });
            expect(forge.value.cost).toEqual({ silver: 100, iron: 18 });
            writeOnce('赤壁战前-420-120-30.json', JSON.stringify(env, null, 2) + '\n');
            readme.push('## 赤壁战前-420-120-30.json', '',
                '- 虎牢已通、工坊一级、赤壁未开放（差工坊二级）、团盾可造未拥有、固定时钟无待领产出。',
                `- 升工坊报价 ${JSON.stringify(up.value.cost)}（当前库存可付）；造团盾报价 ${JSON.stringify(forge.value.cost)}（可付）。`,
                '- 两项合计 460银/120木/48铁 > 库存：只能先做一项，做完另一项差 40 银 18 铁。',
                '- 预期：玩家能独立找到剩余条件与入口，并解释造盾的代价。', '');
        }

        // ---- 塔页验证档：650 已胜、续战 651、零倒地已达成。 ----
        {
            const world = newWorld({ startNow: BASE_NOW + 3 * 86400000 });
            const unlockToFloor = (floor: number) => {
                const env = envelopeOf(world);
                const st = env.state as { tower: Record<string, unknown> };
                st.tower.maxUnlocked = floor;
                st.tower.maxCleared = floor - 1;
                st.tower.resumeFloor = floor;
                world.storage.set(KEY, JSON.stringify(env));
                world.session = reopen(world);
            };
            unlockToFloor(650);
            const s = world.session;
            expectOk(s.setTowerGoal(650, 'no-downs'), '选零倒地');
            const key = expectOk(s.challengeTowerFloor(650), '入场 650');
            const summary = {
                outcome: 'win', ticks: 60, allyAlive: 6, allyHpPermille: 1000, rounds: 2, checksum: 12345,
                allyHpPermilleByUid: {}, allyEnergyByUid: {}, allyCooldownsByUid: {},
                downedCounts: {}, downedAtEnd: [],
                unitStats: ['hero:a', 'hero:b', 'hero:c', 'hero:d', 'hero:e', 'hero:f'].map((uid, i) => ({
                    uid, side: 'ally', actions: 1, damageDealt: 0, healingDone: 0, damageTaken: 0,
                    downedCount: 0, ailmentApplied: 0, ailmentResisted: 0, lastDownedBy: null,
                })),
            } as Parameters<typeof s.settleTowerBattle>[1];
            expectOk(s.settleTowerBattle(key, summary, []), '650 胜');
            expect(s.state.tower.resumeFloor).toBe(651);
            writeOnce('塔页验证-650胜后.json', JSON.stringify(envelopeOf(world), null, 2) + '\n');
            readme.push('## 塔页验证-650胜后.json', '',
                '- 650 已胜（零倒地达成）、续战 651、历史按入场方案记录并验证。',
                '- 预期：塔页默认显示 651~660；点「上一层」浏览 650 仍能看到目标（满血通关/零倒地通关）与「上次通关所用方案」。',
                '- 演练路径：主城 → 试炼塔 → 上一层 → 详情完整；返回主城再进，续战层仍是 651。', '');
        }

        writeOnce('README.md', readme.join('\n') + '\n');
    });
});
