import { Node } from 'cc';
import { uiManager } from '../../ui/framework/UIManager';
import { TitleView } from '../ui/TitleView';
import { createPlatformStorage, PlatformStorage } from '../platform/storage';
import { onAppHide, onAppShow } from '../platform/lifecycle';

/** 路由名集中定义：页面之间不互相 import，统一由这里注册与切换。 */
export const ROUTES = {
    title: 'title',
} as const;

/** 切后台 / 回前台时要执行的动作。 */
export type LifecycleAction = () => void;

/**
 * 单机版编排器：建 UI 层级、注册页面、分发前后台事件。
 *
 * <p>领域层（standalone/domain）接入后由这里创建会话并注入页面；页面只拿回调，不互相 import。
 */
export class StandaloneApp {
    /** 平台存储（存档引擎的输入）。 */
    readonly platform: PlatformStorage = createPlatformStorage();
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
        // 页面只拿数据，不认识编排器
        const titleParams = { storage: this.platform.storage, storageKind: this.platform.kind };
        await uiManager.open(ROUTES.title, titleParams);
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
