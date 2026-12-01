# 《三国模拟城池》音频来源台账（sg1c-5）

> 全部文件由 `tools/asset-pipeline/sgcity/gen-audio.py` 在本机程序化合成，不含第三方录音、音乐、字体或采样包；来源与授权均为「原创程序化生成」，可用于本项目的发布与上架。
> 合成参数：采样率 22050Hz / 单声道 / 64kbps MP3，随机种子 20261201（噪声部分），输出目录 `app/assets/bundles/audio/sgcity/`。
> 三段 BGM 是**可 loops 的占位循环**，正式配乐到位后按同名替换并重跑体积预算。

| 文件 | 用途 | 时长(s) | 字节 | sha256 | 来源 | 授权 | 生成参数 |
|---|---|---:|---:|---|---|---|---|
| `bgm-city.mp3` | 城池 BGM | 32.00 | 256417 | `6799a55aaccf9b6acf90d5c70566e77c9f7848dda0d4a48577c2adb1564800c8` | 程序化合成（Python numpy + lameenc） | 原创，无第三方素材 | 五声音阶琶音 + 低频铺底，8 小节 × 4 秒 |
| `bgm-explore.mp3` | 探索 BGM | 36.00 | 288600 | `d72db25ff6227d7d28d0cdd15aec7d6e5ef1638e8ab5c063fe8a74a2a6085c5b` | 程序化合成（Python numpy + lameenc） | 原创，无第三方素材 | 五声音阶变奏 + 轻打击，9 小节 × 4 秒 |
| `bgm-boss.mp3` | Boss 战 BGM | 24.00 | 192470 | `e5e3a8375c28aab729817040c23b7ea2e99ae039babb034252bbf37304ab650b` | 程序化合成（Python numpy + lameenc） | 原创，无第三方素材 | 低音脉冲 + 急促琶音 + 鼓点，8 小节 × 3 秒 |
| `sfx-click.mp3` | 界面点击 | 0.07 | 1044 | `f57349f0796fcc74cf8081404d3c0ed80ea65d7a3d0eb49a1b9e7b70ab52ee49` | 程序化合成（Python numpy + lameenc） | 原创，无第三方素材 | 确定性公式合成 |
| `sfx-hit.mp3` | 普攻命中 | 0.18 | 1880 | `750ea7b45c3f34f66b58b4f187a8ca6dd07c3360ef64d1e507f63999691b8b0a` | 程序化合成（Python numpy + lameenc） | 原创，无第三方素材 | 确定性公式合成 |
| `sfx-skill.mp3` | 技能释放 | 0.34 | 3343 | `5d20cc72540a78e2b29def9bea0ff40c0eced6a7898bf3c46b453ebb55dbcea1` | 程序化合成（Python numpy + lameenc） | 原创，无第三方素材 | 确定性公式合成 |
| `sfx-heal.mp3` | 治疗 | 0.50 | 4597 | `5edea52b92e153940899a0c71577a1d4bbcb91036ef79b0f1c0d2686159e4c0f` | 程序化合成（Python numpy + lameenc） | 原创，无第三方素材 | 确定性公式合成 |
| `sfx-shield.mp3` | 护盾 | 0.42 | 3970 | `d25216f3a89995474142aaf76fd1ed592d45f4857b64800892fa54856f9bdfe8` | 程序化合成（Python numpy + lameenc） | 原创，无第三方素材 | 确定性公式合成 |
| `sfx-victory.mp3` | 胜利 | 0.85 | 7314 | `dacdc314468ef172d7d6e74123aa206e5623b34ee8d9bb5242cb70531c885478` | 程序化合成（Python numpy + lameenc） | 原创，无第三方素材 | 确定性公式合成 |
| `sfx-defeat.mp3` | 失败 | 0.72 | 6269 | `2bcb505b3054c0f2c9e1f4ce4707ed19c1be620565a5760c6f621e934c24ade6` | 程序化合成（Python numpy + lameenc） | 原创，无第三方素材 | 确定性公式合成 |
| `sfx-material.mp3` | 获得材料 | 0.38 | 3552 | `0ab6f8d2910ddda2e065da1d23090aa15bdb32e099371af1bc45f0265fe49855` | 程序化合成（Python numpy + lameenc） | 原创，无第三方素材 | 确定性公式合成 |

## 复现与依赖

```bash
python tools/asset-pipeline/sgcity/gen-audio.py
```

- Python 3.14 / numpy 2.5.1 / lameenc 1.9.0（本机已安装，未写入仓库依赖清单）。
- 同一脚本与 seed 重跑得到相同字节；替换 BGM 后须重跑 `node tools/asset-pipeline/check-size-budget.cjs --mode source`。
- 音频总计必须 ≤ 3MB（计划 §5.6）。

## 第三批（sg3c-3）正式 BGM 试产候选清单

> 状态：**候选未生成**。当前工作树所在的执行环境没有可用的 AI 音乐生成账号或端点；授权明确的工具都需要用户自己的付费订阅，按任务书「条款不明的来源不用，只列清单报用户」执行本节。占位 BGM 保持原样，不做替换。

### 1. 工具与授权核对

| 工具 | 商用授权原文链接 | 条款核对结论 | 本批判定 |
|---|---|---|---|
| Suno Pro / Premier | https://suno.com/terms （§3 Commercial Rights）；官网定价页 https://suno.com 写明「Commercial use rights for new songs made」 | 付费订阅期间生成并下载的新歌授予商用权；免费档明确「No commercial use」；升级不追溯免费期作品 | **可用，但需用户提供自己的付费账号**。生成后须保留订阅凭证与下载日期截图 |
| Mureka Pro / 开放平台 API | https://www.mureka.ai/subscribe （FAQ「订阅会员后，我生成的音乐可以拿去商业变现吗？」）；https://platform.mureka.cn/docs/cn/faq.html （「生成的内容是否可以商用？」答：付费 API 生成内容拥有完整使用权和商用授权，可用于商业产品、平台发布） | 付费订阅与付费 API 均明确商业授权；API 生成文件尾部带音频水印（合规标识） | **可用，但需用户付费订阅或 API 充值**。国内平台、中文条款，沟通成本低 |
| Udio | https://www.udio.com/ | 2025-10-29 与 UMG 和解后关闭音频/分轨下载；现行过渡条款禁止将服务或 Output 用于商业目的，且平台保留产出权利 | **不用**：无法导出文件，且条款不允许商用 |
| Google Lyria 3（OpenRouter / Vertex AI） | https://openrouter.ai/google/lyria-3-pro-preview ；https://cloud.google.com/vertex-ai/generative-ai/docs/music/overview | OpenRouter 模型页只写价格（$0.08/首），未写输出商用授权；Google 文档说明输出带 SynthID 水印与 C2PA，并要求遵守服务条款 | **不用**：本环境未能取得明确允许游戏内商业发布的条款原文，按「条款不明不用」处理 |

> 以上条款链接与摘要基于 2026-12-01 的公开页面核对；正式付费生成前，应由账号持有人再次截图留存当日有效条款——平台条款会变更。

### 2. 三首候选的提示词草案与参数

用户选定工具并登录后，按下列草案各生成 1~2 个候选。提示词以纯器乐为硬约束，避免人声与歌词引入额外授权面。

| 目标文件 | 提示词（英文，供模型使用） | 中文意图 | 生成参数 |
|---|---|---|---|
| `bgm-city.mp3` | `Instrumental only, ancient Chinese city at dawn, pentatonic scale, guzheng and dizi lead, soft low drum, calm and spacious, seamless loop, 30-60 seconds, no vocals, no lyrics` | 城池清晨、安宁开阔，五声音阶，古筝与笛主奏 | Suno Custom：Style 填左列，Lyrics 填 `[Instrumental]`，v5.5；Mureka 简单模式（跳过人声）。时长 30~60s，导出 MP3 |
| `bgm-explore.mp3` | `Instrumental only, journey through countryside, Chinese pentatonic, pipa with light percussion, subtle strings, steady forward momentum, seamless loop, 30-60 seconds, no vocals, no lyrics` | 野外行军、轻快推进，琵琶与轻打击 | 同上 |
| `bgm-boss.mp3` | `Instrumental only, epic boss battle, driving low pulse, rapid pipa tremolo, war drums, tense and urgent, seamless loop, 30-60 seconds, no vocals, no lyrics` | 决战压迫感，低音脉冲与急促扫弦、战鼓 | 同上 |

### 3. 归档与替换约定

- 候选生成后放到仓库外 `E:\youxiworkspace\_tmp\sg3c-bgm-candidates\`（每首一个文件，附生成截图与条款截图），**不进 git、不替换 bundle**。
- 用户选定后，按同名覆盖 `app/assets/bundles/audio/sgcity/bgm-*.mp3`，重新登记本台账的字节与 sha256，并重跑体积门禁。
- 单首候选上限 500KB；生成物若超过，先降码率到 192kbps 或裁到 45s 以内，不要用有损二次压缩掩盖底噪。

### 4. 体积预算试算（含候选）

| 口径 | 当前 | 加入 3 首正式 BGM 后 |
|---|---:|---:|
| 音频 bundle（含占位） | 0.74MB | 0.74MB |
| 试产候选（仓库外，不入包） | 0 | 约 1.47MB（3 × 500KB 上限） |
| 定稿入包后的音频 bundle | — | 约 2.21MB |
| 计划预算 | ≤ 3MB | ✅ 余量约 0.79MB |

> 若每类生成 2 个候选（共 6 首），候选总量约 2.93MB，仍可全部放在仓库外；定稿时每类只选 1 首入包，入包口径不变。
