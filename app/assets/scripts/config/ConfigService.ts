import { EventBus, GameEvents } from '../core/EventBus';

/**
 * 配置服务：客户端读取 shared-config 的**唯一入口**。
 *
 * <p>业务模块不允许自己 load JSON。理由和铁律一致：配置一旦有了第二个来源，
 * 就一定会出现「某个界面用的还是老表」的情况，而这种 bug 极难复现。
 *
 * <p>加载后必须与服务端版本一致；不一致时广播 CONFIG_NEED_UPDATE，
 * 由流程层负责热更。**不允许在版本不一致的情况下继续进战斗。**
 *
 * <p>本模块不 import 任何 Cocos 模块：表的读取方式由上层注入，这样它能脱离引擎单测。
 */

/**
 * 卡牌定义。字段口径与服务端 `RoleDef` 一一对应，改 schema 必须两端同时改。
 *
 * camp 用英码：`WEI / SHU / WU / GOD / DEMON`，`ANY` 表示由玩家自选（魂卡、君主卡）。
 * profession 四职业：`WARRIOR 武将 / STRATEGIST 谋士 / SUPPORT 辅助 / GUARD 护卫`。
 *
 * **名字的来源按 roleType 分流**（与服务端校验器同一口径）：
 * - HERO：名字与传记在人物表 `person.json`（`personId` → `person.nameTerm`），本行 nameTerm/bioTerm 为 0；
 * - LORD（君主模板）/ MONSTER（关卡小兵）：不是人物，名字自带在 `nameTerm`。
 */
export interface RoleDef {
    id: number;
    personId: number;
    version: 'BASE' | 'GOD' | 'DEMON' | 'SOUL';
    nameTerm: number;
    bioTerm: number;
    /** HERO 进卡池；LORD 君主模板（不是卡，不进卡包与图鉴）；MONSTER 关卡小兵 */
    roleType: 'HERO' | 'LORD' | 'MONSTER';
    rarity: number;
    camp: 'WEI' | 'SHU' | 'WU' | 'GOD' | 'DEMON' | 'ANY';
    profession: 'WARRIOR' | 'STRATEGIST' | 'SUPPORT' | 'GUARD';
    /** 出处标注（正史/演义/虚构），图鉴与文案必须展示 */
    historyTag: string;
    base: { hp: number; atk: number; pdef: number; mdef: number; spd: number };
    growth: { hp: number; atk: number; pdef: number; mdef: number; spd: number };
    /** 固定 4 槽，下标即装配位置：0/1 主动技，2/3 被动技；0 = 空槽 */
    skills: number[];
    rarityColor: string;
    art: { icon: string; battle: string; placeholder: boolean };
}

/** 人物（person.json）：名字、传记、演义定位挂在人物上，数值挂在卡上。 */
export interface PersonDef {
    id: number;
    nameTerm: number;
    alignment: string;
    bioTerm: number;
}

/** 技能定义。引擎只认 trigger，slotType 只是给玩家看的分类与君主装配依据。 */
export interface SkillDef {
    id: number;
    nameTerm: number;
    slotType: 'ACTIVE' | 'PASSIVE' | 'ATTACK';
    trigger: {
        on: 'TURN_READY' | 'BATTLE_START' | 'ROUND_START' | 'ON_HIT' | 'HP_BELOW' | 'ALLY_DEAD';
        /** HP_BELOW 的血量阈值，配置口径是百分数（25 = 25%） */
        pct?: number;
        /** 整场战斗内的触发次数上限 */
        limitPerBattle?: number;
    };
    cooldown: number;
    priority: number;
    damageType: 'PHYSICAL' | 'MAGIC';
    targetType: string;
    descTerm: number;
}

/** 关卡（stage.json）。客户端只用来展示，掉落与胜负一律以服务端结算为准。 */
export interface StageDef {
    id: number;
    chapterId: number;
    order: number;
    nameTerm: number;
    plotBefore: number;
    plotAfter: number;
    stamina: number;
    recommendPower: number;
    monsters: { slot: number; roleId: number; level: number }[];
}

export interface ChapterDef {
    id: number;
    order: number;
    nameTerm: number;
}

/**
 * 词条。exZh 是扩展中文（异体、评书说法），没有就留空串。
 * 显示优先用 exZh，为空时回退 zh —— 三国题材同一句台词常有多种写法。
 */
export interface TermDef {
    id: number;
    zh: string;
    exZh: string;
    type: 'NAME' | 'SKILL_NAME' | 'SKILL_DESC' | 'BUFF_NAME' | 'BUFF_DESC' | 'BIO'
        | 'CHAPTER_NAME' | 'STAGE_NAME' | 'PLOT';
}

interface TableDef<T> {
    table: string;
    rows: T[];
}

/** 客户端要读的表。服务端还有 buff / camp / const / drop，客户端暂时不用就不加载。 */
export const CLIENT_TABLES = ['version', 'term', 'person', 'role', 'skill', 'chapter', 'stage'] as const;

class ConfigService {
    private version = '';
    private clientVersion = '';
    private roles = new Map<number, RoleDef>();
    private persons = new Map<number, PersonDef>();
    private skills = new Map<number, SkillDef>();
    private terms = new Map<number, TermDef>();
    private stages = new Map<number, StageDef>();
    private chapters = new Map<number, ChapterDef>();

    /** 客户端已加载的配置版本。开打请求必须带上，服务端不一致就拒绝（铁律 6）。 */
    get configVersion(): string {
        return this.version;
    }

    /** 客户端资源包版本。启动时上报服务端，过旧会被要求整体重下。 */
    get clientPackageVersion(): string {
        return this.clientVersion;
    }

    /**
     * @param loadTable 由上层（资源管理器）提供：参数是表名（不带扩展名），返回已解析的 JSON。
     * @param clientVersion 客户端资源包版本，由构建注入；不传时退回 version.json 里的声明值。
     */
    async load(loadTable: (name: string) => Promise<unknown>, clientVersion = ''): Promise<void> {
        const rows = async <T>(name: string): Promise<T[]> => ((await loadTable(name)) as TableDef<T>).rows;
        const versionJson = (await loadTable('version')) as { configVersion: string; clientVersion: string };

        fill(this.terms, await rows<TermDef>('term'));
        fill(this.persons, await rows<PersonDef>('person'));
        fill(this.roles, await rows<RoleDef>('role'));
        fill(this.skills, await rows<SkillDef>('skill'));
        fill(this.chapters, await rows<ChapterDef>('chapter'));
        fill(this.stages, await rows<StageDef>('stage'));
        this.version = versionJson.configVersion;
        this.clientVersion = clientVersion || versionJson.clientVersion;

        // 词条表是所有文案的唯一来源：悬空引用在真机上表现为「某个名字不见了」，极难定位。在这里就炸掉。
        const missing = this.findMissingTerms();
        if (missing.length > 0) {
            throw new Error(`[Config] 有 ${missing.length} 处文案词条缺失: ${missing.join(', ')}`);
        }
        console.log(`[Config] 加载完成 version=${this.version} clientVersion=${this.clientVersion} `
            + `roles=${this.roles.size} skills=${this.skills.size} terms=${this.terms.size} stages=${this.stages.size}`);
    }

    /** 找出所有「引用了不存在的词条/人物」的地方，附带上下文方便直接改表。 */
    private findMissingTerms(): string[] {
        const out: string[] = [];
        const need = (id: number, where: string) => {
            if (!this.terms.has(id)) {
                out.push(`${where} -> term ${id}`);
            }
        };
        for (const p of this.persons.values()) {
            need(p.nameTerm, `person ${p.id}.nameTerm`);
            need(p.bioTerm, `person ${p.id}.bioTerm`);
        }
        for (const r of this.roles.values()) {
            if (r.roleType === 'HERO') {
                if (!this.persons.has(r.personId)) {
                    out.push(`role ${r.id}.personId -> person ${r.personId}`);
                }
            } else {
                need(r.nameTerm, `role ${r.id}.nameTerm`);
            }
        }
        for (const s of this.skills.values()) {
            need(s.nameTerm, `skill ${s.id}.nameTerm`);
            need(s.descTerm, `skill ${s.id}.descTerm`);
        }
        for (const st of this.stages.values()) {
            need(st.nameTerm, `stage ${st.id}.nameTerm`);
        }
        for (const c of this.chapters.values()) {
            need(c.nameTerm, `chapter ${c.id}.nameTerm`);
        }
        return out;
    }

    /** 词条文本。找不到时返回显眼的占位串，而不是空串——空串会被静默渲染成空白。 */
    term(id: number): string {
        const t = this.terms.get(id);
        if (!t) {
            return `[词条${id}]`;
        }
        return t.exZh && t.exZh.length > 0 ? t.exZh : t.zh;
    }

    /** 卡名：HERO 走人物表，LORD / MONSTER 用自带的 nameTerm。 */
    roleName(id: number): string {
        const r = this.roles.get(id);
        if (!r) {
            return `[卡${id}]`;
        }
        if (r.roleType === 'HERO') {
            const p = this.persons.get(r.personId);
            return p ? this.term(p.nameTerm) : `[人物${r.personId}]`;
        }
        return this.term(r.nameTerm);
    }

    /** 技能名；0 是引擎普攻（战报里 SKILL_CAST.skillId = 0）。 */
    skillName(id: number): string {
        if (id === 0) {
            return '普攻';
        }
        const s = this.skills.get(id);
        return s ? this.term(s.nameTerm) : `[技能${id}]`;
    }

    skillDesc(id: number): string {
        const s = this.skills.get(id);
        return s ? this.term(s.descTerm) : '';
    }

    stageName(id: number): string {
        const s = this.stages.get(id);
        return s ? this.term(s.nameTerm) : `[关卡${id}]`;
    }

    chapterName(id: number): string {
        const c = this.chapters.get(id);
        return c ? this.term(c.nameTerm) : `[章节${id}]`;
    }

    /**
     * 与服务端版本对齐检查。
     * 不一致就广播并返回 false，绝不静默继续——这是铁律第 6 条的客户端实现。
     */
    verifyAgainstServer(serverVersion: string): boolean {
        if (serverVersion === this.version) {
            return true;
        }
        console.error(`[Config] 版本不一致 本地=${this.version} 服务端=${serverVersion}`);
        EventBus.emit(GameEvents.CONFIG_NEED_UPDATE, {
            clientVersion: this.version,
            serverVersion,
        });
        return false;
    }

    role(id: number): RoleDef | undefined {
        return this.roles.get(id);
    }

    stage(id: number): StageDef | undefined {
        return this.stages.get(id);
    }
}

function fill<T extends { id: number }>(map: Map<number, T>, rows: T[]): void {
    map.clear();
    for (const r of rows) {
        map.set(r.id, r);
    }
}

export const configService = new ConfigService();
