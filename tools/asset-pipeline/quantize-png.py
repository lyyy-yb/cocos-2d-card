#!/usr/bin/env python3
"""《三国模拟城池》PNG-8 量化与 1:1 对照工具。

优先 libimagequant；当前 Pillow 若未带它，则使用支持 RGBA 的 FASTOCTREE。
默认输出到新目录；只有显式 --in-place 才替换原件，并强制要求 --backup。
"""
import argparse
import json
from pathlib import Path
import shutil
from PIL import Image, features


def parse_args():
    p = argparse.ArgumentParser(description="PNG 256 色量化、体积报告与局部对照")
    p.add_argument("inputs", nargs="+", help="PNG 文件或目录，可多个")
    p.add_argument("--base", required=True, help="计算相对路径的共同根目录")
    p.add_argument("--out", required=True, help="量化输出目录；in-place 时仍用于报告索引")
    p.add_argument("--colors", type=int, default=256)
    p.add_argument("--in-place", action="store_true")
    p.add_argument("--backup", help="替换前原件归档目录，必须在仓库外")
    p.add_argument("--compare-limit", type=int, default=16)
    return p.parse_args()


def files_of(inputs):
    files = []
    for raw in inputs:
        p = Path(raw).resolve()
        if p.is_dir():
            files.extend(x for x in p.rglob("*.png") if x.is_file())
        elif p.is_file() and p.suffix.lower() == ".png":
            files.append(p)
        else:
            raise FileNotFoundError(raw)
    return sorted(set(files), key=lambda x: str(x).lower())


def quantize(image, colors):
    if image.mode == "P":
        return None, "already-indexed"
    rgba = image.convert("RGBA")
    if features.check_feature("libimagequant"):
        return rgba.quantize(colors=colors, method=Image.Quantize.LIBIMAGEQUANT), "libimagequant"
    # FASTOCTREE 是 Pillow 中唯一无需额外库且保留透明通道的量化路径。
    return rgba.quantize(colors=colors, method=Image.Quantize.FASTOCTREE), "pillow-fastoctree"


def comparison(before, after, dest):
    rgba = before.convert("RGBA")
    alpha_box = rgba.getchannel("A").getbbox()
    box = alpha_box or (0, 0, rgba.width, rgba.height)
    cx, cy = (box[0] + box[2]) // 2, (box[1] + box[3]) // 2
    side = min(256, rgba.width, rgba.height)
    left = max(0, min(rgba.width - side, cx - side // 2))
    top = max(0, min(rgba.height - side, cy - side // 2))
    crop_box = (left, top, left + side, top + side)
    a = rgba.crop(crop_box)
    b = after.convert("RGBA").crop(crop_box)
    canvas = Image.new("RGBA", (side * 2 + 8, side), (40, 40, 40, 255))
    canvas.paste(a, (0, 0))
    canvas.paste(b, (side + 8, 0))
    canvas.save(dest)


def main():
    args = parse_args()
    if not 2 <= args.colors <= 256:
        raise ValueError("colors 必须在 2..256")
    base = Path(args.base).resolve()
    out = Path(args.out).resolve()
    backup = Path(args.backup).resolve() if args.backup else None
    if args.in_place and backup is None:
        raise ValueError("--in-place 必须同时指定仓库外 --backup")
    if backup and (backup == base or base in backup.parents):
        raise ValueError("原件备份不得放在仓库内")
    out.mkdir(parents=True, exist_ok=True)
    compare_dir = out / "compare-1to1"
    compare_dir.mkdir(parents=True, exist_ok=True)
    records = []
    skipped = 0
    compared = 0
    for src in files_of(args.inputs):
        rel = src.relative_to(base)
        before_bytes = src.stat().st_size
        with Image.open(src) as image:
            image.load()
            converted, method = quantize(image, args.colors)
            if converted is None:
                skipped += 1
                records.append({"path": rel.as_posix(), "beforeBytes": before_bytes,
                                "afterBytes": before_bytes, "status": "skipped-indexed"})
                continue
            dst = src if args.in_place else out / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            if args.in_place:
                archived = backup / rel
                archived.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, archived)
            converted.save(dst, format="PNG", optimize=True)
            if compared < args.compare_limit:
                comparison(image, converted, compare_dir / (rel.as_posix().replace("/", "__") + ".png"))
                compared += 1
        after_bytes = dst.stat().st_size
        records.append({"path": rel.as_posix(), "beforeBytes": before_bytes,
                        "afterBytes": after_bytes, "method": method,
                        "savedBytes": before_bytes - after_bytes,
                        "output": str(dst)})
    quantized = [r for r in records if "afterBytes" in r and r.get("status") != "skipped-indexed"]
    report = {
        "fileCount": len(records),
        "quantizedCount": len(quantized),
        "skippedIndexed": skipped,
        "beforeBytes": sum(r["beforeBytes"] for r in records),
        "afterBytes": sum(r["afterBytes"] for r in records),
        "inPlace": args.in_place,
        "backup": str(backup) if backup else None,
        "visualReview": "pending",
        "files": records,
    }
    report["savedBytes"] = report["beforeBytes"] - report["afterBytes"]
    report["ratioPermille"] = round(report["afterBytes"] * 1000 / report["beforeBytes"]) if report["beforeBytes"] else 0
    (out / "quantize-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    lines = ["# PNG 量化试跑报告", "", "> 1:1 对照图在 compare-1to1/；视觉验收状态默认为 pending。", "",
             f"- 文件：{report['quantizedCount']} 量化 / {report['skippedIndexed']} 跳过",
             f"- 原始：{report['beforeBytes']} 字节", f"- 量化后：{report['afterBytes']} 字节",
             f"- 剩余体积千分比：{report['ratioPermille']}", f"- 原件备份：{report['backup'] or '未替换原件'}", "",
             "| 文件 | 原始 | 量化后 | 方法 |", "|---|---:|---:|---|"]
    for r in records:
        lines.append(f"| {r['path']} | {r['beforeBytes']} | {r['afterBytes']} | {r.get('method', 'skipped')} |")
    (out / "quantize-report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(json.dumps({k: v for k, v in report.items() if k != "files"}, ensure_ascii=False, indent=2))
    print(f"报告：{out / 'quantize-report.md'}")


if __name__ == "__main__":
    main()
