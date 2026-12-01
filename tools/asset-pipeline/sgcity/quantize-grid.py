#!/usr/bin/env python3
"""《三国模拟城池》sg4c-6 切片地图素材量化。

按 doc/contracts/sgcity-grid.md §10 的尺寸把原图缩到目标尺寸，转 webp，
二分搜索质量使单张 ≤ 60KB；输出到 bundles/config 之外的独立目录，由脚本落包。

用法：
  py tools/asset-pipeline/sgcity/quantize-grid.py \
      --raw E:/youxiworkspace/.workbuddy/art-review/sg4c-6/raw \
      --out app/assets/bundles/config/grid \
      --manifest app/assets/bundles/config/sgcity-grid-assets.json
"""
import argparse
import io
import json
from pathlib import Path

from PIL import Image

# 与契约 §10 一致：文件名（不含扩展名）→ 目标像素尺寸
TARGETS = {
    "sgcity-grid-battle": (96, 96),
    "sgcity-grid-elite": (96, 96),
    "sgcity-grid-event": (96, 96),
    "sgcity-grid-chest": (96, 96),
    "sgcity-grid-mine": (96, 96),
    "sgcity-grid-herb": (96, 96),
    "sgcity-grid-forage": (96, 96),
    "sgcity-grid-boss": (128, 128),
    "sgcity-grid-entry": (96, 96),
    "sgcity-fog": (64, 64),
    "sgcity-item-torch": (96, 96),
    "sgcity-item-scroll": (96, 96),
    "sgcity-item-tent": (96, 96),
}
MAX_BYTES = 60 * 1024


def encode(im, quality):
    buf = io.BytesIO()
    im.save(buf, format="WEBP", quality=quality, method=6)
    return buf.getvalue()


def quantize(src: Path, dst: Path, size, max_bytes):
    im = Image.open(src).convert("RGB")
    im = im.resize(size, Image.LANCZOS)
    # 二分找最大可用质量；质量下限 30 时仍超则再降采样色阶。
    lo, hi, best = 30, 95, None
    while lo <= hi:
        mid = (lo + hi) // 2
        data = encode(im, mid)
        if len(data) <= max_bytes:
            best = (mid, data)
            lo = mid + 1
        else:
            hi = mid - 1
    if best is None:
        data = encode(im, 30)
        best = (30, data)
    dst.write_bytes(best[1])
    return best[0], len(best[1])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--manifest", required=True)
    args = ap.parse_args()

    raw = Path(args.raw)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    log_path = Path(__file__).parent / "grid-generation-log.json"
    log = json.loads(log_path.read_text(encoding="utf-8")) if log_path.exists() else {"outputs": {}}

    manifest = {"game": "三国模拟城池", "batch": "sg4c-6", "source": "local-h3-image", "assets": {}}
    violations = []
    for stem, size in TARGETS.items():
        src = raw / f"{stem}.png"
        if not src.exists():
            violations.append(f"缺少原图：{stem}")
            continue
        dst = out / f"{stem}.webp"
        quality, nbytes = quantize(src, dst, size, MAX_BYTES)
        entry = log.get("outputs", {}).get(f"{stem}.png", {})
        manifest["assets"][stem] = {
            "file": f"grid/{stem}.webp",
            "width": size[0],
            "height": size[1],
            "bytes": nbytes,
            "webpQuality": quality,
            "seed": entry.get("seed"),
            "promptSha256": entry.get("promptSha256"),
            "sourceSha256": entry.get("sha256"),
        }
        if nbytes > MAX_BYTES:
            violations.append(f"{stem} 量化后 {nbytes}B > {MAX_BYTES}B")
        print(f"  {stem}.webp {size[0]}x{size[1]} q={quality} {nbytes//1024}KB")

    Path(args.manifest).write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if violations:
        for v in violations:
            print("  [VIOLATION]", v)
        return 2
    print(f"[sg4c-6] 量化完成 {len(manifest['assets'])} 张，0 违规，清单 {args.manifest}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
