# 波 3c Spine 样品：整图切件脚本（按件出图路线对 H3 不稳定，切换到计划预留的整图后抠件）。
#
# 输入：doc/assets/spine/wholes/<roleId>-full.png（全身 A-pose 白底立绘）
#       doc/assets/spine/wholes/<roleId>-weapon.png（武器商品图）
# 输出：doc/assets/spine/pieces/<roleId>/{head,torso,lower,weapon}.png（透明底）
#       doc/assets/spine/pieces/<roleId>/slices-manifest.json（切层比例，build-spine 消费）
#
# 切层比例（占内容 bbox 高）：head 0~20%、torso 14~56%、lower 50~100%（层间重叠盖住旋转缝）。
# 白底转透明：min(R,G,B) 阈值线性渐变（200~240），保色去白。
import json
import os
import sys
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
WHOLES = os.path.join(ROOT, 'doc', 'assets', 'spine', 'wholes')
PIECES = os.path.join(ROOT, 'doc', 'assets', 'spine', 'pieces')

SLICES = {
    'head': (0.00, 0.20),
    'torso': (0.14, 0.56),
    'lower': (0.50, 1.00),
}
# 骨架单位：长柄兵器 240（青龙偃月刀/丈八蛇矛），短柄羽扇 96（白羽扇/暗紫羽扇）。
# 量产角色未在表里登记时按 role.json 职业推导：WARRIOR/GUARD 长兵，STRATEGIST/SUPPORT 短器。
WEAPON_TARGET_H = {'10001': 240, '10002': 240, '10004': 96, '10007': 96}


def weapon_target_height(role_id):
    key = str(role_id)
    if key in WEAPON_TARGET_H:
        return WEAPON_TARGET_H[key]
    with open(os.path.join(ROOT, 'shared-config', 'role.json'), encoding='utf-8') as f:
        role = next((r for r in json.load(f)['rows'] if r['id'] == int(role_id)), None)
    if role is None:
        raise KeyError('role.json 里找不到 ' + key)
    return 240 if role.get('profession') in ('WARRIOR', 'GUARD') else 96


def alpha_from_white(img):
    """从边缘泛洪去白底：只删与图像边界连通的近白区，
    人物内部的白色物体（银白刀身、月白袍、白羽扇）不受影响。"""
    img = img.convert('RGBA')
    w, h = img.size
    from collections import deque
    near_white = bytearray(w * h)
    px = img.load()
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
                px[x, y] = (r, g, b, 90)  # 边缘半透明白（抗锯齿残留）
    return img


def content_bbox(img):
    a = img.split()[3]
    return a.getbbox()


def cut_role(role_id):
    src = Image.open(os.path.join(WHOLES, f'{role_id}-full.png'))
    src = alpha_from_white(src)
    bbox = content_bbox(src)
    x0, y0, x1, y1 = bbox
    bh = y1 - y0
    out_dir = os.path.join(PIECES, str(role_id))
    os.makedirs(out_dir, exist_ok=True)

    manifest = {
        'role': int(role_id),
        'source': 'wholes/' + str(role_id) + '-full.png',
        'bboxPx': [x0, y0, x1, y1],
        'contentAspect': round((x1 - x0) / bh, 4),
        'slices': {},
    }
    for name, (f0, f1) in SLICES.items():
        sy0 = int(y0 + bh * f0)
        sy1 = int(y0 + bh * f1 + (6 if f1 < 1 else 0))
        crop = src.crop((x0, sy0, x1, sy1))
        piece_path = os.path.join(out_dir, name + '.png')
        crop.save(piece_path)
        cy = (y0 + bh * (f0 + f1) / 2)
        manifest['slices'][name] = {
            'piece': name + '.png',
            'cropY': [sy0, sy1],
            'centerFromBottomFrac': round((y1 - cy) / bh, 4),
            'heightFrac': round((f1 - f0), 4),
        }
        print(f'[slice] {role_id}/{name} {crop.size} centerFromBottom={manifest["slices"][name]["centerFromBottomFrac"]}')

    # 武器
    wsrc = Image.open(os.path.join(WHOLES, f'{role_id}-weapon.png'))
    wsrc = alpha_from_white(wsrc)
    wb = content_bbox(wsrc)
    wcrop = wsrc.crop(wb)
    wcrop.save(os.path.join(out_dir, 'weapon.png'))
    manifest['weapon'] = {
        'piece': 'weapon.png',
        'bboxPx': list(wb),
        'targetHeightUnits': weapon_target_height(role_id),
        'aspect': round(wcrop.width / wcrop.height, 4),
    }
    print(f'[slice] {role_id}/weapon {wcrop.size}')

    with open(os.path.join(out_dir, 'slices-manifest.json'), 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print(f'[slice] {role_id} manifest 写入')


def main():
    roles = sys.argv[1:] or ['10001', '10004']
    for r in roles:
        cut_role(r)


if __name__ == '__main__':
    main()
