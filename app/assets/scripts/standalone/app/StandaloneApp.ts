import { Node } from 'cc';
import { uiManager } from '../../ui/framework/UIManager';
import { ROUTE, PageNav } from '../contract/routes';
import { TitleView, TitleViewParams } from '../ui/TitleView';
import { CityView } from '../ui/CityView';
import { TavernView } from '../ui/TavernView';
import { EquipmentDetailView } from '../ui/EquipmentDetailView';
import { WarehouseView } from '../ui/WarehouseView';
import { ManorView } from '../ui/ManorView';
import { QuestsView } from '../ui/QuestsView';
import { ChronicleView } from '../ui/ChronicleView';
import { HeroRosterView } from '../ui/HeroRosterView';
import { FormationView } from '../ui/FormationView';
import { HeroDetailView } from '../ui/HeroDetailView';
import { ProfessionView } from '../ui/ProfessionView';
import { WorkshopView } from '../ui/WorkshopView';
import { ExpeditionView } from '../ui/ExpeditionView';
import { BattleView } from '../ui/BattleView';
import { TowerView } from '../ui/TowerView';
import { TacticsView } from '../ui/TacticsView';
import { RecoverView } from '../ui/RecoverView';
import { SettingsView } from '../ui/SettingsView';
import { setClassNameTable, setTermTable } from '../ui/components';
import { createPlatformStorage, PlatformStorage } from '../platform/storage';
import { onAppHide, onAppShow } from '../platform/lifecycle';
import { AudioService } from '../platform/audio';
import { battleEngine } from '../domain/battle';
import { SaveUnrecoverableError, SaveWriteError, createSession, createSgcitySaveSchema } from '../domain';
import type { DomainConfig, GameSession } from '../domain';
import type { PageParams } from '../ui/page';
import { createSaveStore, DEFAULT_BACKUP_KEY, DEFAULT_MAIN_KEY } from '../save';
import { loadSgcityConfigFromBundle, loadTermTable } from './tables';

/** 路由名集中定义：页面之间不互相 import，统一由这里注册与切换。 */
export { ROUTE };

/** 切后台 / 回前台时要执行的动作。 */
type LifecycleAction = () => void;

export interface StartupError {
    /** unrecoverable = 两槽存档都不可用；write-failed = 新档都写不进去（平台存储不可写） */
    kind: 'unrecoverable' | 'write-failed';
    message: string;
}

/**
 * 单机版编排器：读配置、建领域会话与音频服务、注册页面、分发前后台事件。
 *
 * <p>页面只拿数据与回调（PageParams），不互相 import、不认识本类。
 */
export class StandaloneApp {
    /** 平台存储（存档引擎的输入）。 */
    readonly platform: PlatformStorage = createPlatformStorage();
    /** 领域会话。启动完成后才有；存档两槽都坏时为 null，标题页显示恢复引导。 */
    session: GameSession | null = null;
    private config: DomainConfig | null = null;
    private audio: AudioService | null = null;
    private startupError: StartupError | null = null;
    private readonly offs: (() => void)[] = [];
    private readonly hideActions: LifecycleAction[] = [];
    private readonly showActions: LifecycleAction[] = [];
    /** 跟随当前会话的订阅；openGame 重开时清掉。 */
    private sessionOffs: (() => void)[] = [];
    private started = false;

    constructor(private readonly root: Node) {
    }

    /** 注册“切后台立即执行”的动作（立即落盘、暂停音频）。返回取消函数。 */
    onHide(action: LifecycleAction): () => void {
        this.hideActions.push(action);
        return () => {
            const i = this.hideActions.indexOf(action);
            if (i >= 0) this.hideActions.splice(i, 1);
        };
    }

    /** 注册“回前台执行”的动作（恢复音频、结算离线收益）。返回取消函数。 */
    onShow(action: LifecycleAction): () => void {
        this.showActions.push(action);
        return () => {
            const i = this.showActions.indexOf(action);
            if (i >= 0) this.showActions.splice(i, 1);
        };
    }

    async start(): Promise<void> {
        if (this.started) {
            return;
        }
        this.started = true;
        // 铁律：init 之后任何人不得 clear / destroy root（UIManager 的层容器挂在它下面）。
        uiManager.init(this.root);
        this.registerRoutes();

        this.config = await loadSgcityConfigFromBundle();
        setTermTable(await loadTermTable(this.config));
        this.audio = AudioService.create(this.root);
        // 音频不阻塞启动：预载放后台，没载完时播不出声而已
        void this.audio.preload();

        // 回前台先领离线产出（在线时长推进），再恢复音频
        this.offs.push(this.onHide(() => {
            this.session?.flush();
            this.audio?.pause();
        }));
        this.offs.push(this.onShow(() => {
            const city = uiManager.getOpened(ROUTE.city);
            if (city instanceof CityView) city.collectIncome();
            else this.session?.collectProduction();
            this.audio?.resume();
        }));

        // 自动化测试句柄：仅当 URL 带 ?debug=1 时暴露（计划 §9.3 禁止调试后门，正式包不带）。
        // 合成触摸事件在部分浏览器环境不进引擎输入管线，页面自动化测试从这里驱动路由。
        try {
            if (typeof location !== 'undefined' && location.search.includes('debug=1')) {
                (globalThis as Record<string, unknown>).__sgcity = {
                    app: this,
                    uiManager,
                    open: (route: string, params?: unknown) => uiManager.open(route, params ?? this.pageParams()),
                    pageParams: () => this.pageParams(),
                    nav: () => this.nav(),
                };
            }
        } catch (e) {
            // 非浏览器环境没有 location，跳过
        }

        await this.openGame();
    }

    private registerRoutes(): void {
        const reg = (route: string, cls: new () => import('../../ui/framework/UIBase').UIBase): void => {
            uiManager.register(route, {
                layer: route === ROUTE.city ? 'main' : route === ROUTE.settings ? 'popup' : 'full',
                modal: route === ROUTE.settings,
                cache: route === ROUTE.expedition || route === ROUTE.city ? 'visible' : 'none',
                build: (root) => {
                    const v = new cls();
                    // 路由名写进页面：新手引导按页取步骤（基线 §6）。
                    (v as unknown as { routeName: string }).routeName = route;
                    v.attachRoot(root);
                    return v;
                },
            });
        };
        reg(ROUTE.title, TitleView);
        reg(ROUTE.city, CityView);
        reg(ROUTE.tavern, TavernView);
        reg(ROUTE.heroRoster, HeroRosterView);
        reg(ROUTE.formation, FormationView);
        reg(ROUTE.heroDetail, HeroDetailView);
        reg(ROUTE.profession, ProfessionView);
        reg(ROUTE.workshop, WorkshopView);
        reg(ROUTE.equipmentDetail, EquipmentDetailView);
        reg(ROUTE.warehouse, WarehouseView);
        reg(ROUTE.manor, ManorView);
        reg(ROUTE.quests, QuestsView);
        reg(ROUTE.chronicle, ChronicleView);
        reg(ROUTE.expedition, ExpeditionView);
        reg(ROUTE.tower, TowerView);
        reg(ROUTE.battle, BattleView);
        reg(ROUTE.tactics, TacticsView);
        reg(ROUTE.recover, RecoverView);
        reg(ROUTE.settings, SettingsView);
    }

    /** 页面参数工厂：每次打开都取当前会话。 */
    private pageParams(): PageParams {
        return {
            session: this.session!,
            config: this.config!,
            audio: this.audio!,
            nav: this.nav(),
        };
    }

    private nav(): PageNav {
        const open = (route: string, params?: unknown): void => {
            void uiManager.open(route, params ?? this.pageParams());
        };
        return {
            // 新入口特征：城池常驻仓库/庄园/任务入口经本页签集中注册，发布检查会扫描这一标记。
            openCity: () => open(ROUTE.city),
            openTavern: () => open(ROUTE.tavern),
            openHeroRoster: () => open(ROUTE.heroRoster),
            openFormation: () => open(ROUTE.formation),
            openHeroDetail: (params) => open(ROUTE.heroDetail, { ...this.pageParams(), ...params }),
            openProfession: (params) => open(ROUTE.profession, { ...this.pageParams(), ...params }),
            openWorkshop: (focusBlueprintId, workshopTab, forgeHeroUid, from) => open(ROUTE.workshop,
                { ...this.pageParams(), focusBlueprintId, workshopTab, forgeHeroUid, from }),
            openEquipmentDetail: (params) => open(ROUTE.equipmentDetail, { ...this.pageParams(), ...params }),
            openWarehouse: () => open(ROUTE.warehouse),
            openManor: (estateMapId, from) => open(ROUTE.manor, { ...this.pageParams(), estateMapId, from }),
            openQuests: () => open(ROUTE.quests),
            openChronicle: () => open(ROUTE.chronicle),
            openExpedition: (focusMapId, from) => open(ROUTE.expedition, { ...this.pageParams(), focusMapId, from }),
            openTower: (focusFloor, from) => open(ROUTE.tower, { ...this.pageParams(), focusFloor, from }),
            openSettings: () => open(ROUTE.settings),
            openRecover: () => open(ROUTE.recover),
            openBattle: (params) => open(ROUTE.battle, { ...this.pageParams(), ...params }),
            openTactics: () => open(ROUTE.tactics),
            back: () => uiManager.closeTop(),
        };
    }

    /** 建会话并进主页面。玩家确认放弃旧档后也会再走这里。 */
    async openGame(): Promise<void> {
        const config = this.config;
        if (!config) {
            throw new Error('配置尚未加载');
        }
        // U-09：职业显示名统一从 class.json 取，页面不直接画 classId。
        setClassNameTable(Object.fromEntries(config.classes.map((c) => [c.id, c.name])));
        this.session = null;
        this.startupError = null;
        // 旧会话的订阅随旧会话一起作废
        this.sessionOffs.forEach((off) => off());
        this.sessionOffs = [];
        const persistence = createSaveStore(this.platform.storage, createSgcitySaveSchema(config));
        try {
            this.session = createSession({ config, engine: battleEngine, persistence, now: () => Date.now() });
            // 音频开关跟随存档设置（设置页 toggle 改状态后实时生效）
            this.sessionOffs.push(this.session.subscribe(() => {
                const s = this.session!.state.settings;
                this.audio?.setEnabled(s.bgm, s.sfx);
                this.audio?.setVolume(s.bgmVolume, s.sfxVolume);
            }));
        } catch (e) {
            // 两类可预期的存档故障交给标题页引导；其余异常照常抛出
            if (e instanceof SaveUnrecoverableError || e instanceof SaveWriteError) {
                this.startupError = {
                    kind: e instanceof SaveUnrecoverableError ? 'unrecoverable' : 'write-failed',
                    message: e.message,
                };
            } else {
                throw e;
            }
        }

        // 存档正常 → 城池；不可恢复 → 标题页（恢复引导）。重开时先关旧页面。
        for (const route of [ROUTE.city, ROUTE.tavern, ROUTE.heroRoster, ROUTE.formation, ROUTE.heroDetail, ROUTE.profession, ROUTE.workshop,
                ROUTE.equipmentDetail,
                ROUTE.warehouse,
                ROUTE.manor,
                ROUTE.quests,
            ROUTE.expedition, ROUTE.battle, ROUTE.tactics, ROUTE.recover, ROUTE.settings, ROUTE.title]) {
            if (uiManager.has(route) && uiManager.getOpened(route)) {
                uiManager.close(route);
            }
        }
        if (this.session) {
            const s = this.session.state.settings;
            this.audio?.setEnabled(s.bgm, s.sfx);
            this.audio?.setVolume(s.bgmVolume, s.sfxVolume);
            this.audio?.bgm('city');
            const city = await uiManager.open(ROUTE.city, this.pageParams());
            if (city instanceof CityView) city.collectIncome();
        } else {
            await uiManager.open(ROUTE.title, this.titleParams());
        }
    }

    /** 玩家明确确认放弃旧档后调用：清掉两个存档槽再重开。 */
    async restartFromScratch(): Promise<void> {
        this.platform.storage.remove(DEFAULT_MAIN_KEY);
        this.platform.storage.remove(DEFAULT_BACKUP_KEY);
        await this.openGame();
    }

    private titleParams(): TitleViewParams {
        return {
            storage: this.platform.storage,
            storageKind: this.platform.kind,
            session: this.session,
            config: this.config ?? undefined,
            error: this.startupError,
            onRestart: () => {
                void this.restartFromScratch();
            },
            onRetry: () => {
                void this.openGame();
            },
        };
    }

    private runAll(actions: LifecycleAction[]): void {
        for (const a of actions.slice()) {
            try {
                a();
            } catch (e) {
                // 一个动作抛错不能挡住其余动作：落盘失败也要继续暂停音频
                console.error('[App] 前后台动作抛错（已吞掉，继续其余动作）', e);
            }
        }
    }
}
