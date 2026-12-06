/**
 * 界面体检的文字算式（纯函数，不依赖 Cocos，可直接单测）。
 *
 * <p>为什么要单独拆：体检器本体要遍历节点树，得 import cc；
 * 但「文字会被缩到多少号」这条算式是纯数学，拆出来才能在 Node 里钉住。
 */

/** 实际可读字号下限（声明字号的下限由静态门禁 R-06 管，这里管渲染后的）。 */
export const MIN_RENDER_FONT = 17;

/**
 * 滚动内容帧的判定：kit.ts 建的是 viewport > content。
 *
 * <p>内容帧是固定高度的滚动容器，子节点超出它的高度是正常的——滚动范围由
 * ScrollArea 按子节点实际范围算，遮罩负责裁剪。体检若把内容帧当「卡片」查
 * 纵向溢出，列表末尾的说明与脚注会被整片报成假问题（探索页出征列表就中过）。
 */
export function isScrollContentFrame(nodeName: string, parentName: string): boolean {
    return nodeName === 'content' && parentName === 'viewport';
}

/**
 * 全屏遮罩的判定：节点名以 -mask 结尾（酒馆候选层、确认弹层、试炼塔引导都是）。
 *
 * <p>遮罩的本职就是盖住整屏、吞掉底下的点击，所以它与页面里的视窗、返回键
 * 重叠是设计如此，不是误触。体检的「可点区重叠」规则要放过它，
 * 否则每个弹层打开时都会报一堆假问题。
 */
export function isModalMask(nodeName: string): boolean {
    return nodeName.endsWith('-mask');
}

/**
 * 一个中文字宽约等于字号，ASCII 约 0.55 倍；粗估够用来发现风险。
 *
 * <p>多行文字按最宽的一行算：竖排的「试\n炼\n塔」是三行，不是一行。
 */
export function estimateTextWidth(text: string, fontSize: number): number {
    let max = 0;
    for (const line of text.split('\n')) {
        let width = 0;
        for (const ch of line) {
            const code = ch.codePointAt(0) ?? 0;
            width += code > 0x2e80 ? fontSize : fontSize * 0.55;
        }
        if (width > max) max = width;
    }
    return max;
}

/**
 * SHRINK 之后的实际字号：文字放不下时按宽度等比缩小。
 *
 * <p>静态门禁查不出这一条：声明 28 号字，实际被压到 11 号字，静态看不见。
 */
export function fitFontSize(text: string, boxWidth: number, fontSize: number): number {
    const need = estimateTextWidth(text, fontSize);
    if (need <= boxWidth || need <= 0) {
        return fontSize;
    }
    return Math.floor((fontSize * boxWidth) / need);
}
