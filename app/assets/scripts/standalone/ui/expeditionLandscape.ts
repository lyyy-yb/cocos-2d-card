import { assetManager, Color, EffectAsset, Material, Node, Sprite, SpriteFrame } from 'cc';
import { assetRepo, attachSprite } from '../../core/AssetRepo';
import { landscapeCover } from './layout';

/** 每张图只保留一份本地画稿。夜色取画面明度重新设色，未就绪时先用墨青色调。 */
export class ExpeditionLandscape {
    private current = '';
    private painting: Node | null = null;
    private scene = '';
    private frame: Promise<SpriteFrame | null> | null = null;
    private night: Promise<Material | null> | null = null;
    private disposed = false;

    async mount(parent: Node, mapId: string, w: number, h: number, dark: boolean): Promise<void> {
        const key = [mapId, dark, w, h].join('/');
        if (this.current === key) return;
        this.current = key;
        if (this.painting?.isValid) this.painting.destroy();
        this.painting = null;
        if (mapId !== this.scene || !this.frame) {
            this.scene = mapId;
            this.frame = assetRepo.uiFrame('bg-landscape-' + mapId);
        }
        const frame = await this.frame;
        if (!parent.isValid || this.disposed || key !== this.current || this.painting) return;
        if (!frame) {
            this.frame = null;
            this.current = '';
            return;
        }
        frame.packable = false;
        const size = landscapeCover(w, h, frame.originalSize.width, frame.originalSize.height);
        const art = attachSprite(parent, frame, size.width, size.height, 'landscape-' + mapId);
        art.setPosition(0, size.y);
        this.painting = art;
        const sprite = art.getComponent(Sprite);
        if (!sprite) return;
        sprite.color = dark ? new Color(55, 92, 110) : new Color(231, 255, 252);
        if (!dark) return;
        const bundle = assetManager.getBundle('ui');
        if (!bundle) return;
        if (!this.night) this.night = new Promise(resolve => {
            bundle.load('landscape-night', EffectAsset, (err, effect) => {
                if (err || !effect || this.disposed) { resolve(null); return; }
                const material = new Material();
                material.initialize({ effectAsset: effect });
                resolve(material);
            });
        });
        const material = await this.night;
        if (material && sprite.isValid && !this.disposed) sprite.customMaterial = material;
    }

    dispose(): void {
        this.disposed = true;
        this.frame = null;
        void this.night?.then(material => material?.destroy());
    }
}
