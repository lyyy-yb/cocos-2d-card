/** B4 性能指标计算（纯逻辑，Node 可测；采集层见 PerfSampler.ts）。 */

export interface PerfSampleResult {
    source: string;
    scene: string;
    mode: string;
    capturedAt: string;
    fps: number;
    p95FrameMs: number;
    drawCalls: number;
    jsHeapMb: number | null;
    frames: number;
    note: string;
}

/** 上分位数（p=0.95 → P95）。 */
export function percentile(values: number[], p: number): number {
    if (values.length === 0) {
        return 0;
    }
    const a = [...values].sort((x, y) => x - y);
    return a[Math.min(a.length - 1, Math.floor(a.length * p))];
}
