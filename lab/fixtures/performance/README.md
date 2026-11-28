# 客户端性能数据

Claude / B4 战斗表现层产出后，把 12 单位战斗实测数据放到本目录的 `client-perf.json`。

格式参考 `lab/runners/performance/template-client-perf.json`：

```json
{
  "source": "Claude / B4",
  "scene": "12 单位多回合战斗",
  "mode": "color-block",
  "capturedAt": "2026-11-28T00:00:00+08:00",
  "fps": 60,
  "p95FrameMs": 16.7,
  "drawCalls": 48,
  "jsHeapMb": 64
}
```

性能 Runner 只读该文件，不生成、不伪造数据。未到位时报告 verdict=NO_DATA。
