# bundle 体积报告

> 由 tools/asset-pipeline/size-report.cjs 生成，勿手工编辑。

## 总体

| 项 | 值 |
|---|---|
| 资产槽位总数 | 250 |
| 其中占位图 | 0 |
| 正式美术 | 250 |
| 缺失资源 | 0 |
| 资源总体积 | 12.24MB |

## 分 bundle

| bundle | 文件数 | 体积 | 预算 | 占用 |
|---|---|---|---|---|
| role | 99 | 6.65MB | 8.00MB | 83.12% |
| skill | 156 | 5.59MB | 8.00MB | 69.88% |

## 各 bundle 最大的 10 个文件

### role

| 文件 | 体积 |
|---|---|
| role/80014/battle.png | 115.3KB |
| role/10008/battle.png | 115.1KB |
| role/80016/battle.png | 111.1KB |
| role/10004/battle.png | 110.3KB |
| role/80003/battle.png | 110.2KB |
| role/10002/battle.png | 110.0KB |
| role/80013/battle.png | 109.1KB |
| role/80004/battle.png | 108.6KB |
| role/10003/battle.png | 107.9KB |
| role/80005/battle.png | 107.4KB |

### skill

| 文件 | 体积 |
|---|---|
| skill/20201/effect.png | 78.5KB |
| skill/21021/effect.png | 77.9KB |
| skill/20001/effect.png | 77.3KB |
| skill/20131/effect.png | 71.5KB |
| skill/20133/effect.png | 70.9KB |
| skill/20003/effect.png | 70.1KB |
| skill/21025/effect.png | 70.0KB |
| skill/21027/effect.png | 68.2KB |
| skill/21020/effect.png | 67.1KB |
| skill/21028/effect.png | 67.1KB |

## 缺失清单

无缺失。

## 版权声明

当前全部资源均为**代码生成的灰模占位图**（几何图形 + 数字 ID），
不含任何外部素材、竞品 APK 提取图或网络下载图。
正式美术替换后，重跑 `build-manifest.cjs` 会把对应条目的
`placeholder` 置为 `false`、`source` 置为 `art`。
