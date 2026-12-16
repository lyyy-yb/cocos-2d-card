#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
页面底图装包：把生成到暂存区的三张页面原画压成 JPEG 装进 ui bundle。

为什么存 JPEG：这三张是全屏底图，单张 PNG 1.5MB，三张就 4.5MB，
整包预算（20MB）会被一张底图吃掉。JPEG q82 单张约 200KB，
且体积门禁对单张背景有 300KB 的硬线（tools/asset-pipeline/check-sgcity-size.cjs）。

为什么不缩尺寸：页面按 750 宽铺，底图生成的是 768 宽，等比覆盖时不放大也不裁切。

用法：
    python tools/asset-pipeline/sgcity/install-ink-bg.py [--dry]
"""
import argparse
import hashlib
import io
import json
import os
import sys

from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
STAGE = os.environ.get("SGCITY_BG_STAGE", "E:/youxiworkspace/_tmp/sg-hero-figure/bg")
ATLAS = os.path.join(ROOT, "app", "assets", "bundles", "ui", "atlas")
MANIFEST = os.path.join(ROOT, "doc", "assets", "asset-manifest.json")
BUDGET_BYTES = 300 * 1024
TAGS = ["bg-hero-hall", "bg-formation-yard", "bg-war-room", "bg-tavern-hall"]


def uuid_for(key: str) -> str:
    hexs = hashlib.sha256(("sgcity-inkbg:" + key).encode("utf-8")).hexdigest()[:32]
    return "%s-%s-4%s-a%s-%s" % (hexs[0:8], hexs[8:12], hexs[13:16], hexs[17:20], hexs[20:32])


def image_meta(uuid: str, display_name: str) -> dict:
    return {
        "ver": "1.0.27", "importer": "image", "imported": True, "uuid": uuid,
        "files": [".jpg", ".json"],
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


def encode_jpeg(im: Image.Image, quality: int) -> bytes:
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=quality, optimize=True, progressive=False)
    return buf.getvalue()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry", action="store_true", help="只统计不落盘")
    args = parser.parse_args()

    with open(MANIFEST, "r", encoding="utf-8") as fh:
        manifest = json.load(fh)
    manifest.setdefault("ui", {})

    total = 0
    for tag in TAGS:
        src = os.path.join(STAGE, "%s.png" % tag)
        if not os.path.exists(src):
            print("[install-ink-bg] 跳过（未生成）：%s" % tag)
            continue
        with Image.open(src) as raw:
            im = raw.convert("RGB")
        quality = 82
        data = encode_jpeg(im, quality)
        while len(data) > BUDGET_BYTES and quality > 55:
            quality -= 5
            data = encode_jpeg(im, quality)
        dest = os.path.join(ATLAS, "%s.jpg" % tag)
        if not args.dry:
            with open(dest, "wb") as fh:
                fh.write(data)
            meta_path = dest + ".meta"
            if not os.path.exists(meta_path):
                with open(meta_path, "w", encoding="utf-8") as fh:
                    json.dump(image_meta(uuid_for(tag + ".jpg"), tag), fh, ensure_ascii=False, indent=2)
                    fh.write("\n")
        digest = hashlib.sha256(data).hexdigest()
        manifest["ui"][tag] = {
            "path": "ui/atlas/%s.jpg" % tag,
            "bytes": len(data),
            "sha256": digest,
            "source": "ai",
        }
        total += len(data)
        print("[install-ink-bg] %s：%dKB（q%d，%dx%d）"
              % (tag, len(data) // 1024, quality, im.width, im.height))

    if not args.dry:
        with open(MANIFEST, "w", encoding="utf-8") as fh:
            json.dump(manifest, fh, ensure_ascii=False, indent=2)
            fh.write("\n")
    print("[install-ink-bg] 三张底图合计 %.2fMB" % (total / 1024.0 / 1024.0))
    return 0


if __name__ == "__main__":
    sys.exit(main())
