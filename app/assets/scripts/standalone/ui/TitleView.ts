import { Label, Node, UITransform } from 'cc';
import { UIBase } from '../../ui/framework/UIBase';
import { button, clear, label, Palette, panel, rect } from '../../ui/Ui';
import type { StorageBackend } from '../contract/storage';
import type { DomainConfig, GameState } from '../domain';
import type { GameSession } from '../domain';

/** 启动建会话时可预期的存档故障。本页据此给出不同的引导。 */
export interface StartupError {
    /** unrecoverable = 两槽存档都不可用；write-failed = 新档都写不进去（平台存储不可写） */
    kind: 'unrecoverable' | 'write-failed';
    /** 给玩家看的说明 */
    message: string;
}

/** 打开本页时传入的参数：页面只拿数据与回调，不认识编排器。 */
export interface TitleViewParams {
    storage: StorageBackend;
    storageKind: 'local' | 'memory';
    /** 领域会话。存档不可恢复时为 null，本页显示恢复引导。 */
    session: Readonly<GameSession> | null;
    config?: DomainConfig;
    error?: StartupError | null;
    /** 玩家确认“放弃旧档，重新开始”时调用。 */
    onRestart?: () => void;
    /** 未放弃旧档、只是想再试一次读档（例如刚才存储暂时不可写）时调用。 */
    onRetry?: () => void;
}

function sourceText(session: Readonly<GameSession>): string {
    const info = session.loadInfo;
    if (info.source === 'new') return '新开的档';
    if (info.source === 'backup') return '主档损坏，已从备份恢复';
    return info.migratedFrom === undefined ? '主档' : `主档（从 v${info.migratedFrom} 升级）`;
}

/**
 * 存档恢复页。正常启动直接进入城池；只有存档损坏或写不进去时才显示本页。
 * 右上角是微信胶囊按钮的位置，本页不往那里放任何可点的东西。
 */
export class TitleView extends UIBase {
    private body!: Node;

    init(params: unknown): void {
        const p = params as TitleViewParams;
        const ut = this.root.getComponent(UITransform);
        const w = ut?.width ?? 750;
        const h = ut?.height ?? 1334;
        rect(this.root, w, h, Palette.bg);

        label(this.root, '三国模拟城池', 60, Palette.jade, 0, 320);
        label(this.root, '存档恢复', 26, Palette.dim, 0, 250);
        this.body = new Node('body');
        this.body.layer = this.root.layer;
        this.root.addChild(this.body);
        this.render(p);
    }

    private render(p: TitleViewParams): void {
        clear(this.body);
        panel(this.body, 660, 460, 0, -20, 'title-card');
        let y = 136;
        const line = (text: string, color = Palette.text, size = 24): void => {
            label(this.body, text, size, color, 0, y);
            y -= 42;
        };

        if (!p.session) {
            // 存档不可恢复 / 写不进去：必须让玩家看见并自己决定怎么办
            line('', Palette.text);
            line('存档打不开', Palette.accent, 34);
            const lines = String(p.error?.message ?? '未知原因').match(/.{1,22}/g) ?? [];
            for (const part of lines) line(part, Palette.text);
            line(p.error?.kind === 'write-failed'
                ? '请检查存储空间或稍后重试，当前进度未被覆盖。'
                : '旧档已损坏；放弃旧档前会先保留一份备份。', Palette.dim, 20);
            if (p.error?.kind === 'unrecoverable' && p.onRestart) {
                button(this.body, '放弃旧档，重新开始', 440, 88, 0, y - 30, () => p.onRestart!(), Palette.accent, 28);
            }
            if (p.onRetry) {
                button(this.body, '重试读档', 440, 72, 0, y - 140, () => p.onRetry!(), Palette.panelLight, 26);
            }
            return;
        }

        line(`存档：${sourceText(p.session)}`, Palette.heal);
        line('存档已恢复，正在进入城池……', Palette.text, 22);
        button(this.body, '进入城池', 360, 88, 0, y - 20, () => p.onRetry?.(), Palette.accent, 28);
    }
}
