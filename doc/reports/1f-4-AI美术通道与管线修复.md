# W3-4 AI 正式美术自主生图通道

> 日期：2026-11-28　分支：`1f-battle-close`（基线 `main` = aed78b3）
> 范围：`tools/asset-pipeline/**`、`doc/assets/art-prompts/**`（新）
> 状态：**管线已就绪且从干净检出可复现**；生图本身被账户额度挡住（需用户充值，见第三节）

## 一、结论

| 项 | 结果 |
| --- | --- |
| 账户里的图像生成通道 | 只有 matrix 的 `connector__matrix__generate_image` 一个（17 个连接器工具全查过） |
| 实测 | 0/10 成功，`err_code 402`：「image generation needs at least 100 credits …」 |
| 账户实况 | Token Plan 历史用量 `image_count` 全为 0 —— **从未成功生成过一张图** |
| 本次真正修掉的 bug | 资产管线在**干净检出上跑不起来**（`art-names.json` 无人生产），已修 |
| 提示词交付 | 109 张 / 12 批，风格锁死，**已入库** `doc/assets/art-prompts/`，任何生图通道都能直接消费 |
| 兜底 | 程序化灰模顶住（`source=procedural`，如实登记），**不阻塞任何线** |

## 二、这次修掉的真 bug：资产管线在干净检出上跑不起来

**现象**：在干净检出的 worktree 里跑 `node tools/asset-pipeline/run-all.cjs` 直接失败：

```text
[art] 缺少 E:\...\serve\build\art-names.json（先跑 build-art-prompts.cjs）
[管线][FAIL] __py__ 退出码 2
```

照提示去跑 `build-art-prompts.cjs`，它又报同一个文件不存在：

```text
Error: ENOENT: open 'E:\...\serve\build\art-names.json'
```

**根因**：`art-names.json` 有**两个读者**（`art-render.py` 排武将名、`build-art-prompts.cjs` 写中文武将名进提示词），
**没有生产者**。它的生成脚本确实存在，但只躺在某台机器的 `serve/build/` 目录里——
而 `serve/build/` 在 `.gitignore` 第 40 行，是构建产物目录，不入库。

**后果**：换一台机器、换一个 worktree、干净克隆，资产管线就产不出美术；
提示词里的中文武将名会退化成「角色10001」，AI 图画出来全是没有名字的通用武将。

**修法**：把生成器正式纳入仓库
（`tools/asset-pipeline/build-art-names.cjs`，从 `shared-config` 的 role/skill/person/term 推导名字），
并挂进 `run-all.cjs` 的第一步。修完后一键跑通：255 个文件渲染完、七项校验全过。

## 三、生图通道现状（实测，不是推测）

1. **通道枚举**：`mcode-tools connector tools` 返回 17 个工具，图像相关只有
   `generate_image` / `enhance_image`（超分）/ `remove_image_background`（抠图）/ `search_images`（网图）/
   `describe_images`（识图）/ `reverse_image_search`。
   **能"生成"的只有 matrix 一条**，其余都是加工/检索。
2. **实测调用**（roles/batch-01，10 张）：
   ```json
   {"code":0,"message":"all 10 failed: image generation needs at least 100 credits,
    or the equivalent plan allowance, available before it starts …",
    "summary":"Batch processing completed: 0/10 succeeded","err_code":402}
   ```
3. **账户实况**：Token Plan 用量里 `image_count` 至今全为 0（历史上一次都没成功出过图）。

**要用户做的一件事**：充值 **purchased credits**（生成前需预留 ≥100 credits，1 张付费图），
或释放 plan allowance。
注意服务端原话：账号额度分「充值额度」与「签到免费额度」两种，
**签到免费额度在非促销期不能用于图像/视频生成**——所以余额看着够也可能被拒。

> 这不是「等额度」的消极等待：提示词、画框、渲染、登记、校验整条链已经全部就绪，
> 额度到位后是一条命令的事（第五节）。

## 四、提示词批次（本次交付物，已入库）

| 项 | 值 |
| --- | --- |
| 批次文件 | `doc/assets/art-prompts/roles/batch-01..04.json` + `skills/batch-01..08.json`（共 12 批） |
| 单文件形状 | `{"requests": [{prompt, aspect_ratio, area, output_format, output_file}]}` —— 一次 `generate_image` 调用的完整入参 |
| 映射表 | `doc/assets/art-prompts/art-plan.json`（槽位 → 生成项 → 中文名） |
| 风格锁 | 风格段逐字复用 `doc/assets/ART-STYLE.md` 的常量，109 张图跨 12 次调用不漂 |
| 张数 | 武将 32（4 批）+ 技能 77（8 批）= 109 张 |

**为什么这次把它们挪进版本库**：原先只落在 gitignore 的构建目录里，等于只存在本机——
WorkBuddy 有别的生图通道时拿不到同一批提示词，额度到位后别人也拿不到。
入库后风格锁可审计，配置变了重跑一次就会在 `git diff` 里显出来。

## 五、额度到位后的操作（一条命令）

```powershell
cd serve
mvn -q -pl tools -am install -DskipTests
node tools/asset-pipeline/gen-ai-art.cjs        # 12 批生成 → 下载 → 套画框落 bundle
node tools/asset-pipeline/build-manifest.cjs     # manifest 切 source=ai
node tools/asset-pipeline/validate-assets.cjs    # 八项校验（来源合规 + 字节完整）
```

`gen-ai-art.cjs` 的失败处理是刻意的：任何一批失败（最常见就是 402），
它**原样保留已出货的图**，打印补救办法后以非 0 退出——
绝不因为生成失败就把 bundle 清空（那等于把能看的灰模换成一堆空白）。

## 六、成本口径（按官方价目换算，2026-11-28）

模型：@@MiniMax-H3-Image@@（Standard），单价取自官方 @@minimax.io/pricing@@ 的「每张示例总价」。
本管线的批次**全部是纯文生图**（不带 reference_images），所以按文生图价算。

| 档位 | 单张 | 109 张 | 折 credits（1 credit ≈ $0.005） |
| --- | --- | --- | --- |
| **1K（本批次实际用的）** | $0.02179 | **$2.38** | ≈ 475 |
| 2K | $0.02333 | $2.54 | ≈ 509 |
| 4K | $0.06879 | $7.50 | ≈ 1500 |
| 1K Highspeed | $0.03529 | $3.85 | ≈ 770 |

拆开看：**武将立绘 32 张（3:4）≈ $0.70 / 139 credits；技能效果 77 张（1:1）≈ $1.68 / 336 credits。**

**起步建议 ≈ 575 credits（1K 档，约 $2.88）**，理由是服务端的预扣机制：

- 服务端原话：生成前需要 **≥100 credits 可用**，这笔是**先预留**的，
  「不是最终价格，最终按生成后的实际用量结算」；
- 预扣是**逐张**的（批量 10 张也只报「1 paid image」），所以不是 100 × 109；
- 但账户余额必须**始终留着 100 credits 兜底**，否则最后几张会被拒；
  于是：475（真实消耗）+ 100（常备底）= **575**。

> 两点如实标注：① credit 折算用的是公开口径（1 credit ≈ $0.005，CNY 6.67/USD，且**账户倍率会浮动**），
> 最终以你账户账单为准；② 官方价目是「每张示例总价」，实际随提示词 token 数微调
> （我们的提示词约 200 字，这部分成本占比很小）。
> ③ 4K 的限时 5 折活动已于 11/17–18 结束，现在是原价。

**本批次用 1K 是对的**：客户端最终消费的尺寸最大是 256×340（role_card），
1K（1024 级）源图绰绰有余，而 4K 单价是 1K 的 3.2 倍。
若想让武将立绘更精细，可以只把 32 张武将提到 4K（+$1.52 / +304 credits），技能图标保持 1K。

## 七、诚实边界

1. **本次没有产出任何 AI 图**，出货仍是程序化灰模（`source=procedural`）。
   校验第 8 项如实报着「当前出货的全是占位图（来源=procedural）：正式美术尚未接入」。
   **没有把程序化图冒充成 AI 图**——来源登记是资产链的信任根，宁可空着也不能填假值。
2. **AI 授权已经生效**（`ART_POLICY.aiGeneratedAllowed=true`），授权与通道是两件事：
   授权是「允许用」，通道是「有额度用」。现在卡在后者。
3. **灰模顶住不阻塞**：客户端照常能跑（manifest 缺资源时走 fallback），不影响任何一条线。
4. 本次**没有动 `shared-config`**，也没有改客户端（`app/assets/scripts/**` 属 Claude 线）。
