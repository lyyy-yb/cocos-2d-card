import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, label, make, Palette, rect } from '../../ui/Ui';

/**
 * 探索页（full 层）：地图选择与远征推进。
 *
 * <p>无进行中的远征：显示已解锁地图卡（推荐战力、首次通关状态）。
 * 有进行中的远征：显示节点进度；战斗节点打开战斗页；事件节点就地选选项；宝箱与 Boss
 * 由战斗/事件结算推进。粮草不足时提示并可撤退（计划 §4.1：撤退保留已入仓奖励）。
 */
export class ExpeditionView extends SgPage {
    protected render(): void {
        const content = this.beginRender('探索', 'bg-citygate');
        const { session, config } = this.params;
        const state = session.state;

        if (state.expedition) {
            this.renderRun(content, state.expedition.mapId);
            return;
        }

        label(content, '选择地图', 28, Palette.dim, 0, PAGE_TOP);
        let y = PAGE_TOP - 60;
        for (const map of [...config.maps].sort((a, b) => a.order - b.order)) {
            const mapState = state.maps[map.id];
            const card = make(`map:${map.id}`, content, 690, 150, 0, y);
            rect(card, 690, 150, mapState.unlocked ? Palette.panel : Palette.bg);
            // 未解锁的图不给素材：灰底本身就说明「还不能去」
            if (mapState.unlocked) this.skinNode(card, 'panel-main');
            const bossRow = config.enemies.find((e) => e.id === map.bossEnemyId);
            // 卡内一律用**卡片局部坐标**：这里原来传的是内容的绝对 y，卡片一旦有了可见底图，
            // 文字就整块飘到卡片外面（连标题栏都会被顶到屏外）。
            // 文案也压短：卡片右侧要留出 150 宽的按钮位，长句子会顶穿。
            label(card, map.name, 30, mapState.unlocked ? Palette.gold : Palette.dim, -80, 40);
            label(card, mapState.unlocked
                ? `战力 ${map.recommendedPower} · 粮草 ${map.foodCost}/节点`
                : lockText(map.unlock), 22, Palette.dim, -80, 2);
            label(card, mapState.firstCleared
                ? `已首通 · ${bossRow?.name ?? ''} 最高分 ${mapState.bestScore}`
                : `Boss：${bossRow?.name ?? ''}`, 22, mapState.firstCleared ? Palette.heal : Palette.text, -80, -36);
            if (mapState.unlocked && !mapState.firstCleared) {
                const go = button(card, '出征', 150, 60, 250, 0, () => {
                    const r = session.startExpedition(map.id);
                    this.params.audio.sfx(r.ok ? 'victory' : 'click');
                    if (!r.ok) { this.failToast(r, '出征'); }
                    this.render();
                }, Palette.accent, 28);
                this.skinNode(go, 'btn-primary');
            } else if (mapState.firstCleared) {
                const again = button(card, '再战', 150, 60, 250, 0, () => {
                    const r = session.startExpedition(map.id);
                    this.params.audio.sfx('click');
                    if (!r.ok) { this.failToast(r, '出征'); }
                    this.render();
                }, Palette.panelLight, 28);
                this.skinNode(again, 'btn-normal');
            }
            y -= 170;
        }
        label(content, '节点消耗粮草；撤退保留已入仓的奖励，未完成的战斗不结算。', 22, Palette.dim, 0, y - 10);
    }

    /** 有进行中的远征：进度与当前节点操作。 */
    private renderRun(content: Node, mapId: string): void {
        const { session, config } = this.params;
        const expedition = session.state.expedition!;
        const map = config.maps.find((m) => m.id === mapId)!;
        const heroName = (uid: string) => {
            const h = session.state.heroes[uid];
            return h ? config.heroes.find((x) => x.id === h.heroId)?.name ?? uid : uid;
        };
        let y = PAGE_TOP;

        label(content, `${map.name} · 第 ${expedition.nextNodeIndex + 1}/${map.nodes.length} 节点`, 30, Palette.gold, 0, y);
        y -= 60;
        const party = session.state.formation.filter((u): u is string => u !== null)
            .map((uid) => `${heroName(uid)}`).join(' · ');
        label(content, `队伍：${party}`, 24, Palette.dim, 0, y);
        y -= 60;

        if (expedition.pendingSettlementKey) {
            // 战斗未结算：进入战斗页
            const node = map.nodes.find((n) => n.id === expedition.pendingNodeId)!;
            label(content, `当前：${node.kind === 'boss' ? 'Boss 战' : node.kind === 'elite' ? '精英战' : '战斗'}（${nodeLabel(node.enemyIds, config)}）`, 26, Palette.text, 0, y);
            y -= 70;
            const enterBattle = button(content, '进入战斗', 640, 76, 0, y, () => {
                this.params.audio.sfx('click');
                this.params.nav.openBattle({ settlementKey: expedition.pendingSettlementKey!, nodeLabel: map.name });
            }, Palette.accent, 32);
            this.skinNode(enterBattle, 'btn-primary');
            y -= 110;
        } else if (expedition.pendingEventId) {
            // 事件待处理
            const event = config.events.find((e) => e.id === expedition.pendingEventId)!;
            label(content, event.title, 30, Palette.gold, 0, y);
            y -= 60;
            label(content, event.text, 24, Palette.text, 0, y);
            y -= 80;
            for (const option of event.options) {
                const cost = Object.entries(option.cost).map(([k, v]) => `${kName(k)} ${v}`).join('  ');
                const reward = Object.entries(option.reward).map(([k, v]) => `${kName(k)} +${v}`).join('  ');
                const optionRow = rect(content, 690, 88, Palette.panel, 0, y);
                this.skinNode(optionRow, 'panel-main');
                label(content, `${option.label}${cost ? `（${cost}）` : ''}`, 26, Palette.text, -280, y + 14);
                label(content, reward ? `奖励：${reward}${option.exp ? ` · 经验 ${option.exp}` : ''}` : '', 22, Palette.dim, -280, y - 16);
                const pick = button(content, '选择', 120, 52, 250, y, () => {
                    const r = session.chooseEventOption(option.id);
                    this.params.audio.sfx(r.ok ? 'click' : 'click');
                    if (!r.ok) { this.failToast(r, '选项'); }
                    this.render();
                }, Palette.accent, 26);
                this.skinNode(pick, 'btn-primary');
                y -= 100;
            }
            y -= 10;
        } else {
            // 待前进
            const next = map.nodes[expedition.nextNodeIndex];
            if (!next) {
                label(content, '本图已通关，返回城池或再战一次。', 26, Palette.text, 0, y);
            } else {
                const what = next.kind === 'boss' ? `Boss 战：${config.enemies.find((e) => e.id === map.bossEnemyId)?.name ?? ''}`
                    : next.kind === 'elite' ? '精英战斗'
                        : next.kind === 'event' ? '随机事件'
                            : next.kind === 'chest' ? '宝箱' : '战斗';
                label(content, `下一节点：${what}`, 28, Palette.text, 0, y);
                label(content, `消耗粮草 ${map.foodCost}（现有 ${session.state.resources.food}）`, 24, session.state.resources.food >= map.foodCost ? Palette.dim : Palette.accent, 0, y - 40);
                y -= 110;
                const forward = button(content, '前进', 640, 76, 0, y, () => {
                    const r = session.advanceNode();
                    this.params.audio.sfx('click');
                    if (r.ok) {
                        if (r.value.settlementKey) {
                            this.params.nav.openBattle({ settlementKey: r.value.settlementKey, nodeLabel: map.name });
                            return;
                        }
                    } else {
                        this.failToast(r, '前进');
                    }
                    this.render();
                }, Palette.accent, 32);
                this.skinNode(forward, 'btn-primary');
                y -= 110;
            }
        }

        // 撤退
        const retreat = button(content, '撤退回城（保留已入仓奖励）', 640, 60, 0, -430, () => {
            const r = session.retreat();
            this.params.audio.sfx('click');
            if (!r.ok) { this.failToast(r, '撤退'); }
            this.render();
        }, Palette.panelLight, 26);
        this.skinNode(retreat, 'btn-normal');
    }
}

function lockText(unlock: { bossMapId?: string; buildingId?: string; buildingLevel?: number }): string {
    const parts: string[] = [];
    if (unlock.bossMapId) parts.push('前置通关');
    if (unlock.buildingId) parts.push(`${({ manor: '庄园', tavern: '酒馆', workshop: '工坊', warehouse: '仓库' } as Record<string, string>)[unlock.buildingId] ?? unlock.buildingId} Lv${unlock.buildingLevel ?? 1}`);
    return `未解锁：${parts.join(' + ')}`;
}

function nodeLabel(enemyIds: string[], config: import('../domain').DomainConfig): string {
    return enemyIds.map((id) => config.enemies.find((e) => e.id === id)?.name ?? id).join('、');
}

function kName(id: string): string {
    return ({ silver: '银两', food: '粮草', wood: '木材', iron: '精铁', blueprint: '蓝图' } as Record<string, string>)[id] ?? id;
}
