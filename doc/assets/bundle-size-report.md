# bundle 体积报告

> 由 tools/asset-pipeline/size-report.cjs 生成，勿手工编辑。

## 总体

| 项 | 值 |
|---|---|
| 资产槽位总数 | 250 |
| 其中占位图 | 250 |
| 正式美术 | 0 |
| 缺失资源 | 0 |
| 资源总体积 | 3.21MB |

## 分 bundle

| bundle | 文件数 | 体积 | 预算 | 占用 |
|---|---|---|---|---|
| role | 99 | 816.4KB | 8.00MB | 9.97% |
| skill | 156 | 2.42MB | 8.00MB | 30.19% |

## 各 bundle 最大的 10 个文件

### role

| 文件 | 体积 |
|---|---|
| role/80014/card.png | 16.1KB |
| role/80009/card.png | 15.5KB |
| role/80005/card.png | 15.2KB |
| role/80008/card.png | 15.1KB |
| role/80016/card.png | 15.1KB |
| role/80018/card.png | 15.1KB |
| role/80003/card.png | 15.1KB |
| role/80004/card.png | 15.0KB |
| role/80007/card.png | 14.9KB |
| role/10006/card.png | 14.9KB |

### skill

| 文件 | 体积 |
|---|---|
| skill/21020/effect.png | 32.7KB |
| skill/20103/effect.png | 32.0KB |
| skill/20143/effect.png | 32.0KB |
| skill/20192/effect.png | 32.0KB |
| skill/21014/effect.png | 32.0KB |
| skill/21004/effect.png | 31.9KB |
| skill/20004/effect.png | 31.8KB |
| skill/21021/effect.png | 31.8KB |
| skill/20001/effect.png | 31.5KB |
| skill/20002/effect.png | 31.5KB |

## 缺失清单

无缺失。

## 版权声明

当前全部资源均为**代码生成的灰模占位图**（几何图形 + 数字 ID），
不含任何外部素材、竞品 APK 提取图或网络下载图。
正式美术替换后，重跑 `build-manifest.cjs` 会把对应条目的
`placeholder` 置为 `false`、`source` 置为 `art`。
