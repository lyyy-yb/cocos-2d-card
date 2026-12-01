import { Color, Label, Node } from 'cc';
import { ROUTE, PageNav } from '../contract/routes';
import type { BattlePageParams } from '../contract/routes';
import type { DomainConfig, GameSession } from '../domain';
import type { GameState } from '../domain/types';
import { UIBase } from '../../ui/framework/UIBase';
import type { AudioService } from '../platform/audio';
import { uiManager } from '../../ui/framework/UIManager';
import { button, label, clear, Palette, rect } from '../../ui/Ui';
import { buildFullPage } from './kit';

/** ROUTE 常量重导出，页面统一从这里拿。 */
export { ROUTE };

/** 页面导航与战斗页参数的类型重导出。 */
export type { PageNav, BattlePageParams };

/** 每个页面 open 时拿到的参数。页面不认识编排器，也不互相 import。 */
export interface PageParams {
    session: GameSession;
    config: DomainConfig;
    audio: AudioService;
    nav: PageNav;
}

/**
 * 页面基类：持有参数；渲染模式是「clear 后重画」。
 *
 * <p>{@link render} 在 init（首次打开）与 onShow（缓存复显，比如从战斗页返回探索页）时各跑一遍。
 */
export abstract class SgPage extends UIBase {
    protected params!: PageParams;
    /** 内容容器，页面在 render 里用 buildFullPage 创建。 */
    protected content: Node | null = null;
    private chromeBuilt = false;

    init(params: unknown): void {
        this.params = params as PageParams;
        this.render();
    }

    onShow(): void {
        if (this.content) {
            this.render();
        }
    }

    /** 子类实现：整页重画。先 beginRender 拿内容容器（骨架只建一次），clear 后重画内容。 */
    protected abstract render(): void;

    /**
     * 页面骨架（标题栏 + 返回 + 内容容器）只建一次；之后每次调用只清空内容容器。
     * 之前每帧重画都叠一层骨架，重复渲染后旧标题栏越叠越多（浏览器实测）。
     */
    protected beginRender(title: string): Node {
        if (!this.chromeBuilt) {
            const page = buildFullPage(this, title, () => this.params.nav.back());
            this.content = page.content;
            this.chromeBuilt = true;
        } else if (this.content) {
            clear(this.content);
        }
        return this.content!;
    }

    /** 命令失败统一提示，返回是否失败。 */
    protected failToast(result: { ok: boolean; message?: string }, what: string): boolean {
        if (result.ok) {
            return false;
        }
        uiManager.toast(`${what}失败：${result.message ?? ''}`);
        return true;
    }
}

/** 内容区第一行的 y（buildFullPage 的内容容器原点在页面中心下方 100px）。 */
export const PAGE_TOP = 470;
export const PAGE_STEP = 64;

/** 资源行：五种资源的「名称 数量」横排，画在内容区顶上。 */
export function renderResources(parent: Node, y: number, session: GameSession): void {
    const names: Array<[keyof GameState['resources'], string]> = [
        ['silver', '银两'], ['food', '粮草'], ['wood', '木材'], ['iron', '精铁'], ['blueprint', '蓝图'],
    ];
    let x = -290;
    for (const [key, name] of names) {
        label(parent, `${name} ${session.state.resources[key]}`, 23, Palette.gold, x, y);
        x += 122;
    }
}

/** 列表行：背景条 + 若干列文字 + 可选右侧操作按钮。招募、蓝图、装备等列表共用。 */
export function listRow(
    parent: Node,
    y: number,
    columns: Array<{ text: string; x: number; size?: number; color?: Color }>,
    action?: { text: string; onTap: () => void; color?: Color },
): void {
    rect(parent, 690, 64, Palette.panel, 0, y);
    for (const c of columns) {
        label(parent, c.text, c.size ?? 24, c.color ?? Palette.text, c.x, y);
    }
    if (action) {
        button(parent, action.text, 130, 48, 250, y, action.onTap, action.color ?? Palette.accent, 24);
    }
}

export type { Label, Node, Color };
