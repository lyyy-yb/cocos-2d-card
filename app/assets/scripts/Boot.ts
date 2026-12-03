import { _decorator, Camera, Canvas, Color, Component, debug, director, Layers, Node, ResolutionPolicy, sys,
    UITransform, view } from 'cc';
import { StandaloneApp } from './standalone/app/StandaloneApp';
import { label, make, Palette } from './ui/Ui';

const { ccclass } = _decorator;

/** 竖屏设计分辨率（工程级 750×1334；这里运行时兜底保持行为确定）。 */
const DESIGN_W = 750;
const DESIGN_H = 1334;

interface StartupRoots {
    /** 业务界面根节点。init 之后任何人不得 clear / destroy 它（UIManager 的层容器挂在它下面）。 */
    root: Node;
    setStatus(text: string): void;
}

/**
 * 启动组件：启动场景里唯一挂着的东西。
 *
 * <p>《三国模拟城池》单机版入口：不读服务端地址、不做热更检查、不建登录页——启动即进游戏。
 * 全部界面在代码里搭（相机、Canvas、界面都由这里创建），场景文件只剩一个挂点。
 *
 * <p>注意：{@code assets/scripts/Boot.ts.meta} 里的 uuid 被 {@code boot.scene} 引用，不要删 meta、不要改类名。
 */
@ccclass('Boot')
export class Boot extends Component {
    start(): void {
        // FIXED_WIDTH：固定设计宽 750，高度随屏幕比例拉伸——20:9/19.5:9 长屏不留黑边。
        view.setDesignResolutionSize(DESIGN_W, DESIGN_H, ResolutionPolicy.FIXED_WIDTH);
        this.enablePerfStatsIfRequested();
        const roots = this.createCanvas();
        // 启动失败不静默：错误留在启动状态行上，截图可证。
        new StandaloneApp(roots.root).start().catch((e) => {
            console.error('[Boot] 启动失败', e);
            roots.setStatus(`启动失败：${String(e)}`);
        });
    }

    /** 性能统计开关：URL 带 ?perf=1（或平台本地存储写了 sg_perf=1）打开引擎统计面板。 */
    private enablePerfStatsIfRequested(): void {
        try {
            const g = globalThis as { location?: { search?: string } };
            const q = (g.location?.search ?? '').includes('perf=1');
            const ls = sys.localStorage.getItem('sg_perf') === '1';
            if (q || ls) {
                debug.setDisplayStats(true);
            }
        } catch (e) {
            // 极端环境读取失败不影响启动
        }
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

        // Shell 承载启动状态（业务代码清空 root 也要存活）；业务界面都放 root。
        // 尺寸取真实可见高度（FIXED_WIDTH 下长屏可见高可达 1667+）：
        // 写死 1334 会让整棵 UI 树比屏幕矮一截，顶部与底部各空出一条（真机「上面空这么多」）。
        const visible = view.getVisibleSize();
        const shell = make('Shell', canvasNode, visible.width, visible.height);
        const root = make('Root', shell, visible.width, visible.height);
        const statusLabel = label(shell, '', 22, Palette.dim, 0, -650);
        return {
            root,
            setStatus(text: string): void {
                statusLabel.string = text;
            },
        };
    }
}
