import { describe, expect, it } from 'vitest';
import { asManifest, roleAsset, skillAsset, toBundleLoadPath } from '../assets/scripts/core/AssetPaths';

const manifest = {
    version: '0.20.0-assets',
    roles: {
        '10001': { icon: 'role/10001/icon.png', placeholder: true, source: 'procedural' },
    },
    skills: {
        '20001': { icon: 'skill/20001/icon.png', effect: 'skill/20001/effect.png' },
    },
};

describe('资产路径解析（1b-4）', () => {
    it('manifest 路径剥掉 bundle 前缀与扩展名', () => {
        expect(toBundleLoadPath('role/10001/icon.png', 'role')).toBe('10001/icon');
        expect(toBundleLoadPath('role/H126/icon.webp', 'role')).toBe('H126/icon');
        expect(toBundleLoadPath('skill/20001/effect.png', 'skill')).toBe('20001/effect');
    });

    it('马休优先使用包内的武将 ID 头像', () => {
        const roleManifest = { roles: {
            '126': { icon: 'role/126/icon.webp' },
            H126: { icon: 'role/H126/icon.webp' },
        } };
        expect(roleAsset(roleManifest, 126, 'icon', 'H126').path).toBe('H126/icon');
    });

    it('清单条目优先生效并透出 placeholder 标记', () => {
        const r = roleAsset(manifest as never, 10001, 'icon');
        expect(r.path).toBe('10001/icon');
        expect(r.fallbackPath).toBe('_fallback/icon');
        expect(r.placeholder).toBe(true);
    });

    it('无清单时按约定路径构造', () => {
        const r = roleAsset(null, 10002, 'battle');
        expect(r.path).toBe('10002/battle');
        expect(r.fallbackPath).toBe('_fallback/battle');
        expect(r.placeholder).toBe(false);
    });

    it('清单里没有该 ID 也按约定回退', () => {
        const r = skillAsset(manifest as never, 99999, 'effect');
        expect(r.path).toBe('99999/effect');
        expect(r.fallbackPath).toBe('_fallback/effect');
    });

    it('asManifest 拒绝脏数据', () => {
        expect(asManifest(null)).toBeNull();
        expect(asManifest('x')).toBeNull();
        expect(asManifest({ roles: {} })).not.toBeNull();
        expect(asManifest({ roles: 'nope' })).toBeNull();
    });
});
