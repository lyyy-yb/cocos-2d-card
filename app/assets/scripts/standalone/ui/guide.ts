import { EventTouch, Node } from 'cc';
import { labelLeft } from '../../ui/Ui';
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
 * <p>全站统一 v3 无边线色块风格，贴在页面底部的一条窄横幅，**不遮内容、不制造点击穿透**。
 */
export function guideBanner(
    parent: Node,
    step: GuideStep,
    opts: { onDismiss: () => void; skin?: SkinFn; theme?: 'ink' | 'default' },
): Node {
    const panel = inkPanel(parent, 690, GUIDE_BANNER_HEIGHT, 0, 0, `guide:${step.id}`);
    labelLeft(panel, `新手指引 · ${step.title}`, 660, 22, Ink.gold, -330, 40);
    // 正文折行画，不靠 SHRINK 缩字号：缩到 9 号字在真机上是看不清的。
    const lines = wrapText(step.text, 26).slice(0, 3);
    lines.forEach((line, i) => {
        labelLeft(panel, line, 480, 18, Ink.paper, -330, 12 - i * 24);
    });
    inkButton(panel, '知道了', 150, 48, 250, 0, () => {
        opts.onDismiss();
    }, 'primary', 22);
    // 点横幅本体不关闭：只有「知道了」才是明确动作，避免误触丢引导。
    panel.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
        e.propagationStopped = true;
    });
    return panel;
}
