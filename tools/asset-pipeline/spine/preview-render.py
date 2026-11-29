# 波 3c Spine 样品：脚本预览渲染器。
#
# 读取 template-*.json + build-meta.json + skeleton.json 的动画时间线，
# 按骨骼世界变换把分层件合成到画布，输出每个动作的帧序列拼图。
#
# 用途：① 调锚点/件尺寸的快速回路（不必等 Creator）；
#       ② 报告里的"脚本渲染预览帧"（明确标注：非 Creator 上屏）。
#
# 用法：py tools/asset-pipeline/spine/preview-render.py <roleId> [--fps 8]
# 输出：doc/assets/spine/<roleId>/preview-<anim>.png（每动作一行帧序列）
import json
import math
import os
import sys
from PIL import Image, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
PIECES = os.path.join(ROOT, 'doc', 'assets', 'spine', 'pieces')
OUT = os.path.join(ROOT, 'doc', 'assets', 'spine')

BG = (24, 26, 34, 255)
LABEL = (222, 174, 84, 255)


def load(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


class Skeleton:
    """按 Spine 语义计算骨骼世界变换（无 scale / 无 shear 子集）。"""

    def __init__(self, skeleton, meta):
        self.bones = {b['name']: b for b in skeleton['bones']}
        self.order = [b['name'] for b in skeleton['bones']]
        self.slots = skeleton['slots']
        skin = skeleton['skins'][0]
        self.attach = skin['attachments']
        self.meta = meta
        # 件贴图缓存
        self.piece_images = {}
        for slot in meta['slots']:
            p = os.path.join(PIECES, str(meta['roleId']), slot['piece'] + '.png')
            self.piece_images[slot['piece']] = Image.open(p).convert('RGBA')

    def setup_pose(self):
        pose = {}
        for name in self.order:
            b = self.bones[name]
            pose[name] = {'x': b.get('x', 0), 'y': b.get('y', 0),
                          'rot': b.get('rotation', 0)}
        return pose

    def world(self, pose):
        """算世界变换：wx/wy/wrot + cos/sin。"""
        out = {}
        for name in self.order:
            b = self.bones[name]
            p = pose[name]
            if b.get('parent'):
                par = out[b['parent']]
                cos, sin = math.cos(math.radians(par['wrot'])), math.sin(math.radians(par['wrot']))
                wx = par['wx'] + p['x'] * cos - p['y'] * sin
                wy = par['wy'] + p['x'] * sin + p['y'] * cos
                wrot = par['wrot'] + p['rot']
            else:
                wx, wy, wrot = p['x'], p['y'], p['rot']
            out[name] = {'wx': wx, 'wy': wy, 'wrot': wrot}
        return out

    def render(self, anim_name, time, scale=1.0, canvas=None, origin=None):
        anim = self.meta['anim_data'][anim_name]
        pose = self.setup_pose()
        # 应用时间线
        bones_anim = anim.get('bones', {})
        for bone_name, timelines in bones_anim.items():
            if bone_name not in pose:
                continue
            if 'rotate' in timelines:
                pose[bone_name]['rot'] += sample(timelines['rotate'], time)
            if 'translate' in timelines:
                pose[bone_name]['x'] += sample(timelines['translate'], time, key_x='x')
                pose[bone_name]['y'] += sample(timelines['translate'], time, key_x='y')
        w = self.world(pose)

        img = canvas
        dr = ImageDraw.Draw(img)
        for slot in self.meta['slots']:
            att = self.attach[slot['name']][slot['piece']]
            bw = w[slot['bone']]
            # 件中心 = 骨原点 + 偏移(随骨旋转)
            cos, sin = math.cos(math.radians(bw['wrot'])), math.sin(math.radians(bw['wrot']))
            cx = bw['wx'] + att['x'] * cos - att['y'] * sin
            cy = bw['wy'] + att['x'] * sin + att['y'] * cos
            piece = self.piece_images[slot['piece']]
            tw, th = att['width'] * scale, att['height'] * scale
            rot = bw['wrot']
            # PIL 逆时针为正；骨架 y-up 翻转后取负
            px = piece.resize((max(1, int(tw)), max(1, int(th))), Image.LANCZOS)
            if abs(rot) > 0.01:
                px = px.rotate(-rot, expand=True, resample=Image.BICUBIC)
            ox, oy = origin
            # 骨架 y-up → 画布 y-down
            ix, iy = int(ox + cx * scale - px.width / 2), int(oy - cy * scale - px.height / 2)
            img.alpha_composite(px, (ix, iy))
        return img


def sample(keys, t, key_x='angle'):
    """按时间线取值；curve 贝塞尔用 20 步数值解。"""
    if not keys:
        return 0.0
    if t <= keys[0]['time']:
        return keys[0].get(key_x, 0.0)
    if t >= keys[-1]['time']:
        return keys[-1].get(key_x, 0.0)
    for i in range(len(keys) - 1):
        a, b = keys[i], keys[i + 1]
        if a['time'] <= t <= b['time']:
            span = b['time'] - a['time']
            prog = 0.0 if span <= 0 else (t - a['time']) / span
            curve = b.get('curve')
            if isinstance(curve, list) and len(curve) == 4:
                prog = bezier_progress(curve, prog)
            va, vb = a.get(key_x, 0.0), b.get(key_x, 0.0)
            return va + (vb - va) * prog
    return keys[-1].get(key_x, 0.0)


def bezier_progress(c, x):
    # curve=[cx1,cy1,cx2,cy2]，时间轴为 x；用二分逼近
    lo, hi = 0.0, 1.0
    for _ in range(24):
        mid = (lo + hi) / 2
        bx = 3 * (1 - mid) ** 2 * mid * c[0] + 3 * (1 - mid) * mid ** 2 * c[2] + mid ** 3
        if bx < x:
            lo = mid
        else:
            hi = mid
    mid = (lo + hi) / 2
    return 3 * (1 - mid) ** 2 * mid * c[1] + 3 * (1 - mid) * mid ** 2 * c[3] + mid ** 3


def render_sheet(sk, anim, out_path, frames=6, scale=1.0):
    duration = sk.meta['anim_duration'][anim]
    cell_w, cell_h = int(sk.meta['canvas_w'] * scale) + 16, int(sk.meta['canvas_h'] * scale) + 16
    sheet = Image.new('RGBA', (cell_w * frames, cell_h + 34), BG)
    dr = ImageDraw.Draw(sheet)
    for i in range(frames):
        t = duration * i / (frames - 1) if frames > 1 else 0
        ox = cell_w * i + cell_w // 2
        oy = cell_h - 14
        sk.render(anim, t, scale, sheet, (ox, oy))
        dr.text((cell_w * i + 8, 4), f'{anim} t={t:.2f}s', fill=LABEL)
    sheet.save(out_path)
    print('[preview]', os.path.relpath(out_path, ROOT), sheet.size)


def main():
    role_id = sys.argv[1] if len(sys.argv) > 1 else '10001'
    role_dir = os.path.join(OUT, str(role_id))
    skeleton = load(os.path.join(role_dir, 'skeleton.json'))
    meta = load(os.path.join(role_dir, 'build-meta.json'))
    tpl = load(os.path.join(ROOT, 'tools', 'asset-pipeline', 'spine',
                            f"template-{meta['template']}.json"))
    meta = dict(meta)
    meta['roleId'] = int(role_id)
    meta['canvas_w'] = tpl['canvas']['width']
    meta['canvas_h'] = tpl['canvas']['height']
    meta['anim_data'] = skeleton['animations']
    meta['anim_duration'] = {name: cfg['duration'] for name, cfg in tpl['anim'].items()}
    sk = Skeleton(skeleton, meta)
    for anim in ['idle', 'attack', 'skill', 'hit']:
        render_sheet(sk, anim, os.path.join(role_dir, f'preview-{anim}.png'), frames=6)
    # 战斗单位尺寸（BattleView UNIT=150 槽位）同比例缩放对比图
    total_h = tpl['canvas']['height']
    battle_scale = 150.0 / total_h
    cell = int(160)
    sheet = Image.new('RGBA', (cell * 4, cell + 34), BG)
    dr = ImageDraw.Draw(sheet)
    for i, anim in enumerate(['idle', 'attack', 'skill', 'hit']):
        t = sk.meta['anim_duration'][anim] * 0.35
        ox = cell * i + cell // 2
        oy = cell - 8
        sk.render(anim, t, battle_scale, sheet, (ox, oy))
        dr.text((cell * i + 6, 4), f'{anim} @150px', fill=LABEL)
    sheet.save(os.path.join(role_dir, 'preview-battle-size.png'))
    print('[preview] battle-size scale=%.3f' % battle_scale)


def meta_anim_t(anim):
    return anim['duration'] * 0.35


if __name__ == '__main__':
    main()
