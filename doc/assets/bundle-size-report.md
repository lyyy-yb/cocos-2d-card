# bundle 体积报告

> 由 tools/asset-pipeline/size-report.cjs 生成，勿手工编辑。

## 总体

| 项 | 值 |
|---|---|
| 资产槽位总数 | 250 |
| 其中占位图 | 220 |
| 正式美术 | 30 |
| 缺失资源 | 0 |
| 资源总体积 | 5.17MB |

## 分 bundle

| bundle | 文件数 | 体积 | 预算 | 占用 |
|---|---|---|---|---|
| role | 99 | 2.76MB | 8.00MB | 34.44% |
| skill | 156 | 2.42MB | 8.00MB | 30.19% |

## 各 bundle 最大的 10 个文件

### role

| 文件 | 体积 |
|---|---|
| role/10004/battle.png | 115.0KB |
| role/10007/battle.png | 111.4KB |
| role/10003/battle.png | 108.6KB |
| role/10010/battle.png | 106.4KB |
| role/10009/battle.png | 106.1KB |
| role/10008/battle.png | 105.7KB |
| role/10001/battle.png | 103.8KB |
| role/10006/battle.png | 101.8KB |
| role/10004/card.png | 100.9KB |
| role/10005/battle.png | 100.8KB |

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
