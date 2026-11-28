# bundle 体积报告

> 由 tools/asset-pipeline/size-report.cjs 生成，勿手工编辑。

## 总体

| 项 | 值 |
|---|---|
| 资产槽位总数 | 250 |
| 其中占位图 | 0 |
| 正式美术 | 250 |
| 缺失资源 | 0 |
| 资源总体积 | 11.49MB |

## 分 bundle

| bundle | 文件数 | 体积 | 预算 | 占用 |
|---|---|---|---|---|
| role | 99 | 6.26MB | 8.00MB | 78.31% |
| skill | 156 | 5.23MB | 8.00MB | 65.33% |

## 各 bundle 最大的 10 个文件

### role

| 文件 | 体积 |
|---|---|
| role/10001/battle.png | 105.0KB |
| role/10002/battle.png | 103.7KB |
| role/90001/battle.png | 102.5KB |
| role/80012/battle.png | 101.1KB |
| role/80006/battle.png | 100.1KB |
| role/80018/battle.png | 99.1KB |
| role/80008/battle.png | 99.1KB |
| role/10008/battle.png | 98.3KB |
| role/80010/battle.png | 97.8KB |
| role/80007/battle.png | 97.6KB |

### skill

| 文件 | 体积 |
|---|---|
| skill/20133/effect.png | 76.3KB |
| skill/20173/effect.png | 66.2KB |
| skill/20112/effect.png | 65.2KB |
| skill/21026/effect.png | 64.6KB |
| skill/21017/effect.png | 64.4KB |
| skill/20003/effect.png | 64.2KB |
| skill/21002/effect.png | 63.2KB |
| skill/20004/effect.png | 63.2KB |
| skill/20183/effect.png | 63.2KB |
| skill/20181/effect.png | 62.3KB |

## 缺失清单

无缺失。

## 版权声明

当前全部资源均为**代码生成的灰模占位图**（几何图形 + 数字 ID），
不含任何外部素材、竞品 APK 提取图或网络下载图。
正式美术替换后，重跑 `build-manifest.cjs` 会把对应条目的
`placeholder` 置为 `false`、`source` 置为 `art`。
