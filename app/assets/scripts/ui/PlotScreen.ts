import { Node } from 'cc';
import { button, clear, label, Palette, rect } from './Ui';

/** 每行最多字数：30 号字 × 20 字 = 600，放进 700 宽的对白框。 */
const WRAP = 20;

/**
 * 剧情对白（M3）：逐句播放 PLOT 词条，点屏幕下一句，可整段跳过。
 *
 * <p>词条格式「说话人：台词」一行一句，由服务端导表校验器保证（ConfigValidator#validatePlot），
 * 这里只按全角冒号拆，不再兜底各种写法。对白纯表现，不经服务端、不影响结算。
 */
export function playPlot(root: Node, text: string, onDone: () => void): void {
    const lines = text.split('\n').map((l) => {
        const i = l.indexOf('：');
        return { who: i > 0 ? l.slice(0, i) : '', say: i > 0 ? l.slice(i + 1) : l };
    });
    let idx = 0;
    let done = false;
    const finish = () => {
        if (!done) {
            done = true;
            // 剧情节点先清场再回调：挑战回调会在同一 root 上叠战斗层，
            // 残留的剧情节点（含触摸处理器）会让战斗节点的 setParent 触发
            // 引擎事件重挂（reattach）扫到半销毁组件崩 null.length。
            clear(root);
            onDone();
        }
    };

    clear(root);
    const bg = rect(root, 750, 1334, Palette.bg);
    const box = rect(root, 700, 280, Palette.panel, 0, -330);
    const who = label(box, '', 34, Palette.gold, 0, 90);
    const say = label(box, '', 30, Palette.text, 0, 0);
    label(box, '点击继续', 20, Palette.dim, 0, -110);
    button(root, '跳过', 140, 64, 280, 600, finish, Palette.panelLight, 26);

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
