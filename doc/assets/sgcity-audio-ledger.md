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
