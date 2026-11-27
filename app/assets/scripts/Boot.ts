import { _decorator, Camera, Canvas, Color, Component, director, JsonAsset, Layers, Node,
    ResolutionPolicy, resources, UITransform, view } from 'cc';
import { NetworkConfig } from './net/HttpClient';
import { App } from './ui/App';
import { installUiDemo } from './ui/demo/UiDemo';
import { make, Palette } from './ui/Ui';

const { ccclass } = _decorator;

/** 竖屏设计分辨率（待拍板 #24 默认值：750×1334，9:16）。 */
const DESIGN_W = 750;
const DESIGN_H = 1334;

/**
 * 启动组件：启动场景里唯一挂着的东西。
 *
 * <p>场景本身只有一个空节点 + 本组件，相机、Canvas、全部界面都在代码里搭——
 * 占位阶段（决策 #9）没有美术可摆，手写场景文件又是最容易出不可见错误的地方
 * （UUID、层、相机可见性），所以把能代码化的全部代码化，场景文件只剩一个挂点。
 *
 * <p>注意：{@code assets/scripts/Boot.ts.meta} 里的 uuid 被 {@code boot.scene} 引用，不要删 meta。
 */
@ccclass('Boot')
export class Boot extends Component {
    start(): void {
        // FIXED_WIDTH：固定设计宽 750，高度随屏幕比例拉伸——20:9/19.5:9 长屏不留黑边（对比 SHOW_ALL）。
        // 工程级设置（项目设置面板）待编辑器手工步骤统一做，此处运行时兜底保持行为确定。
        view.setDesignResolutionSize(DESIGN_W, DESIGN_H, ResolutionPolicy.FIXED_WIDTH);
        const root = this.createCanvas();
        // 0b-5 灰模验收：?demo=ui（浏览器 query / 原生可写 application.js 的 window.__UI_DEMO__）
        // 直接进框架演示页，绕过登录与服务端——验收不阻塞在 0a 服务端上。
        if (this.demoMode()) {
            installUiDemo(root);
            return;
        }
        // 服务端地址由 sync-config 随包写入（真机不能用 127.0.0.1：那是手机自己）
        loadTable('client')
            .then((c) => { NetworkConfig.baseUrl = (c as { serverUrl: string }).serverUrl; })
            .catch(() => console.warn('[Boot] 缺少 client.json，使用默认服务端地址 ' + NetworkConfig.baseUrl))
            .then(() => new App(root, loadTable).start());
    }

    private demoMode(): boolean {
        const g = globalThis as { __UI_DEMO__?: boolean; location?: { search: string } };
        return g.__UI_DEMO__ === true || /(?:^|[?&])demo=ui(?:[&#]|$)/.test(g.location?.search ?? '');
    }

    private createCanvas(): Node {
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
        return make('Root', canvasNode, DESIGN_W, DESIGN_H);
    }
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
