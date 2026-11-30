#!/usr/bin/env python
"""波 4b Spine 肢体分层 PoC：路线 B「整图抠件」（关羽 10001）。

从 10001 全身 A-pose 整图中抠出左右臂、左右腿四个透明 PNG，
并输出一张叠加旋转肢体后的预览，证明四肢可作为独立贴图驱动。
"""
import json
import time
from collections import deque
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[3]
SRC = ROOT / "doc" / "assets" / "spine" / "wholes" / "10001-full.png"
OUT = ROOT / "doc" / "assets" / "spine-poc" / "10001" / "mask-route"
PIECES = ROOT / "doc" / "assets" / "spine" / "pieces" / "10001"
OUT.mkdir(parents=True, exist_ok=True)

# 坐标基于 1024×1024 整图；polygon 为裁切框内的相对坐标，用来切掉相邻的躯干/另一条肢体。
PARTS = {
    "arm-l": {
        "box": (290, 245, 395, 555),
        "poly": [(0, 10), (100, 0), (95, 130), (80, 250), (60, 310), (15, 305), (0, 210)],
        "pivot": (50, 20), "rotate": 25,
    },
    "arm-r": {
        "box": (630, 245, 735, 555),
        "poly": [(15, 0), (105, 10), (105, 210), (90, 305), (40, 310), (15, 250), (0, 130)],
        "pivot": (55, 20), "rotate": -25,
    },
    "leg-l": {
        "box": (300, 690, 455, 1010),
        "poly": [(10, 0), (150, 0), (145, 180), (120, 320), (35, 320), (5, 180)],
        "pivot": (75, 15), "rotate": 10,
    },
    "leg-r": {
        "box": (565, 690, 720, 1010),
        "poly": [(10, 0), (145, 0), (155, 180), (120, 320), (35, 320), (10, 180)],
        "pivot": (75, 15), "rotate": -10,
    },
}


def background_alpha(crop):
    """只把与边框连通的近白像素抠成透明，保留护甲内部的高光。"""
    w, h = crop.size
    src = crop.load()
    alpha = Image.new("L", (w, h), 255)
    dst = alpha.load()
    queue = deque()
    for x in range(w):
        for y in (0, h - 1):
            r, g, b = src[x, y][:3]
            if min(r, g, b) >= 245:
                queue.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            r, g, b = src[x, y][:3]
            if min(r, g, b) >= 245:
                queue.append((x, y))
    while queue:
        x, y = queue.popleft()
        if not (0 <= x < w and 0 <= y < h) or dst[x, y] == 0:
            continue
        dst[x, y] = 0
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and dst[nx, ny] == 255:
                r, g, b = src[nx, ny][:3]
                if min(r, g, b) >= 245:
                    queue.append((nx, ny))
    return alpha.filter(ImageFilter.GaussianBlur(0.6))


def main():
    t0 = time.time()
    whole = Image.open(SRC).convert("RGBA")
    manifest = {"source": SRC.relative_to(ROOT).as_posix(), "parts": {}}
    pieces = {}
    for name, spec in PARTS.items():
        crop = whole.crop(spec["box"])
        alpha = Image.new("L", crop.size, 0)
        base_alpha = background_alpha(crop)
        poly_mask = Image.new("L", crop.size, 0)
        ImageDraw.Draw(poly_mask).polygon(spec["poly"], fill=255)
        alpha.paste(base_alpha, (0, 0), poly_mask)
        crop.putalpha(alpha)
        dest = OUT / (name + ".png")
        crop.save(dest)
        pieces[name] = crop
        manifest["parts"][name] = {
            "box": list(spec["box"]),
            "polygon": spec["poly"],
            "pivot": list(spec["pivot"]),
            "rotateDeg": spec["rotate"],
            "size": list(crop.size),
            "file": dest.relative_to(ROOT).as_posix(),
        }

    # 预览：现有四层切件作底，叠上旋转后的独立肢体，直接看“肢体可动”。
    canvas = Image.new("RGBA", (417, 994), (24, 27, 34, 255))
    head = Image.open(PIECES / "head.png").convert("RGBA")
    torso = Image.open(PIECES / "torso.png").convert("RGBA")
    lower = Image.open(PIECES / "lower.png").convert("RGBA")
    canvas.alpha_composite(lower, (0, 497))
    canvas.alpha_composite(torso, (0, 139))
    canvas.alpha_composite(head, (0, 0))
    bbox_x, bbox_y = 295, 12
    for name, spec in PARTS.items():
        piece = pieces[name]
        px, py, _, _ = spec["box"]
        px -= bbox_x
        py -= bbox_y
        pivot = (spec["pivot"][0], spec["pivot"][1])
        rotated = piece.rotate(spec["rotate"], resample=Image.BICUBIC, expand=True, center=pivot)
        canvas.alpha_composite(rotated, (px - pivot[0], py - pivot[1]))
    preview = OUT / "preview-limb-pose.png"
    canvas.convert("RGB").save(preview)

    # 只显示四个透明件的旋转姿态，避免与原 A-pose 底图的四肢重叠干扰判断。
    limb_only = Image.new("RGBA", (417, 994), (24, 27, 34, 255))
    for name, spec in PARTS.items():
        piece = pieces[name]
        px, py, _, _ = spec["box"]
        px -= bbox_x
        py -= bbox_y
        pivot = (spec["pivot"][0], spec["pivot"][1])
        rotated = piece.rotate(spec["rotate"], resample=Image.BICUBIC, expand=True, center=pivot)
        limb_only.alpha_composite(rotated, (px - pivot[0], py - pivot[1]))
    limb_only.convert("RGB").save(OUT / "preview-limb-only.png")

    # 四个部件平铺图，便于人工目检抠图质量。
    sheet = Image.new("RGBA", (4 * 130, 340), (255, 255, 255, 255))
    for i, (name, piece) in enumerate(pieces.items()):
        thumb = piece.copy()
        thumb.thumbnail((120, 320))
        sheet.alpha_composite(thumb, (i * 130 + 5, 10))
    sheet.convert("RGB").save(OUT / "pieces-sheet.png")

    manifest["preview"] = preview.relative_to(ROOT).as_posix()
    manifest["previewLimbOnly"] = (OUT / "preview-limb-only.png").relative_to(ROOT).as_posix()
    manifest["piecesSheet"] = (OUT / "pieces-sheet.png").relative_to(ROOT).as_posix()
    manifest["elapsedMs"] = int((time.time() - t0) * 1000)
    (OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[mask-route] 4/4 部件，耗时 {manifest['elapsedMs']}ms")


if __name__ == "__main__":
    main()
