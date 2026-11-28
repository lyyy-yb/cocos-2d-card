import { _decorator, Component, director, Node } from 'cc';
import { percentile, PerfSampleResult } from './PerfMath';

/**
 * B4 战斗表现层采样器（一次性、只读、不参与任何战斗逻辑）。
 *
 * <p>原生 stats 面板在本构建不可用，且 Director 不派发 AFTER_UPDATE，故用隐藏节点
 * Component.update() 数帧；drawCalls 读 `director.root.device.numDrawCalls`；jsHeap 读
 * `performance.memory`（原生无此 API 则 null，不伪造）。结果打到 console（logcat 可抓），
 * 由 B4 报告落到 lab/fixtures/performance/client-perf.json。
 */

const { ccclass } = _decorator;

@ccclass('__PerfFrameProbe__')
class PerfFrameProbe extends Component {
    onFrame: (() => void) | null = null;

    protected update(): void {
        this.onFrame?.();
    }
}

function readDrawCalls(): number | null {
    try {
        const root = (director as unknown as { root?: { device?: { numDrawCalls?: number } } }).root;
        const n = root?.device?.numDrawCalls;
        return typeof n === 'number' ? n : null;
    } catch {
        return null;
    }
}

function readHeapMb(): number | null {
    try {
        const mem = (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory;
        const bytes = mem?.usedJSHeapSize;
        return typeof bytes === 'number' ? Math.round(bytes / 1048576) : null;
    } catch {
        return null;
    }
}

export function samplePerf(source: string, scene: string, mode: string, durationSec = 15): Promise<PerfSampleResult> {
    return new Promise((resolve) => {
        const sceneNode = director.getScene();
        const frameIntervals: number[] = [];
        let last = performance.now();
        let drawMax = 0;
        let drawSamples = 0;
        let heapMax: number | null = null;

        const probeNode = sceneNode ? new Node('__perf_probe__') : null;
        let probe: PerfFrameProbe | null = null;
        if (probeNode && sceneNode) {
            probe = probeNode.addComponent(PerfFrameProbe);
            probe.onFrame = () => {
                const now = performance.now();
                const dt = now - last;
                last = now;
                if (dt > 0 && dt < 1000) {
                    frameIntervals.push(dt);
                }
            };
            sceneNode.addChild(probeNode);
        }

        const timer = setInterval(() => {
            const d = readDrawCalls();
            if (d != null) {
                drawMax = Math.max(drawMax, d);
                drawSamples += 1;
            }
            const h = readHeapMb();
            if (h != null) {
                heapMax = Math.max(heapMax ?? 0, h);
            }
        }, 500);

        setTimeout(() => {
            clearInterval(timer);
            probeNode?.destroy();
            const total = frameIntervals.length;
            const durationMs = frameIntervals.reduce((a, b) => a + b, 0);
            const result: PerfSampleResult = {
                source,
                scene,
                mode,
                capturedAt: new Date().toISOString(),
                fps: durationMs > 0 ? Math.round((total / durationMs) * 1000) : 0,
                p95FrameMs: Number(percentile(frameIntervals, 0.95).toFixed(1)),
                drawCalls: drawSamples > 0 ? drawMax : (null as unknown as number),
                jsHeapMb: heapMax,
                frames: total,
                note: '模拟器 sg_test(AVD, Android 14) 实测；drawCalls 为采样期单帧最大值；jsHeap 原生不可读时为 null。',
            };
            resolve(result);
        }, durationSec * 1000);
    });
}
