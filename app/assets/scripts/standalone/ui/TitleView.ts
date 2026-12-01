import { Label, sys, UITransform, view } from 'cc';
import { UIBase } from '../../ui/framework/UIBase';
import { button, label, Palette, rect } from '../../ui/Ui';
import type { StorageBackend } from '../contract/storage';

const SELF_CHECK_KEY = 'sgcity:self-check';

/** 打开本页时传入的参数：页面只拿数据与回调，不认识编排器。 */
export interface TitleViewParams {
    storage: StorageBackend;
    storageKind: 'local' | 'memory';
}

/**
 * 标题页（骨架占位）：证明新入口能启动、平台存储可用。领域层接入后由城池页取代。
 *
 * <p>右上角是微信胶囊按钮的位置，本页不往那里放任何可点的东西。
 */
export class TitleView extends UIBase {
    private storage!: StorageBackend;
    private storageKind!: 'local' | 'memory';
    private result!: Label;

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

        const visible = view.getVisibleSize();
        const kind = this.storageKind === 'local' ? '平台本地存储' : '内存兜底';
        const info = [
            `设计 750×1334 · 可见 ${Math.round(visible.width)}×${Math.round(visible.height)}`,
            `平台 ${sys.platform} / ${sys.os}`,
            `存档后端 ${kind}`,
        ];
        info.forEach((t, i) => label(this.root, t, 22, Palette.text, 0, 60 - i * 40));

        this.result = label(this.root, '', 26, Palette.heal, 0, -240);
        button(this.root, '存档读写自检', 360, 96, 0, -120, () => this.runSelfCheck(), Palette.accent, 30);
    }

    /** 真实走一遍平台存储：写、读、删，三步都对才算通过。 */
    private runSelfCheck(): void {
        const storage = this.storage;
        try {
            const probe = `ok-${Math.floor(performance.now())}`;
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
