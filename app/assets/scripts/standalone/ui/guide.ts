import { EventTouch, Node } from 'cc';
import { button, labelLeft, rect, Palette } from '../../ui/Ui';
import type { GuideStep } from '../domain';
import type { SkinFn } from './components';
import { wrapText } from './layout';

/**
 * 引导条高度：页面要为它让出这么高的底部空间（内容区因此变矮，但仍然可滚到底）。
 *
 * <p>正文要折两行，所以比一条正文高 16：单行会被 SHRINK 压到 9~14 号字，手机上根本看不清。
 */
export const GUIDE_BANNER_HEIGHT = 124;

export function guideBanner(parent: Node, step: GuideStep, opts: { onDismiss: () => void; skin?: SkinFn }): Node {
    const panel = rect(parent, 690, GUIDE_BANNER_HEIGHT, Palette.panelLight, 0, 0, `guide:${step.id}`);
    opts.skin?.(panel, 'panel-dialog');
    labelLeft(panel, `新手指引 · ${step.title}`, 660, 21, Palette.gold, -330, 40);
    // 正文最多折 3 行（每行 26 字），避免长指引在末尾被硬截断。
    const lines = wrapText(step.text, 26).slice(0, 3);
    lines.forEach((line, i) => {
        labelLeft(panel, line, 480, 18, Palette.text, -330, 12 - i * 24);
    });
    const dismiss = button(panel, '知道了', 150, 48, 250, 0, () => {
        opts.onDismiss();
    }, Palette.accent, 22);
    opts.skin?.(dismiss, 'btn-primary');
    // 点横幅本体不关闭：只有「知道了」才是明确动作，避免误触丢引导。
    panel.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
        e.propagationStopped = true;
    });
    return panel;
}
