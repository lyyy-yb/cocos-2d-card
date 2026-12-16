#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
武将头像装包：把生成到暂存区的头像 PNG（脸特写）压成 webp 装进 role bundle，
覆盖 role/<artId>/icon.webp，并同步 doc/assets/asset-manifest.json 与 config bundle 的运行时清单。

为什么覆盖 icon 槽位而不是新增一档：icon 本来就是「头像（编队列表、酒馆候选卡、战斗头像条）」
这一档。覆盖后全站头像统一成脸，战斗页头像条也跟着与立绘对上；
立绘留在 figure 槽，两档不混（头像是脸、立绘是全身）。

为什么缩到 192×192：头像最大的用处是列表里的 38~116 见方，放大会把脸压糊；
192 足够覆盖还留了余量。webp q72 单张约 4~6KB，180 张约 0.9MB。

为什么要额外清理按武将 id 建的旧目录（默认开，--no-prune 可关）：
清单里武将条目有两套键——按 artId（10008）与按武将 id（H004）。运行时 roleAsset()
是「先按武将 id 查、再退回 artId」，所以 H004 键会先命中，它指向的却是 96×96 的
旧像素小人图（画的是另一个人）。这里把武将 id 键也指向同一张新脸（改数据、不改取材顺序），
旧小人图便没有任何引用，连同 .meta 与空目录一并清掉，避免包里留两套头像。

用法：
    python tools/asset-pipeline/sgcity/install-hero-face.py [--dry] [--quality 72] [--no-prune]
"""
import argparse
import hashlib
import json
import os
import sys

from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
STAGE = os.environ.get("SGCITY_FACE_STAGE", "E:/youxiworkspace/_tmp/sg-hero-figure/stage/face")
ROLE = os.path.join(ROOT, "app", "assets", "bundles", "role")
CONFIG = os.path.join(ROOT, "app", "assets", "bundles", "config")
MANIFEST = os.path.join(ROOT, "doc", "assets", "asset-manifest.json")
RUNTIME_MANIFEST = os.path.join(CONFIG, "asset-manifest.json")
HERO_JSON = os.path.join(ROOT, "shared-config", "sgcity", "hero.json")
TARGET_W, TARGET_H = 192, 192


def uuid_for(key: str) -> str:
    """按名字派生稳定 uuid：重装同一张图不会换掉 Creator 里已有的引用。"""
    hexs = hashlib.sha256(("sgcity-face:" + key).encode("utf-8")).hexdigest()[:32]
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


def remove_file(path: str) -> bool:
    """删一个文件及其 .meta；返回是否真的删了。"""
    removed = False
    if os.path.exists(path):
        os.remove(path)
        removed = True
    meta = path + ".meta"
    if os.path.exists(meta):
        os.remove(meta)
    return removed


def dir_has_content(path: str) -> bool:
    """目录里除了 .meta 之外还有没有资源。"""
    for name in os.listdir(path):
        if name.endswith(".meta"):
            continue
        return True
    return False


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry", action="store_true", help="只统计不落盘")
    parser.add_argument("--quality", type=int, default=72, help="webp 质量（默认 72）")
    parser.add_argument("--no-prune", action="store_true",
                        help="保留按武将 id 建的旧头像目录（默认清掉）")
    args = parser.parse_args()

    with open(HERO_JSON, "r", encoding="utf-8") as fh:
        heroes = json.load(fh)
    if isinstance(heroes, dict):
        heroes = heroes.get("heroes", [])
    with open(MANIFEST, "r", encoding="utf-8") as fh:
        manifest = json.load(fh)
    manifest.setdefault("roles", {})
    roles = manifest["roles"]

    installed = 0
    skipped = 0
    synced_keys = 0
    total_bytes = 0
    for hero in heroes:
        hero_id = str(hero["id"])
        art_id = str(hero.get("artId") or hero["id"])
        src = os.path.join(STAGE, "%s.png" % hero_id)
        if not os.path.exists(src):
            skipped += 1
            continue
        dest_dir = os.path.join(ROLE, art_id)
        dest = os.path.join(dest_dir, "icon.webp")
        if not args.dry:
            os.makedirs(dest_dir, exist_ok=True)
            dir_meta_path = os.path.join(ROLE, "%s.meta" % art_id)
            if not os.path.exists(dir_meta_path):
                write_json(dir_meta_path, dir_meta(art_id), args.dry)
            with Image.open(src) as im:
                im = im.convert("RGB")
                # 源图是 256x256 正方，与目标同比例，缩放不会变形。
                im = im.resize((TARGET_W, TARGET_H), Image.LANCZOS)
                im.save(dest, "WEBP", quality=args.quality, method=6)
            meta_path = dest + ".meta"
            if not os.path.exists(meta_path):
                write_json(meta_path,
                           image_meta(uuid_for(art_id + "/icon.webp"), "icon", ".webp"), args.dry)
        data = open(dest, "rb").read() if os.path.exists(dest) else b""
        digest = hashlib.sha256(data).hexdigest()
        total_bytes += len(data)
        rel = "role/%s/icon.webp" % art_id
        icon_fields = {
            "icon": rel,
            "iconBytes": len(data),
            "iconSha256": digest,
            "iconPlaceholder": False,
            "iconSource": "ai-webp",
            "iconLocal": rel,
        }
        entry = roles.get(art_id) or {}
        entry.update(icon_fields)
        roles[art_id] = entry
        # 武将 id 键也要指向同一张脸：runtime 取图先查武将 id 键，不改它就还吃旧小人图。
        if hero_id != art_id and hero_id in roles:
            roles[hero_id].update(icon_fields)
            synced_keys += 1
        installed += 1

    # 运行时清单：只留客户端需要的字段（头像与立绘分两档）。
    with open(RUNTIME_MANIFEST, "r", encoding="utf-8") as fh:
        runtime = json.load(fh)
    runtime.setdefault("roles", {})
    for key, entry in roles.items():
        runtime["roles"][key] = {
            "icon": entry.get("icon"),
            "iconLocal": entry.get("icon") or None,
            "card": entry.get("card"),
            "battle": entry.get("battle"),
            "figure": entry.get("figure"),
            "placeholder": entry.get("placeholder"),
            "source": entry.get("source"),
        }

    # 清理：按武将 id 建的旧头像目录。改完清单后它们已无任何引用。
    pruned_files = 0
    pruned_dirs = 0
    kept_dirs = 0
    if not args.no_prune:
        referenced = set()
        for entry in roles.values():
            for value in entry.values():
                if isinstance(value, str) and value.startswith("role/"):
                    referenced.add(value)
        for hero_id, art_id in hero_art_map(heroes).items():
            if hero_id == art_id:
                continue
            legacy_dir = os.path.join(ROLE, hero_id)
            if not os.path.isdir(legacy_dir):
                continue
            legacy_icon = os.path.join(legacy_dir, "icon.webp")
            rel = "role/%s/icon.webp" % hero_id
            if os.path.exists(legacy_icon) and rel not in referenced:
                remove_file(legacy_icon)
                pruned_files += 1
            if dir_has_content(legacy_dir):
                kept_dirs += 1
                continue
            if not args.dry:
                os.rmdir(legacy_dir)
                dir_meta_path = os.path.join(ROLE, "%s.meta" % hero_id)
                if os.path.exists(dir_meta_path):
                    os.remove(dir_meta_path)
            pruned_dirs += 1

    write_json(MANIFEST, manifest, args.dry)
    write_json(RUNTIME_MANIFEST, runtime, args.dry)
    print("[install-hero-face] 装入 %d 张头像（跳过 %d 张未生成），总计 %.2fMB"
          % (installed, skipped, total_bytes / 1024.0 / 1024.0))
    print("[install-hero-face] 同步武将 id 键 %d 条；清掉旧头像 %d 张、空目录 %d 个（保留 %d 个）"
          % (synced_keys, pruned_files, pruned_dirs, kept_dirs))
    return 0


def hero_art_map(heroes: list) -> dict:
    """武将 id -> artId。"""
    out = {}
    for hero in heroes:
        out[str(hero["id"])] = str(hero.get("artId") or hero["id"])
    return out


if __name__ == "__main__":
    sys.exit(main())
