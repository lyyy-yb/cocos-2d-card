import { Label, Node, sys, UITransform, view } from 'cc';
import { UIBase } from '../../ui/framework/UIBase';
import { button, clear, label, Palette, rect } from '../../ui/Ui';
import type { StorageBackend } from '../contract/storage';
import type { DomainConfig, GameState } from '../domain';
import type { GameSession } from '../domain';

const SELF_CHECK_KEY = 'sgcity:self-check';
const RESOURCE_NAMES: Array<[keyof GameState['resources'], string]> = [
    ['silver', '银两'], ['food', '粮草'], ['wood', '木材'], ['iron', '精铁'], ['blueprint', '蓝图'],
];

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
 * 标题页（骨架占位）：证明整条链在真机环境里能跑——读配置、建会话、读档、下命令。
 * 领域页面接入后由城池页取代。
 *
 * <p>右上角是微信胶囊按钮的位置，本页不往那里放任何可点的东西。
 */
export class TitleView extends UIBase {
    private storage!: StorageBackend;
    private storageKind!: 'local' | 'memory';
    private result!: Label;
    private body!: Node;

    init(params: unknown): void {
        const p = params as TitleViewParams;
        this.storage = p.storage;
        this.storageKind = p.storageKind;
        const ut = this.root.getComponent(UITransform);
        const w = ut?.width ?? 750;
        const h = ut?.height ?? 1334;
        rect(this.root, w, h, Palette.bg);

        label(this.root, '模拟城池大冒险', 60, Palette.gold, 0, 320);
        label(this.root, '微信单机版 · 骨架', 26, Palette.dim, 0, 250);
        this.body = new Node('body');
        this.body.layer = this.root.layer;
        this.root.addChild(this.body);
        // 固定按钮放在页面最下方：上面的内容行数随状态变（存档损坏时是恢复引导），不能和它重叠。
        this.result = label(this.root, '', 26, Palette.heal, 0, -600);
        button(this.root, '存档读写自检', 360, 88, 0, -520, () => this.runSelfCheck(), Palette.panelLight, 28);
        this.render(p);
    }

    private render(p: TitleViewParams): void {
        clear(this.body);
        let y = 150;
        const line = (text: string, color = Palette.text, size = 24): void => {
            label(this.body, text, size, color, 0, y);
            y -= 42;
        };

        const visible = view.getVisibleSize();
        line(`设计 750×1334 · 可见 ${Math.round(visible.width)}×${Math.round(visible.height)}`, Palette.dim, 20);
        line(`平台 ${sys.platform} / ${sys.os}`, Palette.dim, 20);
        line(`存档后端 ${this.storageKind === 'local' ? '平台本地存储' : '内存兜底'}`, Palette.dim, 20);

        if (!p.session) {
            // 存档不可恢复 / 写不进去：必须让玩家看见并自己决定怎么办
            line('', Palette.text);
            line('存档打不开', Palette.accent, 34);
            const lines = String(p.error?.message ?? '未知原因').match(/.{1,22}/g) ?? [];
            for (const part of lines) line(part, Palette.text);
            if (p.error?.kind === 'unrecoverable' && p.onRestart) {
                button(this.body, '放弃旧档，重新开始', 440, 88, 0, y - 30, () => p.onRestart!(), Palette.accent, 28);
            }
            if (p.onRetry) {
                button(this.body, '重试读档', 440, 72, 0, y - 140, () => p.onRetry!(), Palette.panelLight, 26);
            }
            return;
        }

        const state = p.session.state;
        line(`存档：${sourceText(p.session)}`, Palette.heal);
        line(`配置：${p.config?.heroes.length ?? '?'} 英雄 · ${p.config?.maps.length ?? '?'} 张图 · ${p.config?.skills.length ?? '?'} 个技能`, Palette.dim, 20);
        line('', Palette.text);
        for (const [key, name] of RESOURCE_NAMES) line(`${name}  ${state.resources[key]}`, Palette.text, 26);
        y -= 10;
        const party = state.formation
            .map((uid) => (uid ? state.heroes[uid] : null))
            .filter((hero): hero is NonNullable<typeof hero> => hero !== null);
        line(`上阵 ${party.length} 人，最高 Lv${Math.max(0, ...party.map((hero) => hero.level))}`, Palette.dim, 22);
        button(this.body, '领取城池产出', 360, 88, 0, y - 40, () => {
            const collected = p.session!.collectProduction();
            this.result.color = collected.ok ? Palette.heal : Palette.accent;
            this.result.string = collected.ok ? `领取了 ${collected.value.elapsedSeconds} 秒的产出` : `领取失败：${collected.message}`;
            this.render({ ...p, session: p.session });
        }, Palette.accent, 28);
    }

    /** 真实走一遍平台存储：写、读、删，三步都对才算通过。 */
    private runSelfCheck(): void {
        const storage = this.storage;
        try {
            // 用 Date 而不是 performance：微信小游戏的运行时没有 performance 全局（模拟器实测报错）
            const probe = `ok-${Date.now()}`;
            storage.set(SELF_CHECK_KEY, probe);
            const back = storage.get(SELF_CHECK_KEY);
            storage.remove(SELF_CHECK_KEY);
            const after = storage.get(SELF_CHECK_KEY);
            if (back !== probe || after !== null) {
                throw new Error(`读写结果不一致 back=${back} after=${after}`);
            }
            this.result.color = Palette.heal;
            this.result.string = this.storageKind === 'local'
                ? '存档读写正常（平台本地存储）'
                : '存档读写正常，但只是内存兜底：退出后会丢失';
        } catch (e) {
            this.result.color = Palette.accent;
            this.result.string = `存档读写失败：${String(e)}`;
            console.error('[TitleView] 存档读写自检失败', e);
        }
    }
}
