import { Node, sys } from 'cc';
import { Layers, UITransform, Vec3 } from 'cc';
import { button, label, Palette, rect } from './Ui';

const SEEN_KEY = 'sg_plot_seen';

/** 关前对白每段只播一次（纯表现，不影响结算）：本地记已看过的词条 id，跨会话生效。 */
export function plotSeen(termId: number): boolean {
    const raw = sys.localStorage.getItem(SEEN_KEY) ?? '';
    return raw.split(',').includes(String(termId));
}

function markPlotSeen(termId: number): void {
    const raw = sys.localStorage.getItem(SEEN_KEY) ?? '';
    const set = new Set(raw.split(',').filter((s) => s.length > 0));
    set.add(String(termId));
    sys.localStorage.setItem(SEEN_KEY, Array.from(set).join(','));
}

/** 每行最多字数：30 号字 × 20 字 = 600，放进 700 宽的对白框。 */
const WRAP = 20;

/**
 * 剧情对白（M3）：逐句播放 PLOT 词条，点屏幕下一句，可整段跳过。
 *
 * <p>词条格式「说话人：台词」一行一句，由服务端导表校验器保证（ConfigValidator#validatePlot），
 * 这里只按全角冒号拆，不再兜底各种写法。对白纯表现，不经服务端、不影响结算。
 */
export function playPlot(root: Node, text: string, onDone: () => void, termId = 0): void {
    const lines = text.split('\n').map((l) => {
        const i = l.indexOf('：');
        return { who: i > 0 ? l.slice(0, i) : '', say: i > 0 ? l.slice(i + 1) : l };
    });
    let idx = 0;
    let done = false;
    // 剧情在 root 之上的**独立覆盖层**播放，只销毁自己这一层。
    // 绝不能 clear(root)：UIManager 的 uiroot 也是 root 的子节点（App.ensureUi），
    // 早期写法 clear(root) 会把整棵 UI 层树一起销毁——之后任何 uiManager.open 挂层，
    // 引擎 setParent → reattach 沿父链 getComponent 就撞到已销毁节点（_components=null）崩
    // 'Cannot read properties of null (reading length)'。带剧情的败局必崩就是这个原因
    // （胜局走 showLobby 重建 uiroot 才侥幸没炸）。
    const overlay = new Node('plot-overlay');
    overlay.layer = Layers.Enum.UI_2D;
    const t = overlay.addComponent(UITransform);
    t.setContentSize(750, 1334);
    overlay.setPosition(new Vec3(0, 0, 0));
    root.addChild(overlay);

    const finish = () => {
        if (!done) {
            done = true;
            markPlotSeen(termId);
            overlay.removeFromParent();
            overlay.destroy();
            onDone();
        }
    };

    const bg = rect(overlay, 750, 1334, Palette.bg);
    const box = rect(overlay, 700, 280, Palette.panel, 0, -330);
    const who = label(box, '', 34, Palette.gold, 0, 90);
    const say = label(box, '', 30, Palette.text, 0, 0);
    label(box, '点击继续', 20, Palette.dim, 0, -110);
    button(overlay, '跳过', 140, 64, 280, 600, finish, Palette.panelLight, 26);

    const show = () => {
        who.string = lines[idx].who;
        say.string = wrap(lines[idx].say);
    };
    bg.on(Node.EventType.TOUCH_END, () => {
        idx++;
        if (idx >= lines.length) {
            finish();
        } else {
            show();
        }
    });
    show();
}

/** 按固定字数折行（Label 自动换行要配宽度和溢出模式，占位 UI 阶段手动折更省事）。 */
export function wrap(s: string, width = WRAP): string {
    const out: string[] = [];
    for (let i = 0; i < s.length; i += width) {
        out.push(s.slice(i, i + width));
    }
    return out.join('\n');
}
