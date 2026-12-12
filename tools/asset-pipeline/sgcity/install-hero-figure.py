#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
武将立绘装包：把生成到暂存区的立绘 PNG 压成 webp 装进 role bundle，
并同步 doc/assets/asset-manifest.json 与 config bundle 的运行时清单。

为什么压成 webp：立绘源图是 384×576 的 PNG，单张约 400KB，180 张就是 70MB，
整包预算（20MB）根本放不下。webp q72 单张约 12KB，180 张约 2.2MB。

为什么缩到 256×384：详情页大图按 200×300 显示、编队卡按 84×126 显示，
256×384 足够覆盖两者且不用放大——放大会把画压糊。

用法：
    python tools/asset-pipeline/sgcity/install-hero-figure.py [--dry] [--quality 72]
"""
import argparse
import hashlib
import json
import os
import sys

from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
STAGE = os.environ.get("SGCITY_FIGURE_STAGE", "E:/youxiworkspace/_tmp/sg-hero-figure/stage/figure")
ROLE = os.path.join(ROOT, "app", "assets", "bundles", "role")
CONFIG = os.path.join(ROOT, "app", "assets", "bundles", "config")
MANIFEST = os.path.join(ROOT, "doc", "assets", "asset-manifest.json")
RUNTIME_MANIFEST = os.path.join(CONFIG, "asset-manifest.json")
HERO_JSON = os.path.join(ROOT, "shared-config", "sgcity", "hero.json")
TARGET_W, TARGET_H = 256, 384


def uuid_for(key: str) -> str:
    """按名字派生稳定 uuid：重装同一张图不会换掉 Creator 里已有的引用。"""
    hexs = hashlib.sha256(("sgcity-figure:" + key).encode("utf-8")).hexdigest()[:32]
    return "%s-%s-4%s-a%s-%s" % (hexs[0:8], hexs[8:12], hexs[13:16], hexs[17:20], hexs[20:32])


def dir_meta(name: str) -> dict:
    return {"ver": "1.2.0", "importer": "directory", "imported": True,
            "uuid": uuid_for(name + ".dir"), "files": [], "subMetas": {}, "userData": {}}


def image_meta(uuid: str, display_name: str, ext: str) -> dict:
    return {
        "ver": "1.0.27", "importer": "image", "imported": True, "uuid": uuid,
        "files": [".json", ext],
        "subMetas": {
            "6c48a": {
                "importer": "texture", "uuid": uuid + "@6c48a", "displayName": display_name,
                "id": "6c48a", "name": "texture",
                "userData": {
                    "wrapModeS": "repeat", "wrapModeT": "repeat", "minfilter": "linear",
                    "magfilter": "linear", "mipfilter": "none", "anisotropy": 0,
                    "isUuid": True, "imageUuidOrDatabaseUri": uuid, "visible": False,
                },
                "ver": "1.0.22", "imported": True, "files": [".json"], "subMetas": {},
            },
        },
        "userData": {"type": "texture", "fixAlphaTransparencyArtifacts": False,
                     "hasAlpha": False, "redirect": uuid + "@6c48a"},
    }


def write_json(path: str, value: dict, dry: bool) -> None:
    if dry:
        return
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(value, fh, ensure_ascii=False, indent=2)
        fh.write("\n")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry", action="store_true", help="只统计不落盘")
    parser.add_argument("--quality", type=int, default=72, help="webp 质量（默认 72）")
    args = parser.parse_args()

    with open(HERO_JSON, "r", encoding="utf-8") as fh:
        heroes = json.load(fh)
    if isinstance(heroes, dict):
        heroes = heroes.get("heroes", [])
    with open(MANIFEST, "r", encoding="utf-8") as fh:
        manifest = json.load(fh)
    manifest.setdefault("roles", {})

    installed = 0
    skipped = 0
    total_bytes = 0
    for hero in heroes:
        art_id = str(hero.get("artId") or hero.get("id"))
        src = os.path.join(STAGE, "%s.png" % hero["id"])
        if not os.path.exists(src):
            skipped += 1
            continue
        dest_dir = os.path.join(ROLE, art_id)
        dest = os.path.join(dest_dir, "figure.webp")
        if not args.dry:
            os.makedirs(dest_dir, exist_ok=True)
            dir_meta_path = os.path.join(ROLE, "%s.meta" % art_id)
            if not os.path.exists(dir_meta_path):
                write_json(dir_meta_path, dir_meta(art_id), args.dry)
            with Image.open(src) as im:
                im = im.convert("RGB")
                # 源图是 384×576，与目标同为 2:3，等比缩放不会变形。
                im = im.resize((TARGET_W, TARGET_H), Image.LANCZOS)
                im.save(dest, "WEBP", quality=args.quality, method=6)
            meta_path = dest + ".meta"
            if not os.path.exists(meta_path):
                write_json(meta_path, image_meta(uuid_for(art_id + "/figure.webp"), "figure", ".webp"), args.dry)
        data = open(dest, "rb").read() if os.path.exists(dest) else b""
        digest = hashlib.sha256(data).hexdigest()
        total_bytes += len(data)
        entry = manifest["roles"].get(art_id) or {}
        entry.update({
            "figure": "role/%s/figure.webp" % art_id,
            "figureBytes": len(data),
            "figureSha256": digest,
            "figurePlaceholder": False,
            "figureSource": "ai-webp",
        })
        manifest["roles"][art_id] = entry
        installed += 1

    # 运行时清单：只留客户端需要的字段。
    with open(RUNTIME_MANIFEST, "r", encoding="utf-8") as fh:
        runtime = json.load(fh)
    runtime.setdefault("roles", {})
    for art_id, entry in manifest["roles"].items():
        runtime["roles"][art_id] = {
            "icon": entry.get("icon"),
            "iconLocal": entry.get("icon") or None,
            "card": entry.get("card"),
            "battle": entry.get("battle"),
            "figure": entry.get("figure"),
            "placeholder": entry.get("placeholder"),
            "source": entry.get("source"),
        }

    write_json(MANIFEST, manifest, args.dry)
    write_json(RUNTIME_MANIFEST, runtime, args.dry)
    print("[install-hero-figure] 装入 %d 张立绘（跳过 %d 张未生成），总计 %.2fMB"
          % (installed, skipped, total_bytes / 1024.0 / 1024.0))
    return 0


if __name__ == "__main__":
    sys.exit(main())
