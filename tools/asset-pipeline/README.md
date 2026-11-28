# 阶段 1 资产管线（1d-art-pipeline）

> 分支：`1d-art-pipeline` ｜ 执行：MiniMax ｜ 日期：2026-11-28
> 任务书：`docs/阶段1内容与资产并行任务.md` §4 / §5

## 这个目录干什么

把「武将 / 技能需要哪些图」变成「bundle 里真的有一批图，而且每张都对得上」。

一条命令跑完：

```bash
node tools/asset-pipeline/build-contract.cjs      # 1. 内容-资产契约（ID 与槽位）
node tools/asset-pipeline/gen-placeholders.cjs    # 2. 灰模占位图
node tools/asset-pipeline/build-manifest.cjs      # 3. 资产 manifest
node tools/asset-pipeline/size-report.cjs         # 4. 体积报告 + 缺失清单
node tools/asset-pipeline/validate-assets.cjs     # 5. 七项校验
```

也可以一条命令跑完：

```bash
node tools/asset-pipeline/run-all.cjs
```

## 文件

| 文件 | 作用 |
|---|---|
| `lib/png.cjs` | 最小 PNG 编码器 + 位图绘制（**只用 Node 内置模块**） |
| `lib/contract.cjs` | 契约的公共口径：槽位规格、fallback、配色、契约读写 |
| `lib/placeholder-art.cjs` | 占位图画法（阵营底色 / 职业剪影 / 稀有度边框 / ID 数字） |
| `build-contract.cjs` | 从 shared-config 反查生成**临时**契约 |
| `gen-placeholders.cjs` | 生成灰模占位图 |
| `build-manifest.cjs` | 生成资产 manifest |
| `size-report.cjs` | bundle 体积报告 + 缺失清单 |
| `validate-assets.cjs` | 七项校验 |

## 三个关键决定

### 1. 临时契约与正式契约**分开文件**

- 临时契约：`doc/assets/content-asset-contract.provisional.json`（**本管线产出**）
- 正式契约：`doc/assets/content-asset-contract.json`（**内容线产出**）

两条线并行开工，写同一个路径必然在合并时冲突，而且冲突解起来很烦
（两边内容都「对」）。文件名分开 + 读取时**优先正式契约**，冲突就不存在了。

读取顺序见 `lib/contract.cjs` 的 `loadContract()`：
正式契约（status 不是 provisional）→ 临时契约 → 都没有就按 shared-config 现场反查。

### 2. 占位图**零依赖、确定性**

- **零依赖**：自己写了 PNG 编码器（`lib/png.cjs`），
  只用 Node 自带的 `zlib`。sharp / canvas / pngjs 都要装原生依赖，
  一台只有 Node 的机器就跑不起来。
- **确定性**：同样的输入 → 同样的字节（zlib 定级、无时间戳、不含随机数）。
  「跑一次生成器，git diff 应该是空的」——否则每次生成都是一堆假 diff，
  评审时根本看不出哪张图真的变了。

### 3. 占位图**不画字，只画形状与数字**

- 中央剪影按**职业**分形状（武将方块 / 护卫宽块 / 谋士三角 / 辅助圆），
- 底色按**阵营**，边框亮度按**稀有度**，
- 右下角用**七段数码管**画 ID。

为什么不写中文：环境里没有可靠的中文字体，画中文会变成豆腐块（□），
比不写还糟。数字用矢量方块画，任何环境都一致。

## 槽位规范

| 类型 | 路径 | 尺寸 | 必需 |
|---|---|---|---|
| 武将图标 | `role/{roleId}/icon.png` | 128×128 | 是 |
| 武将卡面 | `role/{roleId}/card.png` | 256×340 | 是 |
| 武将立绘 | `role/{roleId}/battle.png` | 256×256 | 是 |
| 武将 Spine | `role/{roleId}/spine.json` | — | 否 |
| 武将图集 | `role/{roleId}/spine.atlas` | — | 否 |
| 技能图标 | `skill/{skillId}/icon.png` | 96×96 | 是 |
| 技能特效 | `skill/{skillId}/effect.png` | 256×256 | 否 |

缺图时的 fallback（**每个槽位一个通用图**，不按 ID 分）：

```
role/_fallback/icon.png    role/_fallback/card.png    role/_fallback/battle.png
skill/_fallback/icon.png   skill/_fallback/effect.png
```

> 按 ID 分 fallback 的话，缺一张图就要多生成一张，资源目录会被撑爆；
> 通用 fallback 只需要生成一次，客户端拿 manifest 里的 fallback 字段就能顶上去。

## 七项校验

```bash
node tools/asset-pipeline/validate-assets.cjs
```

| # | 检查 | 抓什么问题 |
|---|---|---|
| 1 | manifest 与契约一致 | ID 集合、槽位路径对不上 → 客户端「配置里有、图里没有」 |
| 2 | 每个 ID 都有 fallback，且 fallback 文件真的存在 | 「有 fallback 字段但文件不存在」= 纸面合规 |
| 3 | 尺寸 / 命名 / 格式 | 读 PNG 头核对宽高；路径必须符合 `role/{id}/xxx.png` |
| 4 | 无重复 MD5 | 两张图内容一样，多半是复制错的 |
| 5 | bundle 体积在预算内 | 超了要么图太大，要么混进了多余资源 |
| 6 | 无未登记文件 | 目录里多出来的文件没人知道是给谁用的 |
| 7 | 无非法路径 / 外部引用 | 不能有 `..`、绝对路径、反斜杠、非 ASCII、外部 URL |

第 6 项和第 4 项互相咬合：第 6 项抓「多出来的」，第 4 项抓「内容重复的」。

## 版权

**当前全部资源都是代码生成的灰模占位图**（几何图形 + 数字 ID），
不含任何外部素材、竞品 APK 提取图或网络下载图。

正式美术替换后重跑 `build-manifest.cjs`，对应条目的
`placeholder` 会自动变成 `false`、`source` 变成 `art`
（判定方式是**重算占位图字节再比对**，不靠文件名也不靠标记文件）。

## 与 Cocos 的关系

Cocos Creator 3.8.8 会给 bundle 里的资源生成 `.meta`（含 uuid 与导入设置）。
这些 `.meta` **要提交进仓库**——uuid 是资源在客户端侧的稳定标识，
不提交的话每个人本地生成的都不一样，客户端引用的就是不同的资源。

构建验收：

```bash
"C:/ProgramData/cocos/editors/Creator/3.8.8/CocosCreator.exe" \
  --project <仓库根>/app \
  --build "platform=web-mobile;debug=true;orientation=portrait"
# exit 36 = Cocos 成功码
```
