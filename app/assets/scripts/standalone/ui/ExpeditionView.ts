import { Label, Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, label, make, Palette, rect } from '../../ui/Ui';

/**
 * 探索页（full 层）：地图选择 + 真正的 9×12 网格远征。
 *
 * <p>网格远征的全部移动都走 session.moveTo(x,y)：路径按已可见格 BFS，途中遇战斗/事件就地停下。
 * 战斗未结算时进战斗页，事件就地选项；扎营、回城卷轴、丢弃各有一个入口。
 * 线性远征（旧档 / 测试夹具）仍保留节点流渲染，避免旧档一升级就玩不了。
 */
export class ExpeditionView extends SgPage {
    private notice = '';

    protected render(): void {
        const content = this.beginRender('探索', 'bg-citygate');
        const { session } = this.params;
        const state = session.state;

        if (state.expedition) {
            if (state.expedition.mode === 'grid') {
                this.renderGrid(content);
            } else {
                this.renderLinearRun(content, state.expedition.mapId);
            }
            return;
        }

        this.notice = '';
        label(content, '选择地图', 28, Palette.dim, 0, PAGE_TOP);
        const tactics = button(content, '战前战术', 170, 52, 250, PAGE_TOP, () => {
            this.params.audio.sfx('click');
            this.params.nav.openTactics();
        }, Palette.panelLight, 24);
        this.skinNode(tactics, 'btn-normal');
        let y = PAGE_TOP - 60;
        for (const map of [...this.params.config.maps].sort((a, b) => a.order - b.order)) {
            const mapState = state.maps[map.id];
            const card = make(`map:${map.id}`, content, 690, 150, 0, y);
            rect(card, 690, 150, mapState.unlocked ? Palette.panel : Palette.bg);
            if (mapState.unlocked) this.skinNode(card, 'panel-main');
            const bossRow = this.params.config.enemies.find((e) => e.id === map.bossEnemyId);
            label(card, map.name, 30, mapState.unlocked ? Palette.gold : Palette.dim, -80, 40);
            label(card, mapState.unlocked
                ? `推荐战力 ${map.recommendedPower} · 食物 ${map.foodCost}`
                : lockText(map.unlock), 22, Palette.dim, -80, 2);
            label(card, mapState.firstCleared
                ? `已首通 · ${bossRow?.name ?? ''} 最高分 ${mapState.bestScore}`
                : `Boss：${bossRow?.name ?? ''}`, 22, mapState.firstCleared ? Palette.heal : Palette.text, -80, -36);
            if (mapState.unlocked) {
                const go = button(card, mapState.firstCleared ? '再战' : '出征', 150, 60, 250, 0, () => {
                    const r = session.startExpedition(map.id);
                    this.params.audio.sfx(r.ok ? 'victory' : 'click');
                    if (!r.ok) this.failToast(r, '出征');
                    this.render();
                }, Palette.accent, 28);
                this.skinNode(go, mapState.firstCleared ? 'btn-normal' : 'btn-primary');
            }
            y -= 170;
        }
        label(content, '出征把食物换成粮草；撤退保留已入仓奖励，未完成的战斗不结算。', 21, Palette.dim, 0, y - 10);
    }

    /** 网格远征整页：状态条 + 9×12 格子 + 待办面板 + 操作按钮。 */
    private renderGrid(content: Node): void {
        const { session, config } = this.params;
        const view = session.gridView();
        if (!view) {
            this.renderLinearRun(content, session.state.expedition!.mapId);
            return;
        }
        const expedition = session.state.expedition!;
        const map = config.maps.find((m) => m.id === expedition.mapId)!;
        const boss = map.grid!.cells.find((c) => c.type === 'boss')!;
        const party = session.state.formation.filter((u): u is string => u !== null)
            .map((uid) => config.heroes.find((h) => h.id === session.state.heroes[uid].heroId)?.name ?? uid)
            .join(' · ');

        label(content, `${map.name} · 网格远征`, 30, Palette.gold, -180, PAGE_TOP);
        label(content, `队伍：${party}`, 18, Palette.dim, 200, PAGE_TOP - 10);
        const rationText = `粮草 ${view.rations}${view.stepsAfterEmpty ? `（断粮 ${view.stepsAfterEmpty}/${config.balance.rationGraceSteps}）` : ''}`;
        label(content, rationText, 22, view.rations === 0 ? Palette.hpEnemy : Palette.text, 200, PAGE_TOP - 42);
        label(content, `负重 ${view.load}/${view.capacity} · 扎营 ${view.camps}/${view.maxCamps}`,
            19, Palette.dim, 200, PAGE_TOP - 74);
        label(content, `草药 ${session.state.resources.herb ?? 0} · 携带 ${bagText(view.carried)}`,
            18, Palette.gold, 200, PAGE_TOP - 106);
        label(content, `已入仓：${bagText(view.secured)}`, 18, Palette.heal, 200, PAGE_TOP - 138);
        label(content, `Boss ${boss.x},${boss.y} · 位置 ${view.pos.x},${view.pos.y}`, 18, Palette.dim, 200, PAGE_TOP - 170);
        if (this.notice) {
            label(content, this.notice, 20, Palette.hpEnemy, 200, PAGE_TOP - 202);
        }

        const visible = new Set(view.visible);
        const visited = new Set(view.visited);
        const byPos = new Map(view.cells.map((c) => [`${c.x},${c.y}`, c]));
        const taken = new Set(expedition.takenCells || []);
        const cleared = new Set(expedition.clearedCells || []);
        const pendingBattle = !!expedition.pendingSettlementKey;
        const pendingEvent = !!expedition.pendingEventId;
        const cellSize = 42;
        const gridX = -220;
        const gridY = 120;

        for (let y = 0; y < map.grid!.height; y += 1) {
            for (let x = 0; x < map.grid!.width; x += 1) {
                const key = `${x},${y}`;
                const cx = gridX + x * cellSize;
                const cy = gridY - y * cellSize;
                const isCurrent = view.pos.x === x && view.pos.y === y;
                const isVisible = visible.has(key);
                const cell = byPos.get(key);
                // 未探索格一律迷雾；已探索走过但当前看不见的格保留暗底，方便玩家记住路线。
                const color = isCurrent ? Palette.gold : !isVisible ? Palette.bg
                    : visited.has(key) ? Palette.panelLight : Palette.panel;
                const node = rect(content, cellSize - 3, cellSize - 3, color, cx, cy, `cell:${key}`);
                // 未探索格保持深色迷雾；已探索格只放一个 30px 小图标，留出字号与色块边界。
                if (isVisible && cell && cell.type !== 'entry') {
                    const icon = gridIconOf(cell.type, taken.has(key), cleared.has(key));
                    const art = make('icon', node, 26, 26, 0, 5);
                    this.skinGridIcon(art, icon);
                }
                if (isVisible && cell) {
                    label(node, cellGlyph(cell.type), 18, Palette.text, 0, 0);
                }
                if (!isVisible || pendingBattle || pendingEvent) continue;
                node.on(Node.EventType.TOUCH_END, (e) => {
                    e.propagationStopped = true;
                    const result = session.moveTo(x, y);
                    this.params.audio.sfx(result.ok ? 'click' : 'click');
                    if (!result.ok) {
                        this.notice = result.message;
                    } else {
                        this.notice = '';
                        if (result.value.settlementKey) {
                            this.params.nav.openBattle({
                                settlementKey: result.value.settlementKey,
                                nodeLabel: `${map.name} ${x},${y}`,
                            });
                            return;
                        }
                    }
                    this.render();
                });
            }
        }

        const panel = rect(content, 360, 250, Palette.panel, 220, 30, 'pending');
        this.skinNode(panel, 'panel-main');
        if (pendingBattle) {
            const cellKey = expedition.pendingGridCell;
            const cell = cellKey ? byPos.get(cellKey) : undefined;
            label(panel, cell ? `遭遇：${cellName(cell.type)}` : '遭遇：战斗', 26, Palette.gold, 0, 88);
            label(panel, '打赢才能继续前进', 21, Palette.dim, 0, 54);
            const enter = button(panel, '进入战斗', 320, 62, 0, 0, () => {
                this.params.audio.sfx('click');
                this.params.nav.openBattle({ settlementKey: expedition.pendingSettlementKey!, nodeLabel: map.name });
            }, Palette.accent, 28);
            this.skinNode(enter, 'btn-primary');
        } else if (pendingEvent) {
            const event = config.events.find((e) => e.id === expedition.pendingEventId)!;
            label(panel, event.title, 26, Palette.gold, 0, 96);
            let y = 62;
            for (const option of event.options) {
                const cost = bagText(option.cost as Record<string, number>);
                const reward = bagText(option.reward as Record<string, number>);
                const row = button(panel, `${option.label}${cost ? ` (${cost})` : ''}${reward ? ` → ${reward}` : ''}`,
                    320, 40, 0, y, () => {
                        const r = session.chooseEventOption(option.id);
                        this.params.audio.sfx(r.ok ? 'material' : 'click');
                        if (!r.ok) this.notice = r.message;
                        this.render();
                    }, Palette.panelLight, 18);
                this.skinNode(row, 'btn-normal');
                y -= 48;
            }
        } else {
            label(panel, '点亮格可直接走过去', 23, Palette.gold, 0, 88);
            label(panel, '一次点多格；遇战斗或事件会停下。', 16, Palette.dim, 0, 55);
            label(panel, '采集先进携带；卷轴入仓，丢弃腾负重。', 16, Palette.dim, 0, 28);
            label(panel, '扎营把食材做成粮草；断粮会强制回城。', 16, Palette.dim, 0, 1);
        }

        // 操作按钮：战斗/事件未决时不给移动以外的命令，避免绕过 pending 语义。
        const canAct = !pendingBattle && !pendingEvent;
        const camp = button(content, '扎营', 200, 52, -250, -360, () => {
            const r = session.camp();
            this.params.audio.sfx(r.ok ? 'material' : 'click');
            this.notice = r.ok ? '' : r.message;
            this.render();
        }, canAct ? Palette.panelLight : Palette.bg, 24);
        this.skinNode(camp, 'btn-normal');
        const scroll = button(content, '回城卷轴', 200, 52, -30, -360, () => {
            const r = session.useScroll();
            this.params.audio.sfx(r.ok ? 'victory' : 'click');
            this.notice = r.ok ? '' : r.message;
            this.render();
        }, canAct ? Palette.panelLight : Palette.bg, 24);
        this.skinNode(scroll, 'btn-normal');
        const retreatBtn = button(content, '撤退回城', 200, 52, 190, -360, () => {
            const r = session.retreat();
            this.params.audio.sfx(r.ok ? 'click' : 'click');
            this.notice = r.ok ? '' : r.message;
            this.render();
        }, Palette.accent, 24);
        this.skinNode(retreatBtn, 'btn-primary');

        // 携带物：每条一行，右侧「丢弃」腾负重。食材不能手动丢——它是扎营的唯一补给。
        let dy = -434;
        label(content, '携带物（点丢弃腾出负重）', 20, Palette.dim, -220, dy);
        dy -= 40;
        const carried = Object.entries(view.carried).filter(([, amount]) => (amount || 0) > 0);
        if (carried.length === 0) {
            label(content, '空', 20, Palette.dim, -220, dy);
        }
        for (const [key, amount] of carried) {
            label(content, `${kName(key)} ${amount}`, 20, Palette.text, -220, dy);
            if (key !== 'ingredient') {
                const drop = button(content, '丢弃', 92, 36, 250, dy, () => {
                    const r = session.dropItem(key, 1);
                    this.params.audio.sfx(r.ok ? 'click' : 'click');
                    this.notice = r.ok ? '' : r.message;
                    this.render();
                }, Palette.panelLight, 18);
                this.skinNode(drop, 'btn-normal');
            }
            dy -= 44;
        }
    }

    /** 旧线性远征（旧档 / 测试夹具）保持可玩；新出征一律网格。 */
    private renderLinearRun(content: Node, mapId: string): void {
        const { session, config } = this.params;
        const expedition = session.state.expedition!;
        const map = config.maps.find((m) => m.id === mapId)!;
        let y = PAGE_TOP;
        label(content, `${map.name} · 旧式节点探索`, 30, Palette.gold, 0, y);
        y -= 60;

        if (expedition.pendingSettlementKey) {
            const node = map.nodes.find((n) => n.id === expedition.pendingNodeId)!;
            label(content, node ? nodeLabel(node.enemyIds, config) : '战斗', 26, Palette.text, 0, y);
            y -= 70;
            const enterBattle = button(content, '进入战斗', 640, 76, 0, y, () => {
                this.params.audio.sfx('click');
                this.params.nav.openBattle({ settlementKey: expedition.pendingSettlementKey!, nodeLabel: map.name });
            }, Palette.accent, 32);
            this.skinNode(enterBattle, 'btn-primary');
        } else if (expedition.pendingEventId) {
            const event = config.events.find((e) => e.id === expedition.pendingEventId)!;
            label(content, event.title, 30, Palette.gold, 0, y);
            y -= 60;
            label(content, event.text, 24, Palette.text, 0, y);
            y -= 80;
            for (const option of event.options) {
                const optionRow = rect(content, 690, 88, Palette.panel, 0, y);
                this.skinNode(optionRow, 'panel-main');
                label(content, option.label, 26, Palette.text, -280, y + 14);
                const pick = button(content, '选择', 120, 52, 250, y, () => {
                    const r = session.chooseEventOption(option.id);
                    this.failToast(r, '选项');
                    this.render();
                }, Palette.accent, 26);
                this.skinNode(pick, 'btn-primary');
                y -= 100;
            }
        } else {
            const next = map.nodes[expedition.nextNodeIndex];
            if (!next) {
                label(content, '本图已通关，返回城池或再战一次。', 26, Palette.text, 0, y);
            } else {
                label(content, `下一节点 ${expedition.nextNodeIndex + 1}/${map.nodes.length}`, 28, Palette.text, 0, y);
                const forward = button(content, '前进', 640, 76, 0, y - 100, () => {
                    const r = session.advanceNode();
                    this.params.audio.sfx('click');
                    if (r.ok && r.value.settlementKey) {
                        this.params.nav.openBattle({ settlementKey: r.value.settlementKey, nodeLabel: map.name });
                        return;
                    }
                    this.failToast(r, '前进');
                    this.render();
                }, Palette.accent, 32);
                this.skinNode(forward, 'btn-primary');
            }
        }
        const retreat = button(content, '撤退回城', 640, 60, 0, -430, () => {
            const r = session.retreat();
            this.failToast(r, '撤退');
            this.render();
        }, Palette.panelLight, 26);
        this.skinNode(retreat, 'btn-normal');
    }
}

/** 某个格子适合的图标名（缺失时 Skin 保留色块与字符）。 */
function gridIconOf(type: string, taken: boolean, cleared: boolean): string {
    if (taken && ['chest', 'mine', 'herb', 'forage', 'hidden'].indexOf(type) >= 0) return 'sgcity-grid-chest';
    if (cleared && ['battle', 'elite', 'boss'].indexOf(type) >= 0) return 'sgcity-grid-entry';
    const names: Record<string, string> = {
        battle: 'sgcity-grid-battle', elite: 'sgcity-grid-elite', boss: 'sgcity-grid-boss',
        event: 'sgcity-grid-event', chest: 'sgcity-grid-chest', mine: 'sgcity-grid-mine',
        herb: 'sgcity-grid-herb', forage: 'sgcity-grid-forage', hidden: 'sgcity-grid-chest',
        entry: 'sgcity-grid-entry', gate: 'sgcity-grid-entry', quest: 'sgcity-grid-event',
    };
    return names[type] ?? 'sgcity-fog';
}

/** 格子中心的一字标记：图标加载失败也能读出这是什么格。 */
function cellGlyph(type: string): string {
    const glyphs: Record<string, string> = {
        battle: '战', elite: '精', boss: '王', event: '?', chest: '宝', mine: '矿',
        herb: '药', forage: '食', hidden: '?', entry: '入', gate: '关', quest: '任',
    };
    return glyphs[type] ?? '·';
}

function cellName(type: string): string {
    const names: Record<string, string> = {
        battle: '战斗', elite: '精英', boss: 'Boss', event: '事件', chest: '宝箱',
        mine: '矿点', herb: '草药', forage: '食材', hidden: '隐藏', entry: '入口',
        gate: '门槛', quest: '任务',
    };
    return names[type] ?? '空地';
}

/** 资源包显示：只列正数，给按钮与状态行共用。 */
function bagText(bag: Record<string, number | undefined>): string {
    const parts = Object.entries(bag).filter(([, amount]) => (amount || 0) > 0)
        .map(([key, amount]) => `${kName(key)} ${amount}`);
    return parts.length > 0 ? parts.join(' ') : '无';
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
    return ({ silver: '银两', food: '食物', wood: '木材', iron: '精铁', blueprint: '蓝图',
        herb: '草药', ingredient: '食材' } as Record<string, string>)[id] ?? id;
}
