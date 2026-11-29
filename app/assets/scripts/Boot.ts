import { _decorator, assetManager, Camera, Canvas, Color, Component, debug, director, JsonAsset, Layers, Node,
    ResolutionPolicy, resources, sys, UITransform, view } from 'cc';
import { NetworkConfig } from './net/HttpClient';
import { HotUpdater } from './net/HotUpdater';
import { protoWs } from './net/ProtoWsTransport';
import { NetStatusView } from './ui/widgets/NetStatusView';
import { App } from './ui/App';
import { installSpineDemo } from './ui/demo/SpineDemo';
import { installUiDemo } from './ui/demo/UiDemo';
import { label, make, Palette } from './ui/Ui';

const { ccclass } = _decorator;

/** 竖屏设计分辨率（工程级 750×1334；这里运行时兜底保持行为确定）。 */
const DESIGN_W = 750;
const DESIGN_H = 1334;

interface ClientConfig {
    serverUrl: string;
    /** WS 网关（0a-7 就绪后启用；缺失/失败都不阻断 HTTP 过渡期）。 */
    wsUrl?: string;
    /** 热更清单根地址；清单文件固定为 `${hotupdateUrl}/hotupdate-manifest.json`。 */
    hotupdateUrl?: string;
}

interface StartupRoots {
    /** 业务界面根节点（App 会 clear，热更状态放在兄弟节点避免被清掉）。 */
    root: Node;
    status: Node;
    setStatus(text: string): void;
}

/**
 * 启动组件：启动场景里唯一挂着的东西。
 *
 * <p>场景本身只有一个空节点 + 本组件，相机、Canvas、全部界面都在代码里搭——
 * 占位阶段没有美术可摆，手写场景文件又是最容易出不可见错误的地方（UUID、层、相机可见性），
 * 所以把能代码化的全部代码化，场景文件只剩一个挂点。
 *
 * <p>注意：{@code assets/scripts/Boot.ts.meta} 里的 uuid 被 {@code boot.scene} 引用，不要删 meta。
 */
@ccclass('Boot')
export class Boot extends Component {
    start(): void {
        // FIXED_WIDTH：固定设计宽 750，高度随屏幕比例拉伸——20:9/19.5:9 长屏不留黑边。
        view.setDesignResolutionSize(DESIGN_W, DESIGN_H, ResolutionPolicy.FIXED_WIDTH);
        // B4 性能采样开关：URL 带 ?perf=1（或任意平台 localStorage 写 sg_perf=1）打开引擎统计面板。
        try {
            const q = typeof location !== 'undefined' && location.search.includes('perf=1');
            const ls = sys.localStorage.getItem('sg_perf') === '1';
            if (q || ls) {
                debug.setDisplayStats(true);
            }
        } catch (e) {
            // 极端环境读取失败不影响启动
        }
        const roots = this.createCanvas();
        // 0b-5 灰模验收：?demo=ui（浏览器 query / 原生可写 application.js 的 window.__UI_DEMO__）
        // 直接进框架演示页，绕过热更/登录/服务端——框架验收不依赖部署环境。
        if (this.demoMode()) {
            installUiDemo(roots.root);
            return;
        }
        // 波 3c Spine 骨架样品：?demo=spine 同口径直进演示页，绕过热更/登录/服务端。
        if (this.spineDemoMode()) {
            installSpineDemo(roots.root);
            return;
        }

        this.startNormal(roots);
    }

    private async startNormal(roots: StartupRoots): Promise<void> {
        roots.setStatus('读取启动配置…');
        let client: ClientConfig | null = null;
        try {
            client = await loadTable('client') as ClientConfig;
            NetworkConfig.baseUrl = client.serverUrl;
            NetworkConfig.wsUrl = client.wsUrl ?? '';
        } catch {
            console.warn('[Boot] 缺少 client.json，使用默认服务端地址 ' + NetworkConfig.baseUrl);
        }

        // 热更状态保留为前缀；后续“启动游戏/服务器失败”覆盖后半句，但热更证据不丢。
        let hotPrefix = '';
        const setStage = (text: string): void => roots.setStatus(hotPrefix ? `${hotPrefix} · ${text}` : text);

        // 热更检查必须在 App 读配置/连服务前：清单失败只降级继续，不把玩家挡在门外。
        roots.setStatus('检查热更…');
        if (client?.hotupdateUrl) {
            try {
                const manifestUrl = joinUrl(client.hotupdateUrl, 'hotupdate-manifest.json');
                const result = await HotUpdater.checkAndApply(manifestUrl);
                let hotText: string;
                if (result.blockedFiles.length > 0) {
                    hotText = '热更需要整包更新，先用当前包进入';
                    console.warn('[Boot] 不可热更文件变化，需整包更新', {
                        count: result.blockedFiles.length,
                        sample: result.blockedFiles.slice(0, 8),
                    });
                } else if (result.changedBundles.length > 0) {
                    hotText = `热更完成：${result.changedBundles.join('/')}`;
                } else {
                    hotText = '已是最新';
                }

                // HotProbe 是“bundle 内容确实换了”的可视探针：远端 ui 包替换成功后这里必须变成新 tag。
                const tag = await loadHotProbe();
                hotPrefix = tag ? `${hotText} · ui=${tag}` : hotText;
                roots.setStatus(hotPrefix);
            } catch (e) {
                hotPrefix = '热更检查失败';
                roots.setStatus(hotPrefix);
                console.warn('[Boot] 热更检查失败，不阻断启动', e);
            }
        } else {
            hotPrefix = '未配置热更';
        }

        setStage('启动游戏…');
        new App(roots.root, loadTable).start();
    }

    private demoMode(): boolean {
        const g = globalThis as { __UI_DEMO__?: boolean; location?: { search: string } };
        return g.__UI_DEMO__ === true || /(?:^|[?&])demo=ui(?:[&#]|$)/.test(g.location?.search ?? '');
    }

    private spineDemoMode(): boolean {
        const g = globalThis as { location?: { search: string } };
        return /(?:^|[?&])demo=spine(?:[&#]|$)/.test(g.location?.search ?? '');
    }

    private createCanvas(): StartupRoots {
        const scene = director.getScene()!;
        const canvasNode = new Node('Canvas');
        canvasNode.layer = Layers.Enum.UI_2D;
        canvasNode.addComponent(UITransform).setContentSize(DESIGN_W, DESIGN_H);
        scene.addChild(canvasNode);

        const camNode = new Node('UICamera');
        camNode.layer = Layers.Enum.UI_2D;
        const cam = camNode.addComponent(Camera);
        cam.projection = Camera.ProjectionType.ORTHO;
        cam.visibility = Layers.Enum.UI_2D;
        cam.clearFlags = Camera.ClearFlag.SOLID_COLOR;
        cam.clearColor = new Color(Palette.bg.r, Palette.bg.g, Palette.bg.b, 255);
        cam.near = 0;
        cam.far = 2000;
        camNode.setPosition(0, 0, 1000);
        canvasNode.addChild(camNode);

        const canvas = canvasNode.addComponent(Canvas);
        canvas.cameraComponent = cam;

        // Shell 承载“App 清空 root 也要存活”的启动状态；业务界面都放 root。
        const shell = make('Shell', canvasNode, DESIGN_W, DESIGN_H);
        const root = make('Root', shell, DESIGN_W, DESIGN_H);
        const statusLabel = label(shell, '', 22, Palette.dim, 0, -650);
        NetStatusView.create(shell, (cb) => protoWs.onState(cb));
        return {
            root,
            status: statusLabel.node,
            setStatus(text: string): void {
                statusLabel.string = text;
            },
        };
    }
}

/** 去掉尾部斜杠后拼 URL；配置里写 `http://cdn/` 或不带斜杠都允许。 */
function joinUrl(base: string, path: string): string {
    return `${base.replace(/\/+$/, '')}/${path}`;
}

/** 配置表读取：assets/resources/config/<表名>.json（由 tools/sync-config.cjs 从 shared-config 同步）。 */
function loadTable(name: string): Promise<unknown> {
    return new Promise((resolve, reject) => {
        resources.load(`config/${name}`, JsonAsset, (err, asset) => {
            if (err || !asset) {
                reject(err ?? new Error(`配置表 ${name} 不存在，先运行 node tools/sync-config.cjs`));
                return;
            }
            resolve(asset.json);
        });
    });
}

/** 从 ui bundle 读热更探针。远程 bundle 替换失败时读到本地旧值，E2E 就能抓住。 */
function loadHotProbe(): Promise<string | null> {
    return new Promise((resolve) => {
        assetManager.loadBundle('ui', (err, bundle) => {
            if (err || !bundle) {
                console.warn('[Boot] ui bundle 读取失败（忽略探针）', err);
                resolve(null);
                return;
            }
            bundle.load('HotProbe', (err2: Error | null, asset?: JsonAsset) => {
                if (err2 || !asset) {
                    console.warn('[Boot] HotProbe 读取失败（忽略探针）', err2);
                    resolve(null);
                    return;
                }
                const data = asset.json as { tag?: string } | null;
                resolve(data?.tag ?? null);
            });
        });
    });
}
