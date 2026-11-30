#!/usr/bin/env python
"""波 5 Spine 四肢分层量产切件：从 A-pose 整图生成 12 槽透明件与姿态预览。

输入：doc/assets/spine/wholes/<roleId>-full.png
      doc/assets/spine/wholes/<roleId>-weapon.png
输出：doc/assets/spine-limb/pieces/<roleId>/*.png
      doc/assets/spine-limb/pieces/<roleId>/manifest.json
      doc/assets/spine-limb/<roleId>/preview-*.png（静态姿态预览，不替代 Spine 运行时）

12 槽 = lower/torso/head/weapon + upper_arm_l/forearm_l/upper_arm_r/forearm_r
       + thigh_l/shin_l/thigh_r/shin_r。
"""
import json
import math
import os
import sys
import time
from collections import deque
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw

ROOT = Path(__file__).resolve().parents[3]
WHOLES = ROOT / 'doc' / 'assets' / 'spine' / 'wholes'
PIECES = ROOT / 'doc' / 'assets' / 'spine' / 'pieces'
OUT_ROOT = ROOT / 'doc' / 'assets' / 'spine-limb'

# 坐标按整图内容 bbox 归一化。general 数值来自 2c-wave4b 关羽 PoC 的实测框；
# strategist 针对宽袍/羽扇体型收窄身体中心区，避免把扇面误判成左臂。
REGIONS_BY_TEMPLATE = {
    'general': {
        'head': (0.20, 0.00, 0.80, 0.21),
        'torso': (0.26, 0.14, 0.74, 0.55),
        'lower': (0.30, 0.50, 0.70, 0.72),
        'arm_l': (-0.015, 0.225, 0.245, 0.555),
        'arm_r': (0.755, 0.225, 1.015, 0.555),
        'leg_l': (0.005, 0.675, 0.390, 1.005),
        'leg_r': (0.610, 0.675, 0.995, 1.005),
    },
    'strategist': {
        'head': (0.32, 0.00, 0.68, 0.21),
        'torso': (0.23, 0.14, 0.77, 0.55),
        'lower': (0.28, 0.50, 0.72, 0.72),
        'arm_l': (0.02, 0.225, 0.45, 0.60),
        'arm_r': (0.55, 0.225, 0.98, 0.60),
        'leg_l': (0.12, 0.675, 0.50, 1.005),
        'leg_r': (0.50, 0.675, 0.88, 1.005),
    },
}

# 相对裁切框的多边形掩码（PoC 形状泛化）。
POLYS = {
    'arm_l': [(0.00, 0.03), (0.95, 0.00), (0.90, 0.42), (0.76, 0.81), (0.57, 1.00), (0.14, 0.98), (0.00, 0.68)],
    'arm_r': [(0.14, 0.00), (1.00, 0.03), (1.00, 0.68), (0.86, 0.98), (0.38, 1.00), (0.14, 0.81), (0.00, 0.42)],
    'leg_l': [(0.06, 0.00), (0.97, 0.00), (0.94, 0.56), (0.77, 1.00), (0.23, 1.00), (0.03, 0.56)],
    'leg_r': [(0.06, 0.00), (0.94, 0.00), (0.97, 0.56), (0.77, 1.00), (0.23, 1.00), (0.06, 0.56)],
    'head': [(0.05, 0.00), (0.95, 0.00), (1.00, 0.82), (0.50, 1.00), (0.00, 0.82)],
    'torso': [(0.18, 0.00), (0.82, 0.00), (1.00, 0.28), (0.86, 1.00), (0.14, 1.00), (0.00, 0.28)],
    'lower': [(0.10, 0.00), (0.90, 0.00), (1.00, 0.55), (0.74, 1.00), (0.26, 1.00), (0.00, 0.55)],
}

# 动画静态预览的肢体角度（度）。与 build-spine-limb.cjs 的关键帧峰值对应。
PREVIEW_ANGLES = {
    'idle': {'upper_arm_l': 2, 'upper_arm_r': -2, 'thigh_l': 0, 'thigh_r': 0},
    'attack': {'upper_arm_l': -10, 'upper_arm_r': -85, 'forearm_r': -35, 'thigh_l': 6, 'thigh_r': -6},
    'skill': {'upper_arm_l': -14, 'upper_arm_r': -135, 'forearm_r': -18, 'thigh_l': 8, 'thigh_r': -8},
    'hit': {'upper_arm_l': 12, 'upper_arm_r': -12, 'torso': -14, 'head': -8},
    'die': {'upper_arm_l': -55, 'upper_arm_r': 55, 'forearm_l': -25, 'forearm_r': 25,
            'thigh_l': 35, 'thigh_r': -35, 'shin_l': -45, 'shin_r': 45},
    'cast-win': {'upper_arm_l': -120, 'upper_arm_r': -105, 'forearm_l': -20, 'forearm_r': -20,
                 'thigh_l': 8, 'thigh_r': -8},
    'enter': {'upper_arm_l': -35, 'upper_arm_r': -35, 'forearm_l': -15, 'forearm_r': -15,
              'thigh_l': -18, 'thigh_r': 18, 'shin_l': 12, 'shin_r': -12},
}


def alpha_from_white(img):
    """仅把与边框连通的近白像素抠成透明，保留人物内部白色高光。"""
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
            if near_white[y * w + x]:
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
            if outside[y * w + x]:
                r, g, b, _ = px[x, y]
                px[x, y] = (r, g, b, 0)
            elif near_white[y * w + x]:
                r, g, b, _ = px[x, y]
                px[x, y] = (r, g, b, 90)
    return img


def template_for(role_id):
    role_file = ROOT / 'shared-config' / 'role.json'
    rows = json.loads(role_file.read_text(encoding='utf-8'))['rows']
    role = next((r for r in rows if int(r['id']) == int(role_id)), None)
    if role is None:
        raise KeyError('role.json 里找不到 ' + str(role_id))
    return 'general' if role.get('profession') in ('WARRIOR', 'GUARD') else 'strategist'


def body_bbox(full, template):
    x0, y0, x1, y1 = full.getbbox()
    # 立绘常把长兵/羽扇画进整图，横向 bbox 会被道具撑宽。
    # 上半身（含肩臂）基本不受道具影响，宽度明显小于整图时以它为准。
    top = full.crop((x0, y0, x1, int(y0 + (y1 - y0) * 0.55))).getchannel('A').getbbox()
    if top:
        tx0, tx1 = top[0] + x0, top[2] + x0
        if (tx1 - tx0) < (x1 - x0) * 0.88:
            x0, x1 = tx0, tx1
    return (x0, y0, x1, y1)


def global_box(bbox, frac):
    x0, y0, x1, y1 = bbox
    w, h = x1 - x0, y1 - y0
    fx0, fy0, fx1, fy1 = frac
    return (
        int(round(x0 + w * fx0)),
        int(round(y0 + h * fy0)),
        int(round(x1 + w * (fx1 - 1))),
        int(round(y1 + h * (fy1 - 1))),
    )


def poly_mask(size, points):
    mask = Image.new('L', size, 0)
    w, h = size
    draw = ImageDraw.Draw(mask)
    draw.polygon([(int(x * w), int(y * h)) for x, y in points], fill=255)
    return mask


def subtract_boxes(alpha, box, crop_box, subtract):
    w, h = alpha.size
    mask = Image.new('L', (w, h), 255)
    draw = ImageDraw.Draw(mask)
    cx0, cy0, _, _ = crop_box
    for sb in subtract:
        sx0, sy0, sx1, sy1 = sb
        draw.rectangle((sx0 - cx0, sy0 - cy0, sx1 - cx0, sy1 - cy0), fill=0)
    return ImageChops.multiply(alpha, mask)


def crop_piece(full, box, poly=None, subtract=None):
    crop = full.crop(box)
    alpha = crop.getchannel('A')
    if poly:
        alpha = ImageChops.multiply(alpha, poly_mask(crop.size, poly))
    if subtract:
        alpha = subtract_boxes(alpha, box, box, subtract)
    crop.putalpha(alpha)
    return crop


def content_box(full, box, poly):
    """把裁切框收紧到实际 alpha 内容，避免长袍/斜臂的固定比例切出空件。"""
    crop = crop_piece(full, box, poly, None)
    alpha_box = crop.getchannel('A').getbbox()
    if not alpha_box:
        return box
    return (
        box[0] + alpha_box[0], box[1] + alpha_box[1],
        box[0] + alpha_box[2], box[1] + alpha_box[3],
    )


def split_boxes(box, axis, split, overlap=0.06):
    x0, y0, x1, y1 = box
    if axis == 'y':
        h = y1 - y0
        mid = y0 + h * split
        lo = max(y0, mid - h * overlap)
        hi = min(y1, mid + h * overlap)
        return (x0, y0, x1, int(round(hi))), (x0, int(round(lo)), x1, y1)
    w = x1 - x0
    mid = x0 + w * split
    lo = max(x0, mid - w * overlap)
    hi = min(x1, mid + w * overlap)
    return (x0, y0, int(round(hi)), y1), (int(round(lo)), y0, x1, y1)


def qc(crop):
    alpha = crop.getchannel('A')
    bbox = alpha.getbbox()
    if not bbox:
        return {'pass': False, 'reason': 'empty alpha', 'coverage': 0.0}
    w, h = crop.size
    coverage = sum(1 for a in alpha.getdata() if a > 40) / float(w * h)
    passed = coverage >= 0.004 and coverage <= 0.92 and bbox[0] >= 0 and bbox[1] >= 0
    return {
        'pass': passed,
        'coverage': round(coverage, 4),
        'alphaBBox': list(bbox),
        'reason': '' if passed else 'coverage out of range',
    }


def render_preview(pieces, bbox, out_dir):
    x0, y0, x1, y1 = bbox
    w, h = x1 - x0, y1 - y0
    scale = min(1.0, 520.0 / max(w, h))
    canvas_w, canvas_h = int(w * scale), int(h * scale)
    bg = (30, 33, 41, 255)
    frames = {}

    for anim, angles in PREVIEW_ANGLES.items():
        canvas = Image.new('RGBA', (canvas_w, canvas_h), bg)
        # 先画不动的躯干/头/下盘，再画四肢，最后画武器。
        order = ['lower', 'torso', 'head']
        limb_order = ['thigh_l', 'thigh_r', 'shin_l', 'shin_r',
                      'upper_arm_l', 'upper_arm_r', 'forearm_l', 'forearm_r']
        for name in order + limb_order + ['weapon']:
            item = pieces.get(name)
            if not item:
                continue
            crop = item['image']
            box = item['box']
            angle = angles.get(name, 0)
            if angle:
                pivot = (crop.width / 2.0, min(18.0, crop.height * 0.12))
                crop = crop.rotate(angle, resample=Image.BICUBIC, expand=True, center=pivot)
                px = (box[0] - x0) * scale - pivot[0] * scale
                py = (box[1] - y0) * scale - pivot[1] * scale
            else:
                px = (box[0] - x0) * scale
                py = (box[1] - y0) * scale
            if scale != 1.0:
                crop = crop.resize((max(1, int(crop.width * scale)), max(1, int(crop.height * scale))), Image.LANCZOS)
            canvas.alpha_composite(crop, (int(round(px)), int(round(py))))
        path = out_dir / ('preview-' + anim.replace('-', '_') + '.png')
        canvas.convert('RGB').save(path)
        frames[anim] = path.relative_to(ROOT).as_posix()

    thumb_w, thumb_h = 180, 240
    sheet = Image.new('RGB', (thumb_w * len(frames), thumb_h), (18, 20, 26))
    for i, (anim, path) in enumerate(frames.items()):
        im = Image.open(ROOT / path).convert('RGB')
        im.thumbnail((thumb_w - 8, thumb_h - 28), Image.LANCZOS)
        sheet.paste(im, (i * thumb_w + (thumb_w - im.width) // 2, 4))
    sheet_path = out_dir / 'preview-sheet.png'
    sheet.save(sheet_path)
    return frames, sheet_path.relative_to(ROOT).as_posix()


def cut_role(role_id):
    t0 = time.time()
    source = WHOLES / (str(role_id) + '-full.png')
    if not source.exists():
        raise FileNotFoundError(source)
    full = alpha_from_white(Image.open(source))
    template = template_for(role_id)
    bbox = body_bbox(full, template)
    if not bbox:
        raise ValueError('整图没有有效内容: ' + str(source))
    regions = REGIONS_BY_TEMPLATE[template]
    out_dir = OUT_ROOT / 'pieces' / str(role_id)
    out_dir.mkdir(parents=True, exist_ok=True)
    prev_dir = OUT_ROOT / str(role_id)
    prev_dir.mkdir(parents=True, exist_ok=True)

    boxes = {name: global_box(bbox, frac) for name, frac in regions.items()}
    arm_l_core = content_box(full, boxes['arm_l'], POLYS['arm_l'])
    arm_r_core = content_box(full, boxes['arm_r'], POLYS['arm_r'])
    leg_l_core = content_box(full, boxes['leg_l'], POLYS['leg_l'])
    leg_r_core = content_box(full, boxes['leg_r'], POLYS['leg_r'])
    arm_l_u, arm_l_f = split_boxes(arm_l_core, 'y', 0.55)
    arm_r_u, arm_r_f = split_boxes(arm_r_core, 'y', 0.55)
    leg_l_t, leg_l_s = split_boxes(leg_l_core, 'y', 0.52)
    leg_r_t, leg_r_s = split_boxes(leg_r_core, 'y', 0.52)

    specs = []
    specs.append(('lower', boxes['lower'], 'lower', None,
                  [boxes['leg_l'], boxes['leg_r']]))
    specs.append(('torso', boxes['torso'], 'torso', None,
                  [boxes['arm_l'], boxes['arm_r']]))
    specs.append(('head', boxes['head'], 'head', None, None))
    specs.append(('upper_arm_l', arm_l_u, 'arm_l', 'arm_l', None))
    specs.append(('forearm_l', arm_l_f, 'arm_l', 'arm_l', None))
    specs.append(('upper_arm_r', arm_r_u, 'arm_r', 'arm_r', None))
    specs.append(('forearm_r', arm_r_f, 'arm_r', 'arm_r', None))
    specs.append(('thigh_l', leg_l_t, 'leg_l', 'leg_l', None))
    specs.append(('shin_l', leg_l_s, 'leg_l', 'leg_l', None))
    specs.append(('thigh_r', leg_r_t, 'leg_r', 'leg_r', None))
    specs.append(('shin_r', leg_r_s, 'leg_r', 'leg_r', None))

    pieces = {}
    manifest = {
        'role': int(role_id),
        'template': template,
        'source': source.relative_to(ROOT).as_posix(),
        'bboxPx': list(bbox),
        'pieces': {},
        'qc': {},
    }
    for name, box, region, poly_name, subtract in specs:
        crop = crop_piece(full, box, POLYS.get(poly_name) if poly_name else POLYS.get(name), subtract)
        crop.save(out_dir / (name + '.png'))
        pieces[name] = {'image': crop, 'box': box}
        manifest['pieces'][name] = {
            'file': (out_dir / (name + '.png')).relative_to(ROOT).as_posix(),
            'box': list(box),
            'size': list(crop.size),
            'pivot': [round(crop.width / 2.0, 2), round(min(18.0, crop.height * 0.12), 2)],
            'bone': name if name not in ('lower', 'torso', 'head') else name,
        }
        manifest['qc'][name] = qc(crop)

    weapon_src = PIECES / str(role_id) / 'weapon.png'
    if not weapon_src.exists():
        raise FileNotFoundError('缺既有武器件，请先跑 cut-pieces.py: ' + str(weapon_src))
    weapon = Image.open(weapon_src).convert('RGBA')
    weapon.save(out_dir / 'weapon.png')
    old_manifest = json.loads((PIECES / str(role_id) / 'slices-manifest.json').read_text(encoding='utf-8'))
    wb = weapon.getbbox()
    manifest['pieces']['weapon'] = {
        'file': (out_dir / 'weapon.png').relative_to(ROOT).as_posix(),
        'box': list(wb or weapon.getbbox()),
        'size': list(weapon.size),
        'pivot': [round(weapon.width / 2.0, 2), round(weapon.height * old_manifest['weapon'].get('gripFrac', 0.3), 2)],
        'bone': 'weapon',
        'targetHeightUnits': old_manifest['weapon']['targetHeightUnits'],
        'aspect': old_manifest['weapon']['aspect'],
    }
    pieces['weapon'] = {'image': weapon, 'box': wb or (0, 0, weapon.width, weapon.height)}
    manifest['qc']['weapon'] = qc(weapon)

    frames, sheet = render_preview(pieces, bbox, prev_dir)
    manifest['preview'] = {'frames': frames, 'sheet': sheet}
    manifest['elapsedMs'] = int((time.time() - t0) * 1000)
    passed = sum(1 for v in manifest['qc'].values() if v['pass'])
    manifest['quality'] = {'pass': passed, 'total': len(manifest['qc']), 'rate': round(passed / len(manifest['qc']), 4)}
    (out_dir / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'[cut-limbs] {role_id}: {passed}/{len(manifest["qc"])} 件合格，{manifest["elapsedMs"]}ms')
    return manifest


def main():
    ids = [a for a in sys.argv[1:] if a.isdigit()]
    if not ids:
        print('用法: cut-limbs-full.py <roleId>...', file=sys.stderr)
        sys.exit(2)
    results = []
    for rid in ids:
        results.append(cut_role(rid))
    total_pass = sum(r['quality']['pass'] for r in results)
    total = sum(r['quality']['total'] for r in results)
    print(f'[cut-limbs] 合计 {total_pass}/{total} 件合格')
    if total_pass != total:
        sys.exit(1)


if __name__ == '__main__':
    main()
