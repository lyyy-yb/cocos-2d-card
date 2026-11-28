# 发布演练证据包 v1

> Owner：WorkBuddy（2c-lab-v2）｜ 生成日期：2026-11-28

## 1. 证据包内容

| 文件 | 内容 |
|---|---|
| `cdn-hotupdate-e2e.json` | 真实 CDN（`http://8.145.55.171:8090`）热更 E2E 测试原始结果（Vitest JSON reporter） |
| `cdn-hotupdate-manifest.json` | 实测时拉取到的远端 manifest 快照（version / files / totalSize） |
| `lab/reports/latest/release-snapshot.json` | release runner 的质量快照：版本、门禁状态、热更分类演练、回滚步骤 |
| `lab/reports/latest/all.json` | 六个 runner 的一次全量复跑结果 |

## 2. 复现命令

```bash
# CDN 真实 E2E（需要网络与服务器可达）
cd app && CDN_E2E=1 npx vitest run tests/hotupdater-cdn.e2e.test.ts \
  --reporter=json --outputFile=/tmp/hot-e2e.json

# 发布演练（无需网络，消费已归档的 E2E 结果）
cd .. && node lab/runners/release/release-runner.cjs
```

## 3. 边界说明

- E2E 验证的是 **HotUpdater 的 manifest 拉取/diff/幂等/篡改检测** 与 **bundle 分类规则**，
  不验证 Cocos web-mobile / Android 真机上的实际资源替换（真机项后置，由用户设备配合）。
- CDN 的正式写入（改 ui bundle → `gen-hotupdate-manifest` → 上传）由 Claude W2 负责；
  本证据包是实验室侧对**已发布 manifest** 的独立验收。
- 客户端 12 单位 60FPS 性能数据仍为 `NO_DATA`，等 Claude B4 采样回传。
