# 阶段 1 资产管线（1d-art-pipeline）

> 分支：`1d-art-pipeline` ｜ 执行：MiniMax ｜ 日期：2026-11-28
> 任务书：`docs/阶段1内容与资产并行任务.md` §4 / §5
> 风格规范：`doc/assets/ART-STYLE.md`（风格的唯一出处）

## 一句话

把「武将 / 技能需要哪些图」变成「bundle 里真的有一批图，而且每张都对得上、能验、能回滚」。

## 跑一遍

```bash
# 一键管线（契约 → 程序化灰模 → UI 素材 → manifest → 体积 → 校验）
node tools/asset-pipeline/run-all.cjs

# 武将/技能 AI 正式美术（本地 H3-Image，不耗 matrix 积分；失败不动已出货的图）
node tools/asset-pipeline/build-art-prompts.cjs
node tools/asset-pipeline/gen-ai-art-local.cjs --dry-run     # 先看计划
node tools/asset-pipeline/gen-ai-art-local.cjs              # 真出图
# 旧付费通道 gen-ai-art.cjs 仅作历史留存，不再推荐

# UI 框架层素材（简约国漫风，ART-STYLE §7；PIL 程序化，可复现）
py tools/asset-pipeline/ui-render.py --out app/assets/bundles/ui/atlas

# 清单与校验
node tools/asset-pipeline/build-manifest.cjs
node tools/asset-pipeline/size-report.cjs
node tools/asset-pipeline/validate-assets.cjs
node tools/asset-pipeline/validate-ui.cjs
```

## 分工：Node 管逻辑，Python 管像素

| 运行时 | 负责 | 为什么 |
|---|---|---|
| **Node**（零 npm 依赖） | 契约 / manifest / 体积报告 / 校验 | 纯逻辑，要在一台只有 Node 的机器上跑 |
| **Python + PIL** | 解码、缩放、裁剪、合成、加字 | Node 没有现成的图像库；自己写解码器又慢又糙 |

> 早期版本用 Node 自写 PNG 编码器出**纯色块**占位图（零依赖、逐字节可复现），
> 那套仍在 `lib/png.cjs` 里，负责**校验时读 PNG 头**。
> 但正式美术要做缩放/裁剪/合成/加字，走 PIL。

## 文件

| 文件 | 作用 |
|---|---|
| `lib/png.cjs` | 最小 PNG 编码器 + PNG 头解析（Node 内置 zlib，零依赖） |
| `lib/contract.cjs` | 契约口径：槽位规格、fallback、配色、美术政策、契约读写 |
| `lib/placeholder-art.cjs` | 占位图画法（Node 侧的基线图，用于校验比对） |
| `build-contract.cjs` | 从 shared-config 反查生成**临时**契约 |
| `build-art-prompts.cjs` | 生成 AI 提示词与批次（12 批 / 109 张） |
| `gen-ai-art-local.cjs` | **本地 H3-Image 通道**（`127.0.0.1:8633`，不耗积分），支持 `--only roles\|skills` / `--limit N` / `--force` / `--dry-run` |
| `gen-ai-art.cjs` | 旧 matrix 付费通道（历史留存，不再推荐） |
| `art-render.py` | **画框与出图**（程序化剪影 或 AI 图，同一套画框） |
| `ui-render.py` | UI 框架层素材渲染（ART-STYLE §7，PIL 程序化，23 张 2x） |
| `validate-ui.cjs` | UI 素材校验（尺寸 / 色板 / 命名 / 无文字） |
| `build-manifest.cjs` | 生成资产 manifest |
| `size-report.cjs` | bundle 体积报告 + 缺失清单 |
| `validate-assets.cjs` | 八项校验 |

## 五个关键决定

### 1. 临时契约与正式契约**分开文件**

- 临时契约：`doc/assets/content-asset-contract.provisional.json`（**本管线产出**）
- 正式契约：`doc/assets/content-asset-contract.json`（**内容线产出**）

两条线并行开工，写同一个路径必然在合并时冲突，而且冲突解起来很烦
（两边内容都「对」）。文件名分开 + 读取时**优先正式契约**，冲突就不存在了。

读取顺序见 `lib/contract.cjs` 的 `loadContract()`：
正式契约（status 不是 provisional）→ 临时契约 → 都没有就按 shared-config 现场反查。

### 2. 画框由代码画，主体由 AI 画

109 张图分 12 批生成，模型每次调用之间没有记忆，风格一漂就是「一套拼贴」。
所以：**边框 / 色带 / 宝石 / 底板 / 剪影全部由 `art-render.py` 统一画**，
AI 只负责主体（武将立绘 / 技能意象）。

好处：即便 AI 图质量参差，构图与版式始终一致；换成人工美术，版式也不用重做。

### 3. 美术来源进清单，进门禁

`doc/assets/art-registry.json` 记着每个文件的 **sha256 + 身份键 + 来源**。
校验脚本据此做两件事：

- 文件被手改过 → sha256 对不上 → 报错；
- 「不同身份键却是同一张图」→ 报错（复制错了）。

身份键 = 决定这张图长什么样的那组参数（武将：阵营+职业+稀有度+类型+色偏；
技能：效果类型+主动/被动）。同一把键下的图**本来就该一样**，那是设计不是错误。

### 4. 全部产物不带生成时间戳

带时间戳的话每次重跑都产生假 diff，评审时根本看不出哪张图真的变了。
「什么时候测的」记在报告里。

### 5. 占位图**不画字**，正式美术才画

程序化灰模用**七段数码管**画数字（环境里没有可靠中文字体，画中文会变豆腐块）；
正式美术走 PIL + 系统字体（`msyh.ttc` 雅黑），武将名用真中文。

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
role/_fallback/{icon,card,battle}.png
skill/_fallback/{icon,effect}.png
```

## 八项校验

```bash
node tools/asset-pipeline/validate-assets.cjs
```

| # | 检查 | 抓什么问题 |
|---|---|---|
| 1 | manifest 与契约一致 | ID 集合、槽位路径对不上 → 客户端「配置里有、图里没有」 |
| 2 | 每个 ID 都有 fallback，且 fallback 文件真的存在 | 「有 fallback 字段但文件不存在」= 纸面合规 |
| 3 | 尺寸 / 命名 / 格式 | 读 PNG 头核对宽高；路径必须符合 `role/{id}/xxx.png` |
| 4 | 内容重复 | 不同身份键却是同一张图 = 复制错了 |
| 5 | bundle 体积在预算内 | 超了要么图太大，要么混进了多余资源 |
| 6 | 无未登记文件 | 目录里多出来的文件没人知道是给谁用的 |
| 7 | 无非法路径 / 外部引用 | 不能有 `..`、绝对路径、反斜杠、非 ASCII、外部 URL |
| 8 | **美术来源合规 + 字节完整** | 文件被改过（sha256 不匹配）/ 来源不在政策允许列表 / manifest 与 registry 说法不一 |

## 版权

- 程序化灰模：**全部由代码生成**，几何图形 + 数字。
- AI 正式美术：**已获用户授权**（2026-11-28），来源是 matrix 的 `generate_image`。
- **禁止**：竞品 APK 提取图、网络下载图、无授权美术。
- 正式美术接入后重跑 `build-manifest.cjs`，对应条目的 `placeholder` 会自动变 `false`。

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
