import {
    Button,
    Color,
    Label,
    Layers,
    Node,
    UITransform,
    assetManager,
    sp,
} from 'cc';
import type { Asset } from 'cc';

/**
 * 波 3c Spine 骨架样品演示页：地址栏带 `?demo=spine` 时 Boot 直接进这里，
 * 不走登录/服务端（同 0b-5 UiDemo 口径）。
 *
 * 演示内容：关羽 10001（神将体型）与诸葛亮 10004（谋士体型）两套
 * 脚本生成的 Spine 3.8 skeleton，`sp.Skeleton` 播 idle，按钮切 attack/skill/hit。
 *
 * 资产在 `assets/spine-demo/<roleId>/`（skeleton.json + skeleton.atlas + 4 张切片件），
 * 由 tools/asset-pipeline/spine/build-spine.cjs 产出后复制进来；
 * Creator 打开工程时会自动把 json+atlas 导入成 SkeletonData。
 * SkeletonData 加载失败时显示提示文字，不白屏（同 AssetRepo 的失败口径）。
 */

const ROLES = [
    { roleId: 10001, name: '关羽（神将体型）', x: -180 },
    { roleId: 10004, name: '诸葛亮（谋士体型）', x: 180 },
];
const ACTIONS = ['idle', 'attack', 'skill', 'hit'] as const;

interface LoadedRole {
    roleId: number;
    skeleton: sp.Skeleton;
}

function addLabel(parent: Node, text: string, size: number, colorHex: string, x: number, y: number): Node {
    const node = new Node('label');
    node.layer = Layers.Enum.UI_2D;
    node.parent = parent;
    node.setPosition(x, y, 0);
    const lb = node.addComponent(Label);
    lb.string = text;
    lb.fontSize = size;
    lb.lineHeight = size + 6;
    lb.color = new Color().fromHEX(colorHex);
    return node;
}

/** 动作切换按钮（Creator Button 挂在带 UITransform 的节点上）。 */
function addButton(parent: Node, text: string, x: number, y: number, onClick: () => void): void {
    const node = new Node('btn-' + text);
    node.layer = Layers.Enum.UI_2D;
    node.parent = parent;
    node.setPosition(x, y, 0);
    const ut = node.addComponent(UITransform);
    ut.setContentSize(150, 64);
    node.addComponent(Button);
    addLabel(node, text, 26, '#ffffff', 0, 0);
    node.on(Button.EventType.CLICK, onClick);
}

export function installSpineDemo(root: Node): void {
    const canvas = root;
    const loaded: LoadedRole[] = [];

    addLabel(canvas, 'Spine 骨架样品：脚本生骨 → Creator 播放（?demo=spine）', 26, '#deae54', 0, 600);

    for (const role of ROLES) {
        const panel = new Node('panel-' + role.roleId);
        panel.layer = Layers.Enum.UI_2D;
        panel.parent = canvas;
        panel.setPosition(role.x, 40, 0);
        // 立绘以 panel 原点为锚，骨骼顶到 y≈480；名字再往上放避免被立绘盖住。
        addLabel(panel, role.name, 24, '#ffffff', 0, 545);
        loadSkeletonData(role.roleId).then((data) => {
            if (!data) {
                addLabel(panel, 'SkeletonData 未加载（需在 Creator 中导入 spine-demo 资产）', 20, '#ff6b6b', 0, 0);
                return;
            }
            const skNode = new Node('spine-' + role.roleId);
            skNode.layer = Layers.Enum.UI_2D;
            skNode.parent = panel;
            skNode.setPosition(0, 0, 0);
            const skeleton = skNode.addComponent(sp.Skeleton);
            skeleton.skeletonData = data;
            skeleton.premultipliedAlpha = false;
            skeleton.setAnimation(0, 'idle', true);
            loaded.push({ roleId: role.roleId, skeleton });
        });
    }

    ACTIONS.forEach((action, i) => {
        addButton(canvas, action, -270 + i * 180, -520, () => {
            for (const r of loaded) {
                r.skeleton.setAnimation(0, action, action === 'idle');
            }
        });
    });

    addLabel(canvas, '战斗单位尺寸参照：BattleView UNIT=150px 槽位（本页样品按 300px 展示）', 20, '#888888', 0, -600);
}

/**
 * 加载 spine-demo/<roleId>/skeleton 的 SkeletonData；失败返回 null（不白屏）。
 *
 * <p>Creator 3.8.8 怪癖（实测）：skeleton.json 与 skeleton.atlas 同名配对导入后，
 * 路径 `10001/skeleton` 下挂两个 uuid（atlas 的 cc.Asset + json 的 sp.SkeletonData），
 * 而 **带 `type: sp.SkeletonData` 的加载请求会静默挂死**（bundle.load/loadDir/loadAny 均复现，
 * 不带 type 的 uuid 加载正常）。规避：从 bundle 配置按 ctor 挑出 SkeletonData 的 uuid，
 * 走 `assetManager.loadAny({ uuid, bundle })` 不带 type 的加载，再自行校验实例类型。
 */
function loadSkeletonData(roleId: number): Promise<sp.SkeletonData | null> {
    return new Promise((resolve) => {
        assetManager.loadBundle('spine-demo', (err, bundle) => {
            if (err || !bundle) {
                console.warn('[SpineDemo] spine-demo bundle 缺失', err);
                resolve(null);
                return;
            }
            const path = `${roleId}/skeleton`;
            // bundle.config.paths 公开；Cache._map 是引擎内部结构，仅作规避怪癖的只读访问。
            const config = bundle.config as unknown as {
                paths?: { _map?: Record<string, Array<{ uuid: string; ctor?: unknown }>> };
            };
            const entries = config.paths?._map?.[path] ?? [];
            const hit = entries.find((e) => e.ctor === sp.SkeletonData);
            if (!hit) {
                console.warn(`[SpineDemo] bundle 配置里找不到 ${path} 的 sp.SkeletonData 条目`, entries);
                resolve(null);
                return;
            }
            assetManager.loadAny({ uuid: hit.uuid, bundle: 'spine-demo' }, (e2, asset) => {
                const data = asset as Asset | null;
                if (e2 || !data || !(data instanceof sp.SkeletonData)) {
                    console.warn('[SpineDemo] SkeletonData 加载失败 roleId=' + roleId, e2);
                    resolve(null);
                    return;
                }
                resolve(data);
            });
        });
    });
}
