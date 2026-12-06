# sg2c-3 量化与资源裁剪记录

保留本批次原件路径、量化参数和比对结果，当前包体见[构建检查](../../docs/sgcity-发布构建.md)。

## 原件归档

量化是有损操作，原件全部归档到仓库外，Git 历史另有一份：

| 类别 | 归档位置 | 文件数 | 说明 |
|---|---|---:|---|
| 英雄 Spine | `E:\youxiworkspace\_tmp\sg2c-originals\hero-spine` | 36 | 9 个切片英雄 × 4 张切片 |
| UI 图集 | `E:\youxiworkspace\_tmp\sg2c-originals\ui-atlas` | 23 | `app/assets/bundles/ui/atlas/*.png` |
| 第二张图标 | `E:\youxiworkspace\_tmp\sg2c-originals\icons\icon-city-02.png` | 1 | 改方形、去圆角底前的原图 |

1:1 对照图与逐文件报告在 `E:\youxiworkspace\_tmp\sg2c-quant\`；仓库内保留逐文件数据：
`doc/assets/sg2c-3-hero-spine-quantize.json`、`doc/assets/sg2c-3-ui-atlas-quantize.json`。

## 量化结果

| 类别 | 原始 | 量化后 | 剩余比例 | 方法 |
|---|---:|---:|---:|---|
| 9 英雄 Spine（36 张） | 13,674,770 B | 2,022,898 B | 14.8% | Pillow FASTOCTREE / 256 色 |
| UI 图集（23 张） | 6,820,928 B | 901,475 B | 13.2% | Pillow FASTOCTREE / 256 色 |
| 第二张图标 | 653,244 B | 192,119 B | 29.4% | 改为 512×512 满幅方形 + 256 色 |

本机没有 `pngquant` / `libimagequant`，沿用 `quantize-png.py` 的方法探测；探测结果为
`pillow-fastoctree`。量化保留 RGBA 与透明通道，不裁切 Spine 切片，atlas 记录的尺寸不变。

## 目视验收

至少每类抽检 3 张 1:1 对照（左原图、右量化图）：

- 英雄 Spine：`spine-demo__10001__head.png.png`、`spine-demo__10001__torso.png.png`、
  `spine-demo__10001__lower.png.png`、`spine-demo__10001__weapon.png.png`。
  铠甲纹样、须发轮廓与透明边缘均保持清晰，未见明显色带或脏边。
- UI 图集：`ui__atlas__bg-city.png.png`、`ui__atlas__bg-field.png.png`、
  `ui__atlas__bg-citygate.png.png`。城池瓦片、草地笔触与城门人影保持可辨；
  天空与地面有极轻微的平滑，但不影响读图。
- 图标：`icon/icon-city-02-compare.png`。右图已满幅正方形，四角无残留圆角底板或底色。

结论：通过。对象为量化后的运行时资源，原始图不进包。

## 裁剪与登记

- `spine-demo`：34 个英雄目录保留 9 个（10001、10002、10004、10007、10011、10014、10022、10027、10031），删除 25 个。
- `role`：62 个目录保留 12 个，与 `shared-config/sgcity/hero.json` 的 artId 一一对应，删除 50 个。
- `skill`：137 组旧技能图标/特效全部删除，仅保留 2 张通用 fallback；新建单机的 `skill.json` 不依赖旧 bundle。
- 12 个怪物 Spine 删除程序化武器件，只保留 head/torso/lower 三层；skeleton.json 同步去掉 weapon bone、slot、attachment 与动画轨道，atlas 同步删页。
- `doc/assets/art-registry.json` 全量刷新到当前包内文件（193 项），补入怪物、图标、UI、音频与配置；`asset-manifest.json` 的 UI 23 项字节数与 sha256 同步刷新。
- `app/assets/bundles/config/sgcity-assets.json` 升到 v2：每个怪物的 `pieces` 去掉 weapon，`spineBytes` 按实际文件重算。

## 体积

| 口径 | 裁剪前 | 裁剪后 |
|---|---:|---:|
| 源 bundle 合计 | 67.74MB | 6.72MB |
| 微信整包 | 70.31MB | 9.27MB |
| 微信启动包 | 2.59MB | 2.59MB |
