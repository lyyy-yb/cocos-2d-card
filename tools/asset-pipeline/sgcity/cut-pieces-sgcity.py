#!/usr/bin/env python3
"""sg1c-5 怪物整图切件：白底 A-pose 整图 -> 四片透明件 + 切层清单。

沿用 tools/asset-pipeline/spine/cut-pieces.py 的切层比例与去白底算法，
但输入/输出改到仓库外暂存目录，避免触碰不属于内容线的 doc/assets/spine。
"""
from __future__ import annotations

import json
import os
from collections import deque
from pathlib import Path

from PIL import Image

STAGE = Path(os.environ.get('SGCITY_ART_STAGE', 'E:/youxiworkspace/.workbuddy/art-review/sg1c-5'))
RAW = STAGE / 'raw'
PIECES = STAGE / 'pieces'

SLICES = {
    'head': (0.00, 0.20),
    'torso': (0.14, 0.56),
    'lower': (0.50, 1.00),
}
# 谋士型 Boss 持短兵器，武将型持长兵器；与 template-general/strategist 的骨架尺度匹配。
SHORT_WEAPON = {'sgc0190', 'sgc0390', 'sgc0102', 'sgc0302'}


def alpha_from_white(img: Image.Image) -> Image.Image:
    """只删与边界连通的近白区，人物内部白色高光保留。"""
    img = img.convert('RGBA')
    w, h = img.size
    px = img.load()
    near_white = bytearray(w * h)
    for y in range(h):
        for x in range(w):
            r, g, b, _ = px[x, y]
            if min(r, g, b) >= 235:
                near_white[y * w + x] = 1
    outside = bytearray(w * h)
    dq = deque()
    for x in range(w):
        for y in (0, h - 1):
            if near_white[y * w + x] and not outside[y * w + x]:
                outside[y * w + x] = 1
                dq.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if near_white[y * w + x] and not outside[y * w + x]:
                outside[y * w + x] = 1
                dq.append((x, y))
    while dq:
        x, y = dq.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h and near_white[ny * w + nx] and not outside[ny * w + nx]:
                outside[ny * w + nx] = 1
                dq.append((nx, ny))
    for y in range(h):
        for x in range(w):
            r, g, b, _ = px[x, y]
            if outside[y * w + x]:
                px[x, y] = (r, g, b, 0)
            elif near_white[y * w + x]:
                px[x, y] = (r, g, b, 90)
    return img


def cut_one(art_id: str) -> None:
    src = alpha_from_white(Image.open(RAW / f'{art_id}-full.png'))
    bbox = src.split()[3].getbbox()
    if bbox is None:
        raise ValueError(f'{art_id} 整图没有可切内容（白底去除后为空）')
    x0, y0, x1, y1 = bbox
    bh = y1 - y0
    out_dir = PIECES / art_id
    out_dir.mkdir(parents=True, exist_ok=True)

    manifest = {
        'role': art_id,
        'source': f'raw/{art_id}-full.png',
        'bboxPx': [x0, y0, x1, y1],
        'contentAspect': round((x1 - x0) / bh, 4),
        'slices': {},
    }
    for name, (f0, f1) in SLICES.items():
        sy0 = int(y0 + bh * f0)
        sy1 = int(y0 + bh * f1 + (6 if f1 < 1 else 0))
        crop = src.crop((x0, sy0, x1, sy1))
        crop.save(out_dir / f'{name}.png')
        cy = y0 + bh * (f0 + f1) / 2
        manifest['slices'][name] = {
            'piece': f'{name}.png',
            'cropY': [sy0, sy1],
            'centerFromBottomFrac': round((y1 - cy) / bh, 4),
            'heightFrac': round(f1 - f0, 4),
        }

    wsrc = alpha_from_white(Image.open(RAW / f'{art_id}-weapon.png'))
    wb = wsrc.split()[3].getbbox()
    if wb is None:
        raise ValueError(f'{art_id} 武器图没有可切内容')
    wcrop = wsrc.crop(wb)
    wcrop.save(out_dir / 'weapon.png')
    manifest['weapon'] = {
        'piece': 'weapon.png',
        'bboxPx': list(wb),
        'targetHeightUnits': 120 if art_id in SHORT_WEAPON else 180,
        'aspect': round(wcrop.width / wcrop.height, 4),
    }
    (out_dir / 'slices-manifest.json').write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'[slice] {art_id} bbox={bbox} 四件就绪')


def main() -> None:
    ids = sorted(p.name.replace('-full.png', '') for p in RAW.glob('sgc*-full.png'))
    if not ids:
        raise SystemExit('raw 目录没有 sgc*-full.png，请先跑 gen-local.cjs')
    for art_id in ids:
        cut_one(art_id)


if __name__ == '__main__':
    main()
