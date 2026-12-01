import type { ResourceBag, ResourceId } from './config';

export const RESOURCE_KEYS: ResourceId[] = ['silver', 'food', 'wood', 'iron', 'blueprint', 'herb'];

export function clone<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
}

export function freeze<T>(value: T): Readonly<T> {
    if (value && typeof value === 'object') {
        for (const key of Object.keys(value as Record<string, unknown>)) {
            const child = (value as Record<string, unknown>)[key];
            if (child && typeof child === 'object') freeze(child);
        }
        Object.freeze(value);
    }
    return value;
}

/** FNV-1a：只用于本地可复现，不承担安全或反作弊。 */
export function hash32(text: string): number {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

export function emptyBag(): ResourceBag {
    return {};
}

export function missingOf(resources: Record<ResourceId, number>, cost: ResourceBag): Record<string, number> {
    const missing: Record<string, number> = {};
    for (const key of RESOURCE_KEYS) {
        const needed = cost[key] || 0;
        if (resources[key] < needed) missing[key] = needed - resources[key];
    }
    return missing;
}

export function hasMissing(missing: Record<string, number>): boolean {
    return Object.keys(missing).length > 0;
}

export function spend(resources: Record<ResourceId, number>, cost: ResourceBag): void {
    for (const key of RESOURCE_KEYS) resources[key] -= cost[key] || 0;
}

export function grant(resources: Record<ResourceId, number>, reward: ResourceBag, capacities: Record<ResourceId, number>): ResourceBag {
    const actual: ResourceBag = {};
    for (const key of RESOURCE_KEYS) {
        const requested = reward[key] || 0;
        const before = resources[key];
        resources[key] = Math.min(capacities[key], before + requested);
        actual[key] = resources[key] - before;
    }
    return actual;
}

export function multiplyBag(base: ResourceBag, factor: number): ResourceBag {
    const out: ResourceBag = {};
    for (const key of RESOURCE_KEYS) {
        if (base[key]) out[key] = (base[key] || 0) * factor;
    }
    return out;
}

export function addUnique(target: string[], values: readonly string[]): void {
    for (const value of values) if (target.indexOf(value) < 0) target.push(value);
}

export function byId<T extends { id: string }>(rows: readonly T[], id: string): T | undefined {
    return rows.find((row) => row.id === id);
}
