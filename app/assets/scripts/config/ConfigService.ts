import { EventBus, GameEvents } from '../core/EventBus';

/**
 * 配置服务：客户端读取 shared-config 的**唯一入口**。
 *
 * <p>业务模块不允许自己 load JSON。理由和铁律一致：配置一旦有了第二个来源，
 * 就一定会出现「某个界面用的还是老表」的情况，而这种 bug 极难复现。
 *
 * <p>加载后必须与上报给服务端的版本一致；不一致时广播 CONFIG_NEED_UPDATE，
 * 由流程层负责热更。**不允许在版本不一致的情况下继续进战斗。**
 */

/**
 * 卡牌定义。字段口径与服务端 `RoleDef`、总计划 v1.5 一一对应，
 * 改 schema 必须两端同时改——客户端多一个字段就会「悄悄按默认值渲染」。
 *
 * camp 用英码：`WEI / SHU / WU / GOD / DEMON`，`ANY` 表示由玩家自选（魂卡、君主卡）。
 * 没有「群」阵营，群雄人物只出 GOD / DEMON / SOUL 版本。
 * profession 四职业：`WARRIOR 武将 / STRATEGIST 谋士 / SUPPORT 辅助 / GUARD 护卫`。
 *
 * 注意：这里**没有 name 字段**。人物名与图鉴出处都在 term.json，
 * 数值表只存词条 id —— 服务端校验器会拦截任何漏进来的字面量文案。
 */
export interface RoleDef {
    id: number;
    nameTerm: number;
    /**
     * HERO = 进卡池的武将卡；LORD = 君主模板行（每职业一行，共 4 行）。
     *
     * 客户端必须靠它分流：LORD 行不是卡，不能进卡包、不进图鉴列表、不显示星级，
     * 它的 rarity 恒为 0、skills 恒为 [0,0,0,0]（技能全部来自君主技能库）。
     * 把它们混在一起渲染，图鉴里会出现 4 个"0 星君主·武将"。
     */
    roleType: 'HERO' | 'LORD';
    rarity: number;
    camp: 'WEI' | 'SHU' | 'WU' | 'GOD' | 'DEMON' | 'ANY';
    profession: 'WARRIOR' | 'STRATEGIST' | 'SUPPORT' | 'GUARD';
    /** 历史三国题材：出处标注（正史/演义/虚构），图鉴与文案必须展示 */
    historyTag: string;
    alignment: string;
    bioTerm: number;
    base: { hp: number; atk: number; pdef: number; mdef: number; spd: number };
    growth: { hp: number; atk: number; pdef: number; mdef: number; spd: number };
    /** 固定 4 槽，下标即装配位置：0/1 主动技，2/3 被动技 */
    skills: number[];
    rarityColor: string;
    art: { icon: string; battle: string; placeholder: boolean };
}

/** 技能定义。引擎只认 trigger，slotType 只是给玩家看的分类与君主装配依据。 */
export interface SkillDef {
    id: number;
    nameTerm: number;
    slotType: 'ACTIVE' | 'PASSIVE' | 'ATTACK';
    trigger: {
        on: 'TURN_READY' | 'BATTLE_START' | 'ROUND_START' | 'ON_HIT' | 'HP_BELOW' | 'ALLY_DEAD';
        /** HP_BELOW 的血量阈值，万分比 */
        pct?: number;
        /** 整场战斗内的触发次数上限 */
        limitPerBattle?: number;
    };
    cooldown: number;
    priority: number;
    damageType: 'PHYSICAL' | 'MAGIC';
    targetType: string;
    /** 引擎内置技能（如普攻），不占用任何技能槽 */
    builtIn?: boolean;
    descTerm: number;
}

/**
 * 词条。exZh 是扩展中文（异体、评书说法），没有就留空串。
 * 显示优先用 exZh，为空时回退 zh —— 三国题材同一句台词常有多种写法。
 */
export interface TermDef {
    id: number;
    zh: string;
    exZh: string;
    type: 'NAME' | 'SKILL_NAME' | 'SKILL_DESC' | 'BUFF_NAME' | 'BUFF_DESC' | 'BIO';
}

/** 服务端 GET /api/version 的返回。 */
export interface ServerVersionInfo {
    configVersion: string;
    clientVersion: string;
    minClientVersion: string;
    sqlVersion: number;
    clientTooOld: boolean;
    requirement: string;
}

interface TableDef<T> {
    table: string;
    rows: T[];
}

class ConfigService {
    private version = '';
    private clientVersion = '';
    private roles = new Map<number, RoleDef>();
    private skills = new Map<number, SkillDef>();
    private terms = new Map<number, TermDef>();

    /** 客户端已加载的配置版本。随每个请求上报给服务端。 */
    get configVersion(): string {
        return this.version;
    }

    /** 客户端资源包版本。启动时上报服务端，过旧会被要求整体重下。 */
    get clientPackageVersion(): string {
        return this.clientVersion;
    }

    /**
     * @param loadJson 由上层（资源管理器）提供的 JSON 读取实现。
     *                  这里不直接 import 资源，是为了让本模块可单测、不依赖 Cocos 运行时。
     * @param clientVersion 客户端资源包版本，由构建注入；不传时退回 version.json 里的声明值。
     */
    async load(loadJson: (path: string) => Promise<string>, clientVersion = ''): Promise<void> {
        // 统一在这里剥掉 BOM：PowerShell 5.1 的 `Set-Content -Encoding UTF8` 会写 BOM，
        // 而 JSON.parse 遇到 BOM 直接抛错。导表脚本若在 Windows 上跑就会产出这种文件，
        // 在服务端（Java 侧不受影响）与客户端之间制造一个只在 Windows 上复现的诡异 bug。
        const readText = async (p: string): Promise<unknown> =>
            JSON.parse((await loadJson(p)).replace(/^\uFEFF/, ''));

        const versionJson = (await readText('config/version.json')) as {
            configVersion: string;
            clientVersion: string;
        };
        const termTable = (await readText('config/term.json')) as TableDef<TermDef>;
        const roleTable = (await readText('config/role.json')) as TableDef<RoleDef>;
        const skillTable = (await readText('config/skill.json')) as TableDef<SkillDef>;

        this.terms.clear();
        for (const t of termTable.rows) {
            this.terms.set(t.id, t);
        }
        this.roles.clear();
        for (const r of roleTable.rows) {
            this.roles.set(r.id, r);
        }
        this.skills.clear();
        for (const s of skillTable.rows) {
            this.skills.set(s.id, s);
        }
        this.version = versionJson.configVersion;
        this.clientVersion = clientVersion || versionJson.clientVersion;

        // 词条表是所有文案的唯一来源：表里若出现悬空引用，界面会渲染出空白或 undefined，
        // 而这种问题在真机上表现为「某个名字不见了」，极难定位。所以在这里就炸掉。
        const missing = this.findMissingTerms();
        if (missing.length > 0) {
            throw new Error(`[Config] 有 ${missing.length} 处文案词条缺失: ${missing.join(', ')}`);
        }

        console.log(
            `[Config] 加载完成 version=${this.version} clientVersion=${this.clientVersion} ` +
                `roles=${this.roles.size} skills=${this.skills.size} terms=${this.terms.size}`,
        );
    }

    /** 找出所有「引用了不存在的词条」的地方，附带上下文方便直接改表。 */
    private findMissingTerms(): string[] {
        const out: string[] = [];
        const need = (id: number, where: string) => {
            if (!this.terms.has(id)) {
                out.push(`${where} -> term ${id}`);
            }
        };
        for (const r of this.roles.values()) {
            need(r.nameTerm, `role ${r.id}.nameTerm`);
            need(r.bioTerm, `role ${r.id}.bioTerm`);
            for (const sid of r.skills) {
                const s = this.skills.get(sid);
                if (s) {
                    need(s.nameTerm, `skill ${s.id}.nameTerm`);
                    need(s.descTerm, `skill ${s.id}.descTerm`);
                }
            }
        }
        return out;
    }

    /** 词条文本。找不到时返回显眼的占位串，而不是空串或 undefined——空串会被静默渲染成空白。 */
    term(id: number): string {
        const t = this.terms.get(id);
        if (!t) {
            return `[词条${id}]`;
        }
        return t.exZh && t.exZh.length > 0 ? t.exZh : t.zh;
    }

    roleName(id: number): string {
        const r = this.roles.get(id);
        return r ? this.term(r.nameTerm) : `[武将${id}]`;
    }

    skillName(id: number): string {
        const s = this.skills.get(id);
        return s ? this.term(s.nameTerm) : `[技能${id}]`;
    }

    skillDesc(id: number): string {
        const s = this.skills.get(id);
        return s ? this.term(s.descTerm) : '';
    }

    roleBio(id: number): string {
        const r = this.roles.get(id);
        return r ? this.term(r.bioTerm) : '';
    }

    /**
     * 与服务端版本对齐检查。
     * 不一致就走热更并广播，绝不静默继续——这是铁律第 6 条的客户端实现。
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

    allRoles(): RoleDef[] {
        return Array.from(this.roles.values());
    }
}

export const configService = new ConfigService();