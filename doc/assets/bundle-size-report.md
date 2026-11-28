# bundle 体积报告

> 由 tools/asset-pipeline/size-report.cjs 生成，勿手工编辑。
> 生成时间：2026-11-28T01:54:30.553Z

## 总体

| 项 | 值 |
|---|---|
| 资产槽位总数 | 250 |
| 其中占位图 | 250 |
| 正式美术 | 0 |
| 缺失资源 | 0 |
| 资源总体积 | 191.5KB |

## 分 bundle

| bundle | 文件数 | 体积 | 预算 | 占用 |
|---|---|---|---|---|
| role | 99 | 81.5KB | 8.00MB | 1% |
| skill | 156 | 110.0KB | 8.00MB | 1.34% |

## 各 bundle 最大的 10 个文件

### role

| 文件 | 体积 |
|---|---|
| role/_fallback/card.png | 2.0KB |
| role/_fallback/battle.png | 1.7KB |
| role/80012/card.png | 1.3KB |
| role/10004/card.png | 1.3KB |
| role/80018/card.png | 1.2KB |
| role/80010/card.png | 1.2KB |
| role/80002/card.png | 1.2KB |
| role/10009/card.png | 1.2KB |
| role/80007/card.png | 1.2KB |
| role/10007/card.png | 1.2KB |

### skill

| 文件 | 体积 |
|---|---|
| skill/_fallback/effect.png | 2.1KB |
| skill/20204/effect.png | 1.1KB |
| skill/20143/effect.png | 1.1KB |
| skill/20173/effect.png | 1.1KB |
| skill/20123/effect.png | 1.1KB |
| skill/21014/effect.png | 1.1KB |
| skill/20113/effect.png | 1.1KB |
| skill/20133/effect.png | 1.1KB |
| skill/20162/effect.png | 1.1KB |
| skill/20142/effect.png | 1.1KB |

## 缺失清单

无缺失。

## 版权声明

当前全部资源均为**代码生成的灰模占位图**（几何图形 + 数字 ID），
不含任何外部素材、竞品 APK 提取图或网络下载图。
正式美术替换后，重跑 `build-manifest.cjs` 会把对应条目的
`placeholder` 置为 `false`、`source` 置为 `art`。
