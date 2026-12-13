#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
武将头像裁剪：直接从 A 段半身像裁出方脸，出一张 192×192 头像。

为什么不用再出一张图：
    头像槽只要脸。原方案是从立绘 edit 一张 256×256（native 画布内部按 ≥4MP 渲染），
    一张要 90 秒以上，180 张就是四个多小时的机器时间，而画面里多出来的
    只是同一张脸的重绘。A 段半身像 1024×1024 里脸已经占了大半，
    按固定窗口裁下来就是清晰方脸——零 GPU 时间。

为什么裁剪窗口是固定的：
    A 段提示词写死了「头肩特写、脸占画面约三分之二、正对镜头」，
    所以每张半身像里脸的相对位置一致，固定窗口即可命中。
    窗口位置由 --top/--size 暴露，个别不合适的可以单独挪。

用法：
    python tools/asset-pipeline/sgcity/crop-hero-face.py --stage <portrait目录> --out <face目录>
"""
import argparse
import json
import os

from PIL import Image


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--stage", required=True, help="A 段半身像目录（文件名是 heroId）")
    parser.add_argument("--out", required=True, help="头像输出目录")
    parser.add_argument("--size", type=int, default=512, help="裁剪窗口边长（源图 1024 坐标系）")
    parser.add_argument("--top", type=int, default=144, help="裁剪窗口上边缘（源图 1024 坐标系）")
    parser.add_argument("--center-x", type=int, default=512, help="裁剪窗口水平中心")
    parser.add_argument("--target", type=int, default=192, help="输出头像边长")
    args = parser.parse_args()

    os.makedirs(args.out, exist_ok=True)
    names = sorted(n[:-4] for n in os.listdir(args.stage) if n.endswith(".png"))
    done = 0
    for hid in names:
        src = os.path.join(args.stage, hid + ".png")
        dst = os.path.join(args.out, hid + ".png")
        if os.path.exists(dst) and os.path.getsize(dst) > 2000:
            continue
        with Image.open(src) as im:
            im = im.convert("RGB")
            w, h = im.size
            scale = w / 1024.0
            side = int(args.size * scale)
            top = int(args.top * scale)
            cx = int(args.center_x * scale)
            left = max(0, min(w - side, cx - side // 2))
            box = (left, max(0, min(h - side, top)), left + side, max(0, min(h - side, top)) + side)
            crop = im.crop(box).resize((args.target, args.target), Image.LANCZOS)
            crop.save(dst, "PNG", optimize=True)
        done += 1
    print("裁出 %d 张头像 -> %s" % (done, args.out))


if __name__ == "__main__":
    main()
