/**
 * 引导步骤必须真的挂得出来（回归防护）。
 *
 * <p>引导条由页面基类挂出，而它依赖标准骨架（beginRender / beginInkRender ——
 * 两者都建同一套骨架）。没走标准骨架的页面（城池页自己搭骨架、战斗页不是 SgPage）
 * 挂不出引导条——写在那里的引导步骤就永远不显示。「试炼塔已开放」那条以前就挂在城池页上，一直没出现过。
 *
 * <p>这条门禁扫源码算出「哪些路由能挂引导条」，再逐个核对引导步骤的路由；
 * 战斗页用自己的上下文教学（教学暂停 + 提示 + 跳过按钮），单列豁免并写明原因。
 */
import { readFileSync } from 'fs';
import { join, resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { GUIDE_STEPS } from '../assets/scripts/standalone/domain/guide';

const UI_DIR = resolve(__dirname, '../assets/scripts/standalone/ui');
const APP_DIR = resolve(__dirname, '../assets/scripts/standalone/app');
const ROUTES_FILE = resolve(__dirname, '../assets/scripts/standalone/contract/routes.ts');

/** 这些路由用页面自己的上下文教学，不挂引导条。 */
const CONTEXT_TAUGHT: Record<string, string> = {
    battle: '战斗页用教学暂停 + 提示 + 「跳过蓄力教学」按钮就地教，不挂引导条',
};

/** ROUTE 常量表：常量名 → 路由值。 */
function routeValues(): Map<string, string> {
    const text = readFileSync(ROUTES_FILE, 'utf8');
    const out = new Map<string, string>();
    const re = /(\w+):\s*'([\w-]+)'/g;
    let m = re.exec(text);
    while (m) {
        out.set(m[1], m[2]);
        m = re.exec(text);
    }
    return out;
}

/** 扫源码：哪些路由的页面走了标准骨架（能挂引导条）。 */
function bannerCapableRoutes(): Set<string> {
    const app = readFileSync(join(APP_DIR, 'StandaloneApp.ts'), 'utf8');
    const routeByConst = routeValues();
    const out = new Set<string>();
    const re = /reg\(ROUTE\.(\w+),\s*(\w+)\)/g;
    let m = re.exec(app);
    while (m) {
        const route = routeByConst.get(m[1]);
        if (route) {
            const src = readFileSync(join(UI_DIR, `${m[2]}.ts`), 'utf8');
            // 暖墨主题页走 beginInkRender：同样建标准骨架，照样能挂引导条。
            if (src.includes('beginRender(') || src.includes('beginInkRender(')) {
                out.add(route);
            }
        }
        m = re.exec(app);
    }
    return out;
}

describe('引导 · 步骤必须挂得出来', () => {
    it('扫源码时能找到编排器的路由注册', () => {
        expect(bannerCapableRoutes().size).toBeGreaterThan(5);
    });

    it('每条引导步骤的路由都能显示引导条（或明确走上下文教学）', () => {
        const capable = bannerCapableRoutes();
        for (const step of Object.values(GUIDE_STEPS)) {
            if (CONTEXT_TAUGHT[step.route]) {
                continue;
            }
            expect(
                capable.has(step.route),
                `引导步骤 ${step.id} 的路由 ${step.route} 挂不出引导条（该页没走 beginRender/beginInkRender）`,
            ).toBe(true);
        }
    });
});
