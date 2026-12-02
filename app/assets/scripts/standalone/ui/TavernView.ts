import { PageParams, SgPage, renderResources, PAGE_TOP } from './page';
import { label, make, Palette, rect, button } from '../../ui/Ui';

/**
 * 酒馆页（full 层）：可招募英雄列表。可见英雄、固定价格、确定性解锁（计划 §2.2）。
 */
export class TavernView extends SgPage {
    protected render(): void {
        const { session, config } = this.params;
        const content = this.beginRender('酒馆');
        renderResources(content, PAGE_TOP + 60, session);

        let y = PAGE_TOP;
        for (const hero of config.heroes) {
            if (hero.acquire !== 'tavern') continue;
            const owned = !!session.state.heroes[`hero:${hero.id}`];
            const tavernLevel = session.state.buildings.tavern;
            const locked = tavernLevel < hero.requiredTavernLevel;
            const className = config.classes.find((c) => c.id === hero.classId)?.name ?? hero.classId;
            const cost = Object.entries(hero.recruitCost).map(([k, v]) => `${kName(k)} ${v}`).join(' ') || '免费';

            rect(content, 690, 96, Palette.panel, 0, y);
            label(content, hero.name, 30, Palette.gold, -270, y + 22);
            label(content, `${className} · ${campName(hero.camp)}`, 22, Palette.dim, -270, y - 12);
            label(content, locked ? `酒馆 Lv${hero.requiredTavernLevel} 解锁` : cost, 24, locked ? Palette.dim : Palette.text, 0, y + 22);
            if (!owned) {
                const can = !locked;
                button(content, '招募', 130, 56, 250, y - 8, () => {
                    const r = this.params.session.recruitHero(hero.id);
                    this.params.audio.sfx(r.ok ? 'victory' : 'click');
                    if (r.ok) {
                        this.params.nav.back();
                        this.params.nav.openFormation();
                    } else {
                        this.failToast(r, '招募');
                    }
                    this.render();
                }, can ? Palette.accent : Palette.panelLight, 26);
            } else {
                label(content, '已招募', 24, Palette.heal, 250, y - 8);
            }
            y -= 108;
        }

        label(content, '酒馆等级在城池升级酒馆建筑后提升，解锁更多英雄。', 22, Palette.dim, 0, y - 20);
    }
}

export function campName(camp: string): string {
    return ({ 蜀: '蜀', 魏: '魏', 吴: '吴' } as Record<string, string>)[camp] ?? camp;
}

function kName(id: string): string {
    return ({ silver: '银两', food: '食物', wood: '木材', iron: '精铁', blueprint: '蓝图' } as Record<string, string>)[id] ?? id;
}
