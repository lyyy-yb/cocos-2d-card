# bundle 体积报告

> 由 tools/asset-pipeline/size-report.cjs 生成，勿手工编辑。

## 总体

| 项 | 值 |
|---|---|
| 资产槽位总数 | 460 |
| 其中占位图 | 0 |
| 正式美术 | 460 |
| 缺失资源 | 0 |
| 资源总体积 | 4.91MB |

## 分 bundle

| bundle | 文件数 | 体积 | 预算 | 占用 |
|---|---|---|---|---|
| role | 189 | 2.83MB | 8.00MB | 35.35% |
| skill | 276 | 2.08MB | 8.00MB | 26.01% |

## 各 bundle 最大的 10 个文件

### role

| 文件 | 体积 |
|---|---|
| role/10008/battle.png | 29.0KB |
| role/10022/battle.png | 28.3KB |
| role/10028/battle.png | 27.3KB |
| role/10037/battle.png | 26.4KB |
| role/10017/battle.png | 26.3KB |
| role/80003/battle.png | 25.5KB |
| role/80014/battle.png | 25.3KB |
| role/10004/battle.png | 25.2KB |
| role/10013/battle.png | 25.0KB |
| role/80013/battle.png | 24.9KB |

### skill

| 文件 | 体积 |
|---|---|
| skill/20001/effect.png | 18.4KB |
| skill/20360/effect.png | 17.1KB |
| skill/20329/effect.png | 16.2KB |
| skill/20349/effect.png | 15.5KB |
| skill/20003/effect.png | 15.3KB |
| skill/21025/effect.png | 15.2KB |
| skill/20354/effect.png | 15.0KB |
| skill/20338/effect.png | 14.8KB |
| skill/20337/effect.png | 14.6KB |
| skill/21021/effect.png | 14.5KB |

## 缺失清单

无缺失。

## 版权声明

当前全部资源均为**代码生成的灰模占位图**（几何图形 + 数字 ID），
不含任何外部素材、竞品 APK 提取图或网络下载图。
正式美术替换后，重跑 `build-manifest.cjs` 会把对应条目的
`placeholder` 置为 `false`、`source` 置为 `art`。
