#!/usr/bin/env python3
"""把 ui atlas 里的霓虹青描边换成暗金国风描边；只改像素，尺寸与九宫格 border 不变。"""

from pathlib import Path

from PIL import Image


ATLAS = Path(__file__).resolve().parents[3] / "app" / "assets" / "bundles" / "ui" / "atlas"
FRAMES = {
    "panel-main.png", "panel-dialog.png", "btn-primary.png", "btn-normal.png",
    "btn-disabled.png", "title-bar.png", "hud-bar.png", "tabbar.png",
    "badge-slot.png", "red-dot.png", "texture-plain.png",
    "card-r0.png", "card-r4.png", "card-r5.png", "card-r6.png",
}


def warmth(image: Image.Image) -> Image.Image:
    image = image.convert("RGBA")
    pixels = image.load()
    for y in range(image.height):
        for x in range(image.width):
            red, green, blue, alpha = pixels[x, y]
            if green > 130 and blue > 130 and green > red + 35 and blue > red + 35:
                # 霓虹青 -> 暗金
                pixels[x, y] = (140, 116, 66, alpha)
            elif green > 80 and blue > 80 and green > red + 18 and blue > red + 18:
                pixels[x, y] = (110, 92, 54, alpha)
    return image.convert("P", palette=Image.Palette.ADAPTIVE, colors=64)


def deep_red(image: Image.Image) -> Image.Image:
    """主按钮：暗红底 + 描金边，替掉原来的亮黄塑料感。"""
    image = image.convert("RGBA")
    pixels = image.load()
    for y in range(image.height):
        for x in range(image.width):
            red, green, blue, alpha = pixels[x, y]
            if red > 150 and green > 110 and blue < 140:
                # 原亮黄渐变 -> 暗红渐变（保留明暗层次）
                factor = 0.45 + 0.25 * (green / 255)
                pixels[x, y] = (int(150 * factor + 60), int(46 * factor + 18), int(36 * factor + 14), alpha)
    return image.convert("P", palette=Image.Palette.ADAPTIVE, colors=64)


def main() -> None:
    for name in sorted(FRAMES):
        path = ATLAS / name
        before = Image.open(path)
        after = deep_red(before) if name == "btn-primary.png" else warmth(before)
        after.save(path, optimize=True)
        print(f"{path.name}: {before.size} -> {after.size}")


if __name__ == "__main__":
    main()
