import { weaponDisplay } from '../domain/weaponRules';
import type { Node } from 'cc';
import type { GameSession } from '../domain';
import { quickEquipPlan } from '../domain/quickEquip';
import { uiManager } from '../../ui/framework/UIManager';
import { confirmOverlay } from './components';

/** 单将和出征队共用同一预览，确认时再检查装备是否已变化。 */
export function showQuickEquip(root: Node, session: GameSession, refresh: () => void, uid?: string): void {
    const state = session.state;
    if (state.tower.pendingSettlementKey || state.expedition?.pendingSettlementKey) {
        uiManager.toast('请先完成当前战斗');
        return;
    }
    const plan = quickEquipPlan(state, session.config, uid);
    if (!plan.length) {
        uiManager.toast('没有可提升战力的闲置装备，可去工坊打造');
        return;
    }
    const detail: string[] = [];
    for (const id of Array.from(new Set(plan.map(p => p.heroUid)))) {
        const changes = plan.filter(p => p.heroUid === id);
        const name = session.getHeroDetail(id)?.name ?? '武将';
        const hero = session.config.heroes.find(h => h.id === state.heroes[id].heroId);
        const gear = changes.map(p => {
            const row = session.config.equipment.find(e => e.id === state.items[p.itemUid].blueprintId);
            return row && hero ? weaponDisplay(hero, row, state.heroes[id].slotLevels?.weapon) : row?.name;
        });
        const gain = changes.reduce((sum,p) => sum + p.gain, 0);
        const list = gear.slice(0,2).join('、') + (gear.length > 2 ? '等' + gear.length + '件' : '');
        detail.push(name + '  ·  ' + list + '  战力+' + gain);
    }
    confirmOverlay(root, {
        title:uid ? '一键装备' : '出征队 · 一键装备',
        message:'穿戴 ' + plan.length + ' 件闲置装备，替换下来的装备放回背包',
        detail, confirmText:'确认穿戴',
        onConfirm:() => {
            if (JSON.stringify(plan) !== JSON.stringify(quickEquipPlan(session.state, session.config, uid))) {
                uiManager.toast('装备或编队已变化，请重新查看');
                return;
            }
            const result = session.quickEquip(uid);
            uiManager.toast(result.ok ? '已穿戴 ' + result.value + ' 件装备' : result.message);
            refresh();
        },
    });
}
