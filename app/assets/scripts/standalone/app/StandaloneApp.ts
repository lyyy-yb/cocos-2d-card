import { Node } from 'cc';
import { uiManager } from '../../ui/framework/UIManager';
import { StartupError, TitleView, TitleViewParams } from '../ui/TitleView';
import { createPlatformStorage, PlatformStorage } from '../platform/storage';
import { onAppHide, onAppShow } from '../platform/lifecycle';
import { battleEngine } from '../domain/battle';
import { SaveUnrecoverableError, SaveWriteError, createSession, createSgcitySaveSchema } from '../domain';
import type { DomainConfig, GameSession } from '../domain';
import { createSaveStore, DEFAULT_BACKUP_KEY, DEFAULT_MAIN_KEY } from '../save';
import { loadSgcityConfigFromBundle } from './tables';

/** 路由名集中定义：页面之间不互相 import，统一由这里注册与切换。 */
export const ROUTES = {
    title: 'title',
} as const;

/** 切后台 / 回前台时要执行的动作。 */
export type LifecycleAction = () => void;

/**
 * 单机版编排器：读配置、建领域会话、注册页面、分发前后台事件。
 *
 * <p>页面只拿数据与回调，不互相 import；页面也不认识本类。
 */
export class StandaloneApp {
    /** 平台存储（存档引擎的输入）。 */
    readonly platform: PlatformStorage = createPlatformStorage();
    /** 领域会话。启动完成后才有；存档两槽都坏时为 null，页面显示恢复引导。 */
    session: GameSession | null = null;
    private config: DomainConfig | null = null;
    private startupError: StartupError | null = null;
    private readonly offs: (() => void)[] = [];
    private readonly hideActions: LifecycleAction[] = [];
    private readonly showActions: LifecycleAction[] = [];
    private started = false;

    constructor(private readonly root: Node) {
    }

    /** 注册“切后台立即执行”的动作（立即落盘、暂停音频）。返回取消函数。 */
    onHide(action: LifecycleAction): () => void {
        this.hideActions.push(action);
        return () => {
            const i = this.hideActions.indexOf(action);
            if (i >= 0) {
                this.hideActions.splice(i, 1);
            }
        };
    }

    /** 注册“回前台执行”的动作（恢复音频、结算离线收益）。返回取消函数。 */
    onShow(action: LifecycleAction): () => void {
        this.showActions.push(action);
        return () => {
            const i = this.showActions.indexOf(action);
            if (i >= 0) {
                this.showActions.splice(i, 1);
            }
        };
    }

    async start(): Promise<void> {
        if (this.started) {
            return;
        }
        this.started = true;
        // 铁律：init 之后任何人不得 clear / destroy root（UIManager 的层容器挂在它下面）。
        uiManager.init(this.root);
        uiManager.register(ROUTES.title, {
            layer: 'main',
            build: (root, _params) => {
                const v = new TitleView();
                v.attachRoot(root);
                return v;
            },
        });
        this.offs.push(onAppHide(() => this.runAll(this.hideActions)));
        this.offs.push(onAppShow(() => this.runAll(this.showActions)));
        // 微信没有“退出前”回调：切后台立即落盘。
        this.offs.push(this.onHide(() => { this.session?.flush(); }));
        this.config = await loadSgcityConfigFromBundle();
        await this.openGame();
    }

    /** 建会话并进标题页。玩家确认放弃旧档后也会再走这里。 */
    async openGame(): Promise<void> {
        const config = this.config;
        if (!config) {
            throw new Error('配置尚未加载');
        }
        this.session = null;
        this.startupError = null;
        const persistence = createSaveStore(this.platform.storage, createSgcitySaveSchema(config));
        try {
            this.session = createSession({ config, engine: battleEngine, persistence, now: () => Date.now() });
        } catch (e) {
            // 两类可预期的存档故障交给页面引导；其余异常照常抛出，由启动状态行显示。
            if (e instanceof SaveUnrecoverableError || e instanceof SaveWriteError) {
                this.startupError = {
                    kind: e instanceof SaveUnrecoverableError ? 'unrecoverable' : 'write-failed',
                    message: e.message,
                };
            } else {
                throw e;
            }
        }
        if (uiManager.has(ROUTES.title) && uiManager.getOpened(ROUTES.title)) {
            uiManager.close(ROUTES.title);
        }
        await uiManager.open(ROUTES.title, this.titleParams());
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
