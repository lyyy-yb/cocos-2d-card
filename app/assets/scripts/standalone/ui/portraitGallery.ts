import { heroWeaponName } from '../domain/weaponRules';
import { portraitLight } from './portraitLight';
import { BlockInputEvents, Color, EventTouch, Node, SpriteFrame } from 'cc';
import { assetRepo, attachSprite } from '../../core/AssetRepo';
import { GALLERY_ART_IDS } from '../../core/RoleAssetPlan';
import { button, clear, label, make, outline, Palette, rect } from '../../ui/Ui';
import type { DomainConfig } from '../domain';
import { campName, classNameOf } from './components';
import { pageInsets, pageSize } from './kit';
import { galleryLayout } from './layout';

/** 只读画卷。不触发发现、招募或任何存档操作。支持左右滑动翻页。 */
export function showPortraitGallery(root: Node, config: DomainConfig, startId?: string, reduceMotion = false, filtered?: string[]): void {
    if (root.getChildByName('gallery-mask')) return;
    const byArt = new Map(config.heroes.map(hero => [String(hero.artId), hero]));
    const heroes = filtered ? filtered.flatMap(id => {
        const hero = config.heroes.find(h => h.id === id);
        return hero ? [hero] : [];
    }) : GALLERY_ART_IDS.flatMap(id => {
        const hero = byArt.get(id);
        return hero ? [hero] : [];
    });
    if (!heroes.length) return;
    const { w, h } = pageSize(root);
    const { width, height, center, controls } = galleryLayout(w, h, pageInsets());
    const mask = rect(root, w, Math.max(h, 2400), new Color(18, 28, 30, 248), 0, 0, 'gallery-mask');
    mask.addComponent(BlockInputEvents);
    const stage = make('portrait-stage', mask, width, height, 0, center);
    const name = label(mask, '', 28, new Color(244, 212, 136, 255), 0, center + height / 2 + 44);
    const subtitle = label(mask, '', 19, new Color(192, 214, 210, 255), 0, center + height / 2 + 14);
    let index = Math.max(0, heroes.findIndex(hero => hero.id === startId));
    let swipeStartX = 0;
    if (Node.EventType && typeof stage.on === 'function') {
        stage.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
            swipeStartX = e.getUILocation().x;
        });
        stage.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            const dx = e.getUILocation().x - swipeStartX;
            if (Math.abs(dx) >= 48) draw(dx < 0 ? 1 : -1);
        });
    }
    // 当前画面上是哪一幅：迟到的远程高清只要还是这幅就补挂上去
    let shownHeroId = '';
    // 已经挂在画面上的帧：迟到的远程高清到了，要能把包内方图换掉
    let attachedFrame: SpriteFrame | null = null;
    const draw = (delta: number) => {
        index = (index + delta + heroes.length) % heroes.length;
        const hero = heroes[index];
        shownHeroId = hero.id;
        attachedFrame = null;
        clear(stage);
        name.string = `${hero.name}    ${index + 1} / ${heroes.length}`;
        subtitle.string = `${campName(hero.camp || '群')} · ${classNameOf(hero.jobId)} · ${heroWeaponName(config, hero)}　左右滑动翻阅`;
        const loading = label(stage, '展卷中…', 22, new Color(192, 214, 210, 255));
        const attach = (frame: SpriteFrame | null): void => {
            // 认「画面上是不是这一幅」，不认「第几次翻页」：服务器慢时图会迟到，
            // 只认翻页次数会让这一幅永远停在展卷中。
            if (shownHeroId !== hero.id || !stage.isValid || !loading.isValid || loading.node.parent !== stage) return;
            if (!frame) { loading.string = '暂时无法显示画像'; return; }
            if (attachedFrame === frame) return;
            loading.node.active = false;
            for (const c of (stage.children || []).slice()) {
                if (c.name === 'gallery-art') c.destroy();
            }
            attachedFrame = frame;
            const size = frame.originalSize;
            const scale = Math.min(width / size.width, height / size.height);
            const art = attachSprite(stage, frame, size.width * scale, size.height * scale, 'gallery-art');
            portraitLight(art, size.width * scale, size.height * scale, reduceMotion);
        };
        // 迟到的远程高清到了就换上去：服务器慢、或首帧超过兜底窗口落回方图时，
        // 不该让这一幅在方图上停一整个会话。
        assetRepo.roleDetailPortraitFrame(hero.artId, hero.id, attach);
    };
    button(mask, '上一幅', 174, 60, -201, controls, () => draw(-1), Palette.panelLight, 23);
    // 收起画卷：销毁遮罩后 stage.isValid 为 false，迟到的回调不会再挂图。
    button(mask, '收起画卷', 184, 60, 0, controls, () => { mask.destroy(); }, Palette.vermilion, 23);
    button(mask, '下一幅', 174, 60, 201, controls, () => draw(1), Palette.panelLight, 23);
    draw(0);
}
