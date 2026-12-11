#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成主城动态背景的动效遮罩 city-motion.png。

底图是静态原画，要让炊烟、云、旗子、灯火动起来，靠的是一张与底图同 UV 的遮罩：
着色器按遮罩分区给底图加位移与明暗，构图和画风完全不动。

通道约定（与 app/assets/bundles/ui/city-atmosphere.effect 一一对应）：
    R = 旗布   —— 横向摆动
    G = 炊烟   —— 上升（烟囱与工坊两股）
    B = 灯火   —— 灯笼与火把的明暗起伏
    A = 云雾   —— 横向漂移（天空云带与山间雾带）

坐标一律用「参考画幅 1530 × 2720」，底图与遮罩按比例换算，
所以换分辨率的底图不用改这里的数字。

用法：python tools/asset-pipeline/sgcity/gen-city-motion.py
"""
import math
import os
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
BASE = os.path.join(REPO, "app", "assets", "bundles", "ui", "atlas", "bg-city-round4.jpg")
OUT = os.path.join(REPO, "app", "assets", "bundles", "ui", "atlas", "city-motion.png")

REF_W, REF_H = 1530, 2720
MASK_W, MASK_H = 384, 682

# 旗子（x, y, 宽, 高）：城墙上八面旗与门前两面。
FLAGS = [
    (140, 995, 104, 60), (754, 859, 87, 54), (920, 895, 99, 61), (1387, 965, 72, 76),
    (75, 1827, 75, 75), (277, 1862, 80, 89), (413, 1915, 88, 66),
    (1207, 2115, 101, 71), (1386, 2177, 84, 89),
]

# 灯笼与火把（cx, cy, 半径）：灯笼是圆的，火把的光晕略长。
LIGHTS = [
    (197, 1127, 28), (257, 1117, 20), (435, 1159, 23), (660, 1081, 22), (947, 1019, 27),
    (967, 1214, 23), (1260, 1286, 24), (1370, 1224, 23), (476, 1384, 34), (782, 1573, 22),
    (635, 1627, 62), (393, 1781, 42), (1091, 1904, 22), (1331, 1973, 23), (1510, 1813, 21),
    (565, 1984, 23), (926, 2095, 25), (1117, 2079, 34), (525, 2433, 42), (884, 2539, 49),
]

# 云雾（cx, cy, rx, ry）：天空云带、山间两道雾带。
MIST = [
    (473, 332, 520, 91),
    (745, 787, 435, 142),
    (1250, 856, 350, 115),
]


def ramp(x):
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)


def oval(x, y, cx, cy, rx, ry):
    a = (x - cx) / rx
    b = (y - cy) / ry
    return ramp(1 - a * a - b * b)


def flag_at(x, y):
    best = 0.0
    for fx, fy, fw, fh in FLAGS:
        u = (x - fx) / fw
        v = (y - fy) / fh
        val = ramp(u / 0.72) * ramp((1.16 - u) / 0.15) * ramp((v + 0.13) / 0.14) * ramp((1.18 - v) / 0.17)
        best = max(best, val)
    return best


def light_at(x, y):
    best = 0.0
    for cx, cy, r in LIGHTS:
        best = max(best, oval(x, y, cx, cy, r, r * 1.35))
    return best


def mist_at(x, y):
    best = 0.0
    for cx, cy, rx, ry in MIST:
        best = max(best, oval(x, y, cx, cy, rx, ry))
    return best


def smoke_at(x, y):
    # 两股炊烟都顺着风向斜着走：烟囱那股偏右上，工坊那股偏左上。
    return max(
        oval(x, y, 316 + (y - 1450) * 0.44, 1410, 62, 152),
        oval(x, y, 969 - (y - 1090) * 0.32, 1084, 49, 93),
    )


def main():
    if not os.path.exists(BASE):
        sys.exit("找不到底图：%s" % BASE)
    src = Image.open(BASE).convert("RGB")
    mask = Image.new("RGBA", (MASK_W, MASK_H))
    px = src.load()
    out = mask.load()
    for j in range(MASK_H):
        for i in range(MASK_W):
            x = (i + 0.5) * REF_W / MASK_W
            y = (j + 0.5) * REF_H / MASK_H
            # 云的遮罩按亮度收口：只让天与雾飘，屋瓦与山体不动。
            bx = min(int(x * src.width / REF_W), src.width - 1)
            by = min(int(y * src.height / REF_H), src.height - 1)
            r, g, b = px[bx, by]
            mist = mist_at(x, y) * ramp((min(r, b) - 140) / 64.0)
            out[i, j] = (
                int(255 * flag_at(x, y)),
                int(255 * smoke_at(x, y)),
                int(255 * light_at(x, y)),
                int(255 * mist),
            )
    mask.save(OUT, "PNG", optimize=True)
    print("已生成 %s (%dx%d, %d 字节)" % (OUT, MASK_W, MASK_H, os.path.getsize(OUT)))


if __name__ == "__main__":
    main()
