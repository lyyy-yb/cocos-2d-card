/**
 * 存档信封（引擎的私有格式）：
 *   { "saveVersion": 5, "state": { ... } }
 * 版本号放在信封里，不依赖状态内部有没有版本号；状态内部若带版本号，由迁移函数负责同步。
 * 当前版本号以 domain/schema.ts 的 SAVE_VERSION 为准，这里只描述信封形状。
 *
 * 存档描述 {@link SaveSchema} 的定义在接缝文件 contract/persistence.ts（领域线只依赖 contract），
 * 这里原样转出，调用方仍然从 save/ 这一处拿全。
 */
import type { SaveSchema } from '../contract/persistence';

export type { SaveSchema };

/** 存档信封。版本号在信封上，状态在信封里。 */
export interface SaveEnvelope<S> {
    saveVersion: number;
    state: S;
    meta?: { exportedAt?: number; checksum?: string };
}

/** 与 exportEnvelope 同一算法：对 {saveVersion,state} 的序列化体做 FNV-1a 32 位。 */
export function envelopeChecksum(parsed: unknown): string | null {
    if (!isEnvelope(parsed)) return null;
    const env = parsed as SaveEnvelope<unknown>;
    if (env.meta && typeof env.meta.checksum === 'string') {
        const body = JSON.stringify({ saveVersion: env.saveVersion, state: env.state });
        let hash = 2166136261;
        for (let i = 0; i < body.length; i += 1) {
            hash ^= body.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        return (hash >>> 0).toString(16);
    }
    return null;
}

export function isEnvelope(raw: unknown): raw is SaveEnvelope<unknown> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return false;
    }
    const obj = raw as Record<string, unknown>;
    return typeof obj.saveVersion === 'number' && Number.isInteger(obj.saveVersion) && 'state' in obj;
}
