import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configService, PersonDef, RoleDef, SkillDef, StageDef, ChapterDef, TermDef } from '../assets/scripts/config/ConfigService';
import { EventBus, GameEvents } from '../assets/scripts/core/EventBus';

/** 造一套最小但自洽的配置（词条引用全部可解析）。 */
function makeTables(opts?: { danglingStageTerm?: number; roleWithoutPerson?: boolean }) {
    const term = (id: number, zh: string, type: TermDef['type'], exZh = ''): TermDef => ({ id, zh, exZh, type });
    const terms: TermDef[] = [
        term(10001, '关羽', 'NAME'),
        term(40001, '陈寿《三国志》', 'BIO'),
        term(90001, '谋士君主', 'NAME'),
        term(20001, '青龙偃月', 'SKILL_NAME'),
        term(30001, '造成120%物理伤害', 'SKILL_DESC'),
        term(70001, '桃园结义', 'CHAPTER_NAME'),
        term(71001, '破黄巾', 'STAGE_NAME'),
        term(90002, '黄巾贼', 'NAME'),
    ];
    const persons: PersonDef[] = [{ id: 501, nameTerm: 10001, alignment: '忠义', bioTerm: 40001 }];
    const roles: RoleDef[] = [
        {
            id: 10001, personId: 501, version: 'BASE', nameTerm: 0, bioTerm: 0, roleType: 'HERO',
            rarity: 5, camp: 'SHU', profession: 'WARRIOR', historyTag: '演义',
            base: { hp: 100, atk: 20, pdef: 10, mdef: 8, spd: 100 },
            skills: [20011, 20012, 20013, 20014], rarityColor: '#ffcc00',
            art: { icon: 'role_10001', battle: 'role_10001_b', placeholder: true },
        },
        {
            id: 90001, personId: 0, version: 'BASE', nameTerm: 90001, bioTerm: 0, roleType: 'LORD',
            rarity: 0, camp: 'ANY', profession: 'STRATEGIST', historyTag: '虚构',
            base: { hp: 80, atk: 18, pdef: 6, mdef: 12, spd: 90 },
            skills: [0, 0, 0, 0], rarityColor: '#ffffff',
            art: { icon: 'lord_01', battle: 'lord_01_b', placeholder: true },
        },
    ];
    if (opts?.roleWithoutPerson) {
        roles.push({
            id: 10002, personId: 999, version: 'BASE', nameTerm: 0, bioTerm: 0, roleType: 'HERO',
            rarity: 4, camp: 'WEI', profession: 'GUARD', historyTag: '演义',
            base: { hp: 90, atk: 10, pdef: 20, mdef: 5, spd: 80 },
            skills: [0, 0, 0, 0], rarityColor: '#cccccc',
            art: { icon: 'role_10002', battle: 'role_10002_b', placeholder: true },
        });
    }
    const skills: SkillDef[] = [
        {
            id: 20011, nameTerm: 20001, slotType: 'ACTIVE',
            trigger: { on: 'TURN_READY' }, cooldown: 3, priority: 100,
            damageType: 'PHYSICAL', targetType: 'ENEMY_SINGLE', descTerm: 30001,
        },
    ];
    const stages: StageDef[] = [{ id: 1001, chapterId: 1, order: 1, nameTerm: 71001, plotBefore: 0, plotAfter: 0, stamina: 6, monsters: [{ slot: 0, roleId: 90002, level: 1 }] }];
    const chapters: ChapterDef[] = [{ id: 1, order: 1, nameTerm: 70001 }];
    const tables: Record<string, unknown> = {
        version: { configVersion: '0.18.0', clientVersion: '0.14.0' },
        term: { table: 'term', rows: terms },
        person: { table: 'person', rows: persons },
        role: { table: 'role', rows: roles },
        skill: { table: 'skill', rows: skills },
        chapter: { table: 'chapter', rows: chapters },
        stage: { table: 'stage', rows: stages },
    };
    if (opts?.danglingStageTerm) {
        // 关键：stage 引用一个【不存在】的词条 id → findMissingTerms 必须拦下
        (stages[0] as StageDef).nameTerm = opts.danglingStageTerm;
    }
    return async (name: string): Promise<unknown> => {
        if (!(name in tables)) {
            throw new Error(`表不存在: ${name}`);
        }
        return tables[name];
    };
}

beforeEach(() => {
    // ConfigService 是单例，内部 Map 每次 load 会 fill 清空，但版本字段要防串测
    vi.restoreAllMocks();
});

describe('ConfigService', () => {
    it('加载后版本与索引正确，版本比对通过', async () => {
        await configService.load(makeTables());
        expect(configService.configVersion).toBe('0.18.0');
        expect(configService.clientPackageVersion).toBe('0.14.0');
        expect(configService.verifyAgainstServer('0.18.0')).toBe(true);
        expect(configService.stage(1001)).toBeDefined();
        expect(configService.role(10001)?.camp).toBe('SHU');
    });

    it('版本不一致 → 广播 CONFIG_NEED_UPDATE 并返回 false（铁律 6）', async () => {
        await configService.load(makeTables());
        const fired: unknown[] = [];
        EventBus.on(GameEvents.CONFIG_NEED_UPDATE, (p) => fired.push(p));
        expect(configService.verifyAgainstServer('0.19.0')).toBe(false);
        expect(fired.length).toBe(1);
    });

    it('HERO 卡名走人物表；LORD 用自带 nameTerm', async () => {
        await configService.load(makeTables());
        expect(configService.roleName(10001)).toBe('关羽');
        expect(configService.roleName(90001)).toBe('谋士君主');
    });

    it('exZh 优先于 zh', async () => {
        const loader = makeTables();
        await configService.load(loader);
        // 直接塞一条 exZh 词条再读：通过重新 load 覆盖 term 表
        await configService.load(async (name) => {
            const tables = await loader(name);
            if (name === 'term') {
                const t = (tables as { rows: TermDef[] }).rows;
                t[0].exZh = '关云长';
            }
            return tables;
        });
        expect(configService.term(10001)).toBe('关云长');
    });

    it('缺词条 → 显眼占位串而不是空串', async () => {
        await configService.load(makeTables());
        expect(configService.term(99999)).toBe('[词条99999]');
        expect(configService.roleName(88888)).toBe('[卡88888]');
        expect(configService.skillName(0)).toBe('普攻');
    });

    it('悬空词条引用 → load 直接抛错（不静默渲染空白）', async () => {
        await expect(configService.load(makeTables({ danglingStageTerm: 77777 }))).rejects.toThrow(/词条缺失/);
    });

    it('HERO 引用不存在的人物 → load 抛错', async () => {
        await expect(configService.load(makeTables({ roleWithoutPerson: true }))).rejects.toThrow(/词条缺失.*person 999/);
    });
});
