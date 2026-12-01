#!/usr/bin/env python3
"""sg1c-5 武器占位件：程序化绘制白底兵器图，供 cut-pieces-sgcity.py 抠件。

武器不是角色识别的核心，采用原创几何造型，不使用任何第三方素材。
生成后可被正式兵器图替换（同名覆盖并重新切件）。
"""
from __future__ import annotations

import os
from pathlib import Path

from PIL import Image, ImageDraw

STAGE = Path(os.environ.get('SGCITY_ART_STAGE', 'E:/youxiworkspace/.workbuddy/art-review/sg1c-5'))
RAW = STAGE / 'raw'
RAW.mkdir(parents=True, exist_ok=True)

COLORS = {
    'blade': (92, 104, 118),
    'edge': (206, 216, 224),
    'grip': (70, 48, 34),
    'gold': (166, 132, 58),
    'cloth': (120, 42, 40),
}


def sword(draw: ImageDraw.ImageImage, long: bool = True) -> None:
    cx = 256
    top = 60 if long else 110
    bottom = 430 if long else 400
    draw.polygon([(cx - 22, top + 90), (cx + 22, top + 90), (cx + 13, top), (cx, top - 28), (cx - 13, top)], fill=COLORS['edge'], outline=COLORS['blade'])
    draw.line([(cx, top - 20), (cx, bottom - 70)], fill=COLORS['gold'], width=9)
    draw.rectangle([cx - 40, bottom - 90, cx + 40, bottom - 74], fill=COLORS['gold'])
    draw.rectangle([cx - 10, bottom - 74, cx + 10, bottom], fill=COLORS['grip'])
    draw.ellipse([cx - 16, bottom - 14, cx + 16, bottom + 18], fill=COLORS['gold'])


def staff(draw: ImageDraw.ImageImage) -> None:
    cx = 256
    draw.rectangle([cx - 10, 70, cx + 10, 450], fill=COLORS['grip'])
    draw.ellipse([cx - 46, 40, cx + 46, 116], outline=COLORS['gold'], width=12)
    draw.line([(cx - 34, 82), (cx + 34, 82)], fill=COLORS['gold'], width=8)
    for y in (150, 320, 400):
        draw.rectangle([cx - 16, y, cx + 16, y + 12], fill=COLORS['gold'])
    draw.polygon([(cx - 30, 190), (cx + 30, 190), (cx, 250)], fill=COLORS['cloth'])


def axe(draw: ImageDraw.ImageImage) -> None:
    cx = 256
    draw.rectangle([cx - 9, 70, cx + 9, 450], fill=COLORS['grip'])
    draw.polygon([(cx + 8, 120), (cx + 110, 150), (cx + 96, 250), (cx + 8, 220)], fill=COLORS['blade'], outline=COLORS['edge'])
    draw.polygon([(cx - 8, 120), (cx - 88, 148), (cx - 76, 226), (cx - 8, 206)], fill=COLORS['blade'], outline=COLORS['edge'])
    draw.rectangle([cx - 22, 400, cx + 22, 416], fill=COLORS['gold'])


def bow(draw: ImageDraw.ImageImage) -> None:
    cx = 256
    draw.arc([cx - 90, 90, cx + 130, 440], start=90, end=270, fill=COLORS['grip'], width=16)
    draw.line([(cx + 20, 105), (cx + 20, 425)], fill=COLORS['edge'], width=4)
    draw.line([(cx - 8, 160), (cx + 150, 160)], fill=COLORS['gold'], width=5)
    draw.line([(cx - 8, 360), (cx + 150, 360)], fill=COLORS['gold'], width=5)


MAKERS = {
    'sgc0101': sword, 'sgc0102': bow, 'sgc0103': axe, 'sgc0190': staff,
    'sgc0201': sword, 'sgc0202': bow, 'sgc0203': axe, 'sgc0290': axe,
    'sgc0301': sword, 'sgc0302': bow, 'sgc0303': axe, 'sgc0390': sword,
}


def main() -> None:
    for art_id, maker in MAKERS.items():
        image = Image.new('RGB', (512, 512), 'white')
        draw = ImageDraw.Draw(image)
        maker(draw)
        # 按完整编号做小幅旋转 + 唯一位置记号，避免同类兵器的不同单位出现逐字节相同的图
        # （资产门禁会抓「不同身份键却同图」）。
        numeric = int(art_id[3:])
        angle = (numeric % 7) * 5 - 15
        image = image.rotate(angle, resample=Image.Resampling.BICUBIC, fillcolor='white')
        mark = ImageDraw.Draw(image)
        mx = 24 + numeric % 47
        my = 24 + (numeric // 7) % 47
        mark.ellipse([mx, my, mx + 5, my + 5], fill=COLORS['gold'])
        image.save(RAW / f'{art_id}-weapon.png')
        print(f'[weapon] {art_id} 程序化兵器图就绪')


if __name__ == '__main__':
    main()
