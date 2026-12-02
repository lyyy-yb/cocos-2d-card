import { AudioClip, AudioSource, Node, assetManager } from 'cc';

export type BgmName = 'city' | 'explore' | 'boss';

export type SfxName =
    | 'click' | 'hit' | 'skill' | 'heal' | 'shield' | 'victory' | 'defeat' | 'material';

const BGM_PATH: Record<BgmName, string> = {
    city: 'sgcity/bgm-city',
    explore: 'sgcity/bgm-explore',
    boss: 'sgcity/bgm-boss',
};

const SFX_PATH: Record<SfxName, string> = {
    click: 'sgcity/sfx-click',
    hit: 'sgcity/sfx-hit',
    skill: 'sgcity/sfx-skill',
    heal: 'sgcity/sfx-heal',
    shield: 'sgcity/sfx-shield',
    victory: 'sgcity/sfx-victory',
    defeat: 'sgcity/sfx-defeat',
    material: 'sgcity/sfx-material',
};

/**
 * BGM 与音效服务。
 *
 * <p>音频文件在 audio bundle（sgcity/ 下），独立加载失败时静音、不卡启动。
 * 开关状态由编排器从领域会话同步进来（GameState.settings），服务自身不读存档。
 * 切后台由编排器调 pause/resume。
 */
export class AudioService {
    private bgmSource: AudioSource | null = null;
    private sfxSource: AudioSource | null = null;
    private bgmEnabled = true;
    private sfxEnabled = true;
    private current: BgmName | null = null;
    private clips = new Map<string, AudioClip>();
    private loaded = false;

    private constructor() { }

    /** 建服务：挂一个持久音频节点。 */
    static create(parent: Node): AudioService {
        const svc = new AudioService();
        const node = new Node('AudioService');
        node.layer = parent.layer;
        parent.addChild(node);
        svc.bgmSource = node.addComponent(AudioSource);
        svc.bgmSource.loop = true;
        svc.sfxSource = node.addComponent(AudioSource);
        return svc;
    }

    /** 从 audio bundle 预载全部音频。失败只打日志：没声音不卡游戏。 */
    async preload(): Promise<void> {
        try {
            const bundle = await new Promise<import('cc').AssetManager.Bundle>((resolve, reject) => {
                assetManager.loadBundle('audio', (err, b) => (err || !b ? reject(err) : resolve(b)));
            });
            const names = [...Object.values(BGM_PATH), ...Object.values(SFX_PATH)];
            await Promise.all(names.map((path) => new Promise<void>((resolve) => {
                bundle.load(path, AudioClip, (err, clip) => {
                    if (err || !clip) {
                        console.warn('[audio] 缺音频', path);
                    } else {
                        this.clips.set(path, clip);
                    }
                    resolve();
                });
            })));
            this.loaded = true;
        } catch (e) {
            console.warn('[audio] audio bundle 加载失败，本局静音', e);
        }
    }

    /** v4：音量 0～100，立即作用到正在播放的音源；未加载完成时记住设置。 */
    setVolume(bgmVolume: number, sfxVolume: number): void {
        const clamp = (v: number) => Math.max(0, Math.min(100, Number.isFinite(v) ? v : 100)) / 100;
        if (this.bgmSource) this.bgmSource.volume = clamp(bgmVolume);
        if (this.sfxSource) this.sfxSource.volume = clamp(sfxVolume);
    }

    /** 同步开关（编排器在会话状态变化时调用）。 */
    setEnabled(bgm: boolean, sfx: boolean): void {
        this.bgmEnabled = bgm;
        this.sfxEnabled = sfx;
        if (!bgm) {
            this.stopBgm();
        } else if (this.current && this.bgmSource && this.bgmSource.clip && !this.bgmSource.isPlaying) {
            this.bgmSource.play();
        }
    }

    /** 切 BGM（同名不切换）。 */
    bgm(name: BgmName): void {
        if (!this.bgmEnabled || this.current === name || !this.bgmSource) {
            return;
        }
        const path = BGM_PATH[name];
        const clip = this.clips.get(path);
        if (!clip) {
            return;
        }
        this.current = name;
        this.bgmSource.stop();
        this.bgmSource.clip = clip;
        this.bgmSource.play();
    }

    stopBgm(): void {
        if (this.bgmSource) {
            this.bgmSource.stop();
        }
        this.current = null;
    }

    /** 放一个音效。 */
    sfx(name: SfxName): void {
        if (!this.sfxEnabled || !this.sfxSource) {
            return;
        }
        const clip = this.clips.get(SFX_PATH[name]);
        if (clip) {
            this.sfxSource.playOneShot(clip);
        }
    }

    /** 切后台暂停 BGM，回前台续播。 */
    pause(): void {
        if (this.bgmSource && this.bgmSource.isPlaying) {
            this.bgmSource.pause();
        }
    }

    resume(): void {
        if (this.bgmSource && this.current && this.bgmEnabled && !this.bgmSource.isPlaying) {
            this.bgmSource.play();
        }
    }
}
