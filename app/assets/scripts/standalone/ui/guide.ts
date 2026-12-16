import { EventTouch, Node } from 'cc';
import { button, labelLeft, rect, Palette } from '../../ui/Ui';
import type { GuideStep } from '../domain';
import type { SkinFn } from './components';
import { wrapText } from './layout';
import { Ink, inkButton, inkPanel } from './inkstyle';

/**
 * 引导条高度：页面要为它让出这么高的底部空间（内容区因此变矮，但仍然可滚到底）。
 *
 * <p>正文最多折三行，所以比一条正文高 16：单行会被 SHRINK 压到 9~14 号字，手机上根本看不清。
 */
export const GUIDE_BANNER_HEIGHT = 124;

/**
 * 新手引导条（基线 §6）。
 *
 * <p>贴在页面底部的一条窄横幅，**不遮内容、不制造点击穿透**：
 * 内容区会为它让出高度（见 {@link GUIDE_BANNER_HEIGHT}），
 * 所以「末项不可见」这条真机问题不会因为加了引导又回来。
 *
 * <p>只有一条、只有一个动作（知道了）。强制引导控制在少量必要步骤，
 * 详细规则都能从对应页面回看。
 */
export function guideBanner(
    parent: Node,
    step: GuideStep,
    opts: { onDismiss: () => void; skin?: SkinFn; theme?: 'ink' | 'default' },
): Node {
    // 暖墨页（武将/编队/详情/酒馆）用暖墨引导条；其余页仍是原来的冷色版。
    const ink = opts.theme === 'ink';
    const panel = ink
        ? inkPanel(parent, 690, GUIDE_BANNER_HEIGHT, 0, 0, `guide:${step.id}`)
        : rect(parent, 690, GUIDE_BANNER_HEIGHT, Palette.panelLight, 0, 0, `guide:${step.id}`);
    if (!ink) {
        opts.skin?.(panel, 'panel-dialog');
    }
    labelLeft(panel, `新手指引 · ${step.title}`, 660, 22, ink ? Ink.gold : Palette.gold, -330, 40);
    // 正文折行画，不靠 SHRINK 缩字号：缩到 9 号字在真机上是看不清的。
    const lines = wrapText(step.text, 26).slice(0, 3);
    lines.forEach((line, i) => {
        labelLeft(panel, line, 480, 18, ink ? Ink.paper : Palette.text, -330, 12 - i * 24);
    });
    const dismiss = ink
        ? inkButton(panel, '知道了', 150, 48, 250, 0, () => {
            opts.onDismiss();
        }, 'primary', 22)
        : button(panel, '知道了', 150, 48, 250, 0, () => {
            opts.onDismiss();
        }, Palette.accent, 22);
    if (!ink) {
        opts.skin?.(dismiss, 'btn-primary');
    }
    // 点横幅本体不关闭：只有「知道了」才是明确动作，避免误触丢引导。
    panel.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
        e.propagationStopped = true;
    });
    return panel;
}
