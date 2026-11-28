# lab/reports/latest

本目录保存实验室最近一次运行结果（机器可读 JSON），覆盖写。

- `snapshot-check.json`：契约漂移检测（M0）；
- `checksum.json`：checksum runner（M2）；
- `negative.json`：负向篡改 runner（M2）；
- `parity.json`：REST/WS parity runner（M2）；
- `replay.json`：replay runner（M2）；
- `gateway-smoke.json`：Fake Gateway 冒烟（M1）；
- `performance.json`：性能采样（M3）；
- `release-snapshot.json`：发布候选质量快照（M3）。

归档副本写入 `lab/reports/history/<timestamp>/`。
