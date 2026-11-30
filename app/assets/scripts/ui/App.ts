import { EventKeyboard, Input, input, KeyCode, Node, sys } from 'cc';
import { configService } from '../config/ConfigService';
import { EventBus, GameEvents } from '../core/EventBus';
import { ApiError, ErrorCode } from '../net/ApiEnvelope';
import { GameApi } from '../net/GameApi';
import { protoWs } from '../net/ProtoWsTransport';
import { LobbyView } from './LobbyView';
import { BattleView } from './BattleView';
import { TaskView } from './TaskView';
import { RankView } from './RankView';
import { ArenaSettleView } from './ArenaSettleView';
import { MailView } from './MailView';
import { ShopView } from './ShopView';
import { SocialView } from './SocialView';
import { BenefitsView } from './BenefitsView';
import { ActivityView } from './ActivityView';
import { CardDetailView } from './CardDetailView';
import { uiManager } from './framework/UIManager';
import { instantiatePrefab, preloadPrefabs } from './framework/PrefabSupport';
import { preloadSkin } from './framework/UISkin';
import { playPlot, plotSeen } from './PlotScreen';
import { button, clear, label, Palette , make } from './Ui';

const PROFESSIONS: [string, string][] = [
    ['WARRIOR', '武将'], ['STRATEGIST', '谋士'], ['SUPPORT', '辅助'], ['GUARD', '护卫'],
];
const CAMPS: [string, string][] = [
    ['WEI', '魏'], ['SHU', '蜀'], ['WU', '吴'], ['GOD', '神'], ['DEMON', '魔'],
];

/**
 * 界面流程：启动检查 → 登录 → （首次）建君主 → 大厅 ⇄ 战斗。
 *
 * <p>界面之间不互相 import 调用对方的内部（EventBus 注释里的规矩），
 * 统一由这里切换：每个界面只拿到一个根节点和"去别处"的回调。
 */
export class App {
    private lobby: LobbyView | null = null;
    private uiReady = false;

    constructor(private readonly root: Node, private readonly loadTable: (name: string) => Promise<unknown>) {
        EventBus.on(GameEvents.SESSION_KICKED, () => this.fatal('账号已在其它设备登录', true));
        EventBus.on(GameEvents.AUTH_EXPIRED, () => this.fatal('登录已失效，请重新登录', true));
        // 服务端战斗/扫荡结算后推给“其它连接”；本连接收到也直接刷钱包，避免再拉 profile。
        protoWs.subscribeBalances((balances) => this.lobby?.applyBalances(balances));
    }

    async start(): Promise<void> {
        this.message('加载配置…');
        try {
            await configService.load(this.loadTable);
        } catch (e) {
            this.fatal(`配置加载失败：${String(e)}`);
            return;
        }
        this.message('检查版本…');
        try {
            const v = await GameApi.version(configService.clientPackageVersion);
            if (v.clientTooOld) {
                this.fatal(`客户端版本过旧，请重新下载\n${v.requirement}`);
                return;
            }
            if (!configService.verifyAgainstServer(v.configVersion)) {
                this.fatal(`配置版本不一致：本地 ${configService.configVersion}，服务端 ${v.configVersion}\n请先执行 sync-config 再构建`);
                return;
            }
        } catch (e) {
            this.fatal(`连不上服务器：${String(e)}`);
            return;
        }
        this.showLogin();
    }

    private async showLogin(): Promise<void> {
        this.lobby = null;
        clear(this.root);
        label(this.root, '三国 · 放置卡牌', 56, Palette.gold, 0, 300);
        const phone = devPhone();
        label(this.root, `开发账号 ${phone}`, 22, Palette.dim, 0, 200);
        let serverName = '';
        try {
            const servers = await GameApi.serverList();
            serverName = servers.length > 0 ? servers[0].name : '';
        } catch (e) {
            this.fatal(`读取区服失败：${String(e)}`);
            return;
        }
        label(this.root, `区服：${serverName || '无可用区服'}`, 28, Palette.text, 0, 120);
        button(this.root, '进入游戏', 360, 96, 0, -40, () => this.login(phone), Palette.accent, 34);
    }

    private async login(phone: string): Promise<void> {
        this.message('登录中…');
        try {
            const servers = await GameApi.serverList();
            await GameApi.login(phone, servers[0].id);
            try {
                await GameApi.lord();
            } catch (e) {
                if (e instanceof ApiError && e.code === ErrorCode.NOT_FOUND) {
                    this.showCreateLord();
                    return;
                }
                throw e;
            }
            this.showLobby();
        } catch (e) {
            this.fatal(`登录失败：${String(e)}`, true);
        }
    }

    /** 首次进入：选君主职业与阵营（00 §2.3；职业决定君主模板，阵营随时可免费切换）。 */
    private showCreateLord(): void {
        this.lobby = null;
        clear(this.root);
        label(this.root, '创建君主', 48, Palette.gold, 0, 480);
        let profession = 'WARRIOR';
        let camp = 'SHU';
        const tip = label(this.root, '', 28, Palette.text, 0, -260);
        const refresh = () => {
            tip.string = `职业：${nameOf(PROFESSIONS, profession)}    阵营：${nameOf(CAMPS, camp)}`;
        };
        label(this.root, '职业', 30, Palette.dim, 0, 360);
        PROFESSIONS.forEach(([code, name], i) => {
            button(this.root, name, 150, 80, -255 + i * 170, 280, () => { profession = code; refresh(); });
        });
        label(this.root, '阵营', 30, Palette.dim, 0, 160);
        CAMPS.forEach(([code, name], i) => {
            button(this.root, name, 120, 80, -280 + i * 140, 80, () => { camp = code; refresh(); });
        });
        refresh();
        button(this.root, '确定', 300, 90, 0, -400, async () => {
            try {
                const r = await GameApi.initLord(profession, camp);
                // 建号后 WS 必须重连：登录时连上的 session 绑定的是"未初始化玩家"，
                // 之后走 WS 的调用（guide/profile/formation…）会被服务端 40400 拒绝。
                // 本地真实服务端 E2E 抓到的（Fake Gateway 无 session 概念测不出来）。
                protoWs.close();
                void protoWs.connect().catch((e) => console.warn('[App] 建号后 WS 重连失败，继续 HTTP', e));
                // 新号默认阵容：初始卡站前排中路，君主站中排中路——不布阵就开不了打，
                // 而新手第一步就要求手动布阵会直接卡死在引导前
                const slots: (number | string | null)[] = [null, r.linkedCardUid, null, null, 'LORD', null, null, null, null];
                await GameApi.saveFormation(slots);
                this.showLobby();
            } catch (e) {
                this.fatal(`创建失败：${String(e)}`, true);
            }
        }, Palette.accent);
    }

    private async showLobby(tab = 'stage'): Promise<void> {
        await this.ensureUi();
        this.lobby = (await uiManager.open('lobby', { tab })) as LobbyView;
        this.lobby.setNav({ onChallenge: (stageId, cleared) => this.challenge(stageId, cleared) });
    }

    /** UIManager 懒初始化（首次进大厅时）：层挂专用容器，之后不再 clear(root)。 */
    private async ensureUi(): Promise<void> {
        if (this.uiReady) {
            return;
        }
        this.uiReady = true;
        uiManager.init(make('uiroot', this.root, 750, 1334));
        // 安卓返回键 → 关最上层功能页/弹窗（UIManager 契约里的 closeTop 一直没人接；
        // 1b-5 起返回键在功能页内无效，波 4b 补上）。没有可关的层时吞掉事件，不让系统退到桌面。
        // 安卓返回键：引擎 CocosKeyCodeHandler 把 KEYCODE_BACK 消费后转发到 JS input KEY_DOWN
        // （Activity.onBackPressed 永远不触发，别在那边做文章）。消费了就 closeTop，没可关层不处理。
        // 实机 logcat：Android 返回键到 JS 是 keyCode=8（KeyCode.BACKSPACE）——引擎
        // CocosKeyCodeHandler.handleKeyDown 把 Android KEYCODE_BACK(4) 原样传进 JS，
        // 与 cc.KeyCode.BACKSPACE 数值相撞；KEY_BACK 枚举在这条路径上永远匹配不到。
        const BACK_KEY = 8 as KeyCode;
        input.on(Input.EventType.KEY_DOWN, (e: EventKeyboard) => {
            if (e.keyCode === BACK_KEY || e.keyCode === KeyCode.KEY_BACK || e.keyCode === KeyCode.ESCAPE) {
                uiManager.closeTop();
            }
        });
        await preloadPrefabs('ui', ['prefabs/ui-lobby', 'prefabs/ui-battle']);
        await preloadSkin();
        uiManager.register('lobby', {
            layer: 'main',
            cache: 'always',
            build: (root) => {
                const pf = instantiatePrefab('ui-lobby');
                root.addChild(pf);
                const v = new LobbyView();
                v.attachRoot(pf);
                v.bindSkeleton();
                return v;
            },
        });
        uiManager.register('rank', {
            layer: 'full',
            cache: 'none',
            build: (root) => {
                const v = new RankView(() => {
                    uiManager.open('arena-settle', {}).catch((e) => uiManager.toast((e as Error).message));
                });
                v.attachRoot(root);
                return v;
            },
        });
        uiManager.register('arena-settle', {
            layer: 'full',
            cache: 'none',
            build: (root) => {
                const v = new ArenaSettleView();
                v.attachRoot(root);
                return v;
            },
        });
        uiManager.register('social', {
            layer: 'full',
            cache: 'none',
            build: (root, params) => {
                const v = new SocialView(root, () => uiManager.close('social'));
                v.attachRoot(root);
                v.render();
                return v;
            },
        });
        uiManager.register('shop', {
            layer: 'full',
            cache: 'none',
            build: (root) => {
                const v = new ShopView();
                v.attachRoot(root);
                return v;
            },
        });

        uiManager.register('benefits', {
            layer: 'full',
            cache: 'none',
            build: (root, params) => {
                const v = new BenefitsView(() => uiManager.close('benefits'));
                v.attachRoot(root);
                return v;
            },
        });
        uiManager.register('activity', {
            layer: 'full',
            cache: 'none',
            build: (root, params) => {
                const v = new ActivityView(() => uiManager.close('activity'));
                v.attachRoot(root);
                return v;
            },
        });
        uiManager.register('mail', {
            layer: 'full',
            cache: 'none',
            build: (root, params) => {
                const v = new MailView(() => uiManager.close('mail'));
                v.attachRoot(root);
                return v;
            },
        });
        uiManager.register('task', {
            layer: 'full',
            cache: 'none',
            build: (root, params) => {
                const v = new TaskView();
                v.attachRoot(root);
                v.bindSkeleton();
                v.init(params);
                return v;
            },
        });
        uiManager.register('card-detail', {
            layer: 'full',
            cache: 'none',
            modal: true,
            build: (root, params) => {
                const v = new CardDetailView();
                v.attachRoot(root);
                v.bindSkeleton();
                v.init(params);
                return v;
            },
        });
        uiManager.register('battle', {
            layer: 'full',
            cache: 'none',
            build: (root, params) => {
                const pf = instantiatePrefab('ui-battle');
                root.addChild(pf);
                const v = new BattleView();
                v.attachRoot(pf);
                v.bindSkeleton();
                return v;
            },
        });
    }

    /** 关前对白只在没通关时播（重打 / 扫荡不重复播）；关后对白只在首通时播。 */
    private challenge(stageId: number, cleared: boolean): void {
        const plot = configService.stage(stageId)?.plotBefore ?? 0;
        // 关前对白每段只播一次（本地记已看过）；重打 / 已看过直接开战
        if (!cleared && plot > 0 && !plotSeen(plot)) {
            playPlot(this.root, configService.term(plot), () => this.fight(stageId), plot);
        } else {
            this.fight(stageId);
        }
    }

    private async fight(stageId: number): Promise<void> {
        try {
            const r = await GameApi.challenge(stageId, configService.configVersion);
            await uiManager.open('battle', {
                result: r,
                onExit: () => {
                    uiManager.close('battle');
                    const after = configService.stage(stageId)?.plotAfter ?? 0;
                    if (r.firstClear && after > 0 && !plotSeen(after)) {
                        playPlot(this.root, configService.term(after), () => this.showLobby('stage'), after);
                    } else {
                        this.showLobby('stage');
                    }
                },
            }).then((v) => (v as BattleView).play());
        } catch (e) {
            console.error('[App] challenge 失败', e instanceof ApiError ? e.message : String(e));
            // 先回大厅再提示：挑战可能是从剧情页发起的，留在原地玩家就卡在一张没有按钮的对白页上
            this.showLobby('stage');
            this.toast(e instanceof ApiError ? e.message : `请求失败：${String(e)}`);
        }
    }

    private message(text: string): void {
        this.lobby = null;
        clear(this.root);
        label(this.root, text, 32, Palette.dim, 0, 0);
    }

    private toast(text: string): void {
        const l = label(this.root, text, 28, Palette.gold, 0, 560);
        setTimeout(() => l.node.isValid && l.node.destroy(), 2000);
    }

    private fatal(text: string, canRetry = false): void {
        this.lobby = null;
        clear(this.root);
        label(this.root, text, 30, Palette.accent, 0, 80);
        if (canRetry) {
            button(this.root, '返回登录', 300, 90, 0, -120, () => this.showLogin());
        }
    }
}

function nameOf(list: [string, string][], code: string): string {
    return list.find(([c]) => c === code)?.[1] ?? code;
}

/**
 * 开发期账号：首次随机生成一个手机号并存本地，之后一直用它登录。
 *
 * <p>不用游客登录：服务端游客每次都会新建账号，刷新一次页面进度就丢了。
 * 正式版接短信验证码后这里换成登录表单。
 */
function devPhone(): string {
    const key = 'sg.devPhone';
    let p = sys.localStorage.getItem(key);
    if (!p) {
        p = `13${('000000000' + Math.floor(Math.random() * 1e9)).slice(-9)}`;
        sys.localStorage.setItem(key, p);
    }
    return p;
}
