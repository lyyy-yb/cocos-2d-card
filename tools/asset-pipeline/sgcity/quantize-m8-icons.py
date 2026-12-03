#!/usr/bin/env python3
"""把 M8 角色图标量化到 96×96 WebP，压回微信包体预算。"""
import io
import json
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
STAGE = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("E:/youxiworkspace/.workbuddy/art-review/m8/icon")
DEST = ROOT / "app" / "assets" / "bundles" / "role"
MANIFEST = ROOT / "doc" / "assets" / "asset-manifest.json"
RUNTIME = ROOT / "app" / "assets" / "bundles" / "config" / "asset-manifest.json"
MAX_BYTES = 24 * 1024


def encode(im, quality):
    buf = io.BytesIO()
    im.save(buf, format="WEBP", quality=quality, method=6)
    return buf.getvalue()


def quantize(src):
    im = Image.open(src).convert("RGB").resize((96, 96), Image.LANCZOS)
    lo, hi, best = 30, 90, None
    while lo <= hi:
        mid = (lo + hi) // 2
        data = encode(im, mid)
        if len(data) <= MAX_BYTES:
            best = (mid, data)
            lo = mid + 1
        else:
            hi = mid - 1
    if best is None:
        best = (30, encode(im, 30))
    return best


def main():
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    roles = manifest.setdefault("roles", {})
    converted = 0
    saved = 0
    for art_id, entry in sorted(roles.items(), key=lambda pair: str(pair[0])):
        icon = entry.get("icon")
        if not icon or not str(icon).endswith(".png"):
            continue
        src = ROOT / "app" / "assets" / "bundles" / str(icon)
        if not src.exists():
            continue
        quality, data = quantize(src)
        dest_dir = DEST / art_id
        dest_dir.mkdir(parents=True, exist_ok=True)
        png = src
        before = png.stat().st_size if png.exists() else 0
        webp = dest_dir / "icon.webp"
        webp.write_bytes(data)
        if png.exists():
            png.unlink()
        meta_path = dest_dir / "icon.png.meta"
        if meta_path.exists():
            meta_path.unlink()
        # 使用既有 imageMeta 结构，但把 redirect/files 指向 webp。
        meta_path = dest_dir / "icon.webp.meta"
        if not meta_path.exists():
            meta_path.write_text(json.dumps({
                "ver": "1.0.27", "importer": "image", "imported": True,
                "uuid": meta_path.stem + "-m8", "files": [".json", ".webp"],
                "subMetas": {}, "userData": {"type": "texture", "hasAlpha": False}
            }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        entry = roles[art_id]
        entry["icon"] = f"role/{art_id}/icon.webp"
        entry["iconBytes"] = len(data)
        entry["iconPlaceholder"] = False
        entry["iconSource"] = "ai-webp"
        saved += max(0, before - len(data))
        converted += 1
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    runtime = {"version": manifest.get("version"), "contractVersion": manifest.get("contractVersion"), "roles": {}, "skills": manifest.get("skills", {})}
    for key, entry in roles.items():
        runtime["roles"][key] = {
            "icon": entry.get("icon"), "card": entry.get("card"), "battle": entry.get("battle"),
            "placeholder": entry.get("placeholder"), "source": entry.get("source"),
        }
    RUNTIME.write_text(json.dumps(runtime, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[quantize-m8] {converted} 张 WebP，节省 {saved/1024/1024:.2f}MB")


if __name__ == "__main__":
    main()
