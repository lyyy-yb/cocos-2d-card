#!/usr/bin/env python3
"""《三国模拟城池》sg1c-5 程序化音频生成（原创，无第三方素材）。

输出：app/assets/bundles/audio/sgcity/*.mp3
台账：doc/assets/sgcity-audio-ledger.md

依赖：Python 3 + numpy + lameenc（均为本机环境依赖，不写进仓库依赖清单）。
所有音轨由确定性公式合成，同一 seed 与参数必然得到同一字节序列。
"""
from __future__ import annotations

import hashlib
import math
from pathlib import Path

import lameenc
import numpy as np

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / 'app' / 'assets' / 'bundles' / 'audio' / 'sgcity'
LEDGER = ROOT / 'doc' / 'assets' / 'sgcity-audio-ledger.md'
SR = 22050
BITRATE = 64
SEED = 20261201


def envelope(n: int, attack: float, release: float) -> np.ndarray:
    """线性起音 + 指数衰减，长度单位为秒。"""
    a = max(1, int(SR * attack))
    r = max(1, int(SR * release))
    env = np.ones(n, dtype=np.float32)
    env[:a] = np.linspace(0.0, 1.0, a, dtype=np.float32)
    tail = np.exp(-np.linspace(0.0, 5.0, r, dtype=np.float32))
    env[-r:] = np.minimum(env[-r:], tail)
    return env


def tone(freq: float, duration: float, amp: float = 0.4, attack: float = 0.01,
         release: float = 0.08, harmonics: float = 0.0) -> np.ndarray:
    n = int(SR * duration)
    t = np.arange(n, dtype=np.float32) / SR
    wave = np.sin(2 * np.pi * freq * t)
    if harmonics > 0:
        wave += harmonics * np.sin(4 * np.pi * freq * t) / 2
        wave += harmonics * np.sin(6 * np.pi * freq * t) / 3
    return (wave * envelope(n, attack, release) * amp).astype(np.float32)


def noise(duration: float, amp: float = 0.2, decay: float = 12.0) -> np.ndarray:
    n = int(SR * duration)
    rng = np.random.default_rng(SEED)
    samples = rng.uniform(-1.0, 1.0, n).astype(np.float32)
    t = np.arange(n, dtype=np.float32) / SR
    return (samples * np.exp(-decay * t / duration) * amp).astype(np.float32)


def mix(*parts: np.ndarray) -> np.ndarray:
    length = max(len(p) for p in parts)
    out = np.zeros(length, dtype=np.float32)
    for part in parts:
        out[:len(part)] += part
    peak = float(np.max(np.abs(out))) if length else 0.0
    if peak > 0.98:
        out *= 0.98 / peak
    return out


def place(buffer: np.ndarray, sound: np.ndarray, start: float) -> None:
    i = int(SR * start)
    end = min(len(buffer), i + len(sound))
    if i < len(buffer):
        buffer[i:end] += sound[:end - i]


def pentatonic(base: float, step: int) -> float:
    scale = [0, 2, 4, 7, 9, 12, 14, 16]
    return base * (2 ** (scale[step % len(scale)] / 12.0))


def bgm_city() -> np.ndarray:
    """城池：舒缓五声音阶琶音 + 柔和铺底，32 秒循环。"""
    bars = 8
    beat = 0.5
    total = bars * 8 * beat
    out = np.zeros(int(SR * total), dtype=np.float32)
    base = 220.0
    pad = np.zeros_like(out)
    for chord in (0, 3, 4, 1):
        start = chord * 4.0
        for semi in (0, 7, 12):
            place(pad, tone(pentatonic(base / 2, semi) / 2, 4.0, 0.055, 0.25, 0.9), start)
    out += pad
    for i in range(bars * 8):
        f = pentatonic(base, (i * 3 + i // 4) % 8)
        place(out, tone(f, 0.46, 0.18, 0.01, 0.35, 0.12), i * beat)
        if i % 4 == 0:
            place(out, tone(base / 4, 0.32, 0.12, 0.01, 0.25), i * beat)
    return out


def bgm_explore() -> np.ndarray:
    """探索：略紧张的六声音阶 + 轻鼓点，36 秒循环。"""
    bars = 9
    beat = 0.5
    total = bars * 8 * beat
    out = np.zeros(int(SR * total), dtype=np.float32)
    base = 196.0
    for i in range(bars * 8):
        f = pentatonic(base, (i * 5 + i // 8) % 8)
        place(out, tone(f, 0.36, 0.16, 0.01, 0.28, 0.18), i * beat)
        if i % 2 == 0:
            place(out, tone(base / 4, 0.2, 0.09, 0.005, 0.16), i * beat)
        if i % 4 == 2:
            place(out, noise(0.12, 0.045, 20.0), i * beat)
    return out


def bgm_boss() -> np.ndarray:
    """Boss 战：低频脉冲 + 急促琶音 + 鼓点，32 秒循环。"""
    bars = 8
    beat = 0.375
    total = bars * 8 * beat
    out = np.zeros(int(SR * total), dtype=np.float32)
    base = 164.81
    for i in range(bars * 8):
        f = pentatonic(base, (i * 3) % 8)
        place(out, tone(f, 0.3, 0.14, 0.005, 0.22, 0.3), i * beat)
        place(out, tone(base / 2, 0.26, 0.17, 0.005, 0.2), i * beat)
        if i % 4 == 0:
            place(out, noise(0.15, 0.07, 18.0), i * beat)
    return out


def sfx(name: str) -> np.ndarray:
    if name == 'click':
        return tone(880, 0.07, 0.35, 0.002, 0.05)
    if name == 'hit':
        return mix(tone(120, 0.18, 0.4, 0.002, 0.15, 0.4), noise(0.14, 0.16, 18.0))
    if name == 'skill':
        t = np.arange(int(SR * 0.34), dtype=np.float32) / SR
        freq = 330 + 660 * t / t[-1]
        wave = np.sin(2 * np.pi * freq * t)
        return (wave * envelope(len(t), 0.01, 0.22) * 0.32).astype(np.float32)
    if name == 'heal':
        out = np.zeros(int(SR * 0.5), dtype=np.float32)
        for i, semi in enumerate((0, 4, 7)):
            place(out, tone(pentatonic(440, semi), 0.22, 0.2, 0.005, 0.18), i * 0.1)
        return out
    if name == 'shield':
        return mix(tone(220, 0.42, 0.22, 0.03, 0.3), tone(440, 0.42, 0.12, 0.05, 0.3))
    if name == 'victory':
        out = np.zeros(int(SR * 0.85), dtype=np.float32)
        for i, semi in enumerate((0, 2, 4, 7)):
            place(out, tone(pentatonic(392, semi), 0.32, 0.24, 0.01, 0.25, 0.2), i * 0.16)
        return out
    if name == 'defeat':
        out = np.zeros(int(SR * 0.72), dtype=np.float32)
        for i, semi in enumerate((4, 2, 0)):
            place(out, tone(pentatonic(330, semi) / 2, 0.34, 0.22, 0.01, 0.28), i * 0.18)
        return out
    if name == 'material':
        out = np.zeros(int(SR * 0.38), dtype=np.float32)
        place(out, tone(1046, 0.18, 0.22, 0.002, 0.16), 0)
        place(out, tone(1568, 0.2, 0.16, 0.002, 0.18), 0.1)
        return out
    raise KeyError(name)


def encode_mp3(samples: np.ndarray) -> bytes:
    pcm = np.clip(samples, -1.0, 1.0)
    data = (pcm * 32767).astype('<i2').tobytes()
    enc = lameenc.Encoder()
    enc.set_bit_rate(BITRATE)
    enc.set_in_sample_rate(SR)
    enc.set_channels(1)
    enc.set_quality(2)
    first = enc.encode(data)
    tail = enc.flush()
    return first + tail


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    LEDGER.parent.mkdir(parents=True, exist_ok=True)
    sources = [
        ('bgm-city.mp3', '城池 BGM', bgm_city(), '五声音阶琶音 + 低频铺底，8 小节 × 4 秒'),
        ('bgm-explore.mp3', '探索 BGM', bgm_explore(), '五声音阶变奏 + 轻打击，9 小节 × 4 秒'),
        ('bgm-boss.mp3', 'Boss 战 BGM', bgm_boss(), '低音脉冲 + 急促琶音 + 鼓点，8 小节 × 3 秒'),
    ]
    for name in ('click', 'hit', 'skill', 'heal', 'shield', 'victory', 'defeat', 'material'):
        label = {
            'click': '界面点击', 'hit': '普攻命中', 'skill': '技能释放', 'heal': '治疗',
            'shield': '护盾', 'victory': '胜利', 'defeat': '失败', 'material': '获得材料',
        }[name]
        sources.append((f'sfx-{name}.mp3', label, sfx(name), '确定性公式合成'))

    lines = [
        '# 《三国模拟城池》音频来源台账（sg1c-5）',
        '',
        '> 全部文件由 `tools/asset-pipeline/sgcity/gen-audio.py` 在本机程序化合成，'
        '不含第三方录音、音乐、字体或采样包；来源与授权均为「原创程序化生成」，'
        '可用于本项目的发布与上架。',
        '> 合成参数：采样率 22050Hz / 单声道 / 64kbps MP3，随机种子 '
        f'{SEED}（噪声部分），输出目录 `app/assets/bundles/audio/sgcity/`。',
        '> 三段 BGM 是**可 loops 的占位循环**，正式配乐到位后按同名替换并重跑体积预算。',
        '',
        '| 文件 | 用途 | 时长(s) | 字节 | sha256 | 来源 | 授权 | 生成参数 |',
        '|---|---|---:|---:|---|---|---|---|',
    ]
    for filename, label, samples, params in sources:
        samples = np.asarray(samples, dtype=np.float32)
        blob = encode_mp3(samples)
        (OUT / filename).write_bytes(blob)
        duration = len(samples) / SR
        digest = hashlib.sha256(blob).hexdigest()
        lines.append(f'| `{filename}` | {label} | {duration:.2f} | {len(blob)} | `{digest}` '
                     f'| 程序化合成（Python numpy + lameenc） | 原创，无第三方素材 | {params} |')
        print(f'[audio] {filename} {duration:.2f}s {len(blob)}B')
    lines.extend([
        '',
        '## 复现与依赖',
        '',
        '```bash',
        'python tools/asset-pipeline/sgcity/gen-audio.py',
        '```',
        '',
        '- Python 3.14 / numpy 2.5.1 / lameenc 1.9.0（本机已安装，未写入仓库依赖清单）。',
        '- 同一脚本与 seed 重跑得到相同字节；替换 BGM 后须重跑 '
        '`node tools/asset-pipeline/check-size-budget.cjs --mode source`。',
        '- 音频总计必须 ≤ 3MB（计划 §5.6）。',
        '',
    ])
    LEDGER.write_text('\n'.join(lines), encoding='utf-8')
    print(f'[audio] 台账写入 {LEDGER.relative_to(ROOT).as_posix()}')


if __name__ == '__main__':
    main()
