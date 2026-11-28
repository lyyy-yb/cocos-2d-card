# -*- coding: utf-8 -*-
"""
阶段 1 美术渲染器（Python + PIL）。

用法：
    python tools/asset-pipeline/art-render.py --mode procedural
    python tools/asset-pipeline/art-render.py --mode ai --ai-dir <AI 图片目录>

产出：
    app/assets/bundles/role/{roleId}/{icon,card,battle}.png
    app/assets/bundles/skill/{skillId}/{icon,effect}.png
    app/assets/bundles/{role,skill}/_fallback/*.png
    doc/assets/art-registry.json      每个正式美术文件的 sha256（防篡改）

为什么用 Python 而不是 Node：
Node 侧只用了内置 zlib 自写 PNG **编码器**（为了占位图零依赖、逐字节可复现）。
但正式美术要做**解码、缩放、裁剪、合成、加字**——这些 Node 没有现成实现，
硬写一遍解码器既慢又糙。这台机器上有 PIL 12.3，因此：
    Node 负责契约 / manifest / 校验（纯逻辑，零依赖）
    Python 负责像素（解码、缩放、合成、加字）

两个模式共用同一套**画框**代码（边框、阵营色带、稀有度宝石、底板、留白），
所以「AI 图」与「程序化剪影」落在同一张卡上是**同一套视觉语言**，
将来换成 AI 图时，客户端看到的构图不会变。
"""

import argparse
import hashlib
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

# ---------------------------------------------------------------- 配色

CAMP = {
    'SHU': (58, 96, 66),
    'WEI': (56, 78, 104),
    'WU': (120, 66, 62),
    'GOD': (128, 110, 58),
    'DEMON': (88, 66, 104),
    'ANY': (86, 86, 90),
}

RARITY_GEM = {
    0: (110, 110, 118),
    4: (150, 160, 176),
    5: (186, 160, 96),
    6: (214, 168, 86),
}

# 技能效果类型 -> 图形语言（形状 + 主色）
SKILL_GLYPH = {
    'DAMAGE': ('blade', (226, 176, 120)),
    'HEAL': ('bloom', (126, 206, 168)),
    # v2 的效果类型是 ADD_BUFF（v1 的 BUFF / DEBUFF 合并成这一条），
    # 表里的键必须跟配置里写的**一模一样**，否则查不到就静默退回刀锋图形。
    # ADD_BUFF（v2）与 BUFF（v1 旧名）指向同一个图形：
    # 老技能还写着 BUFF / DEBUFF，新技能写 ADD_BUFF，两种都得认，
    # 否则老技能会查不到、退回刀锋图形。
    'ADD_BUFF': ('rune', (214, 186, 116)),
    'BUFF': ('rune', (214, 186, 116)),
    'DEBUFF': ('rune', (150, 110, 176)),
    'DISPEL': ('ring', (222, 214, 176)),
    'REVIVE': ('rise', (226, 198, 120)),
    'SHIELD': ('shield', (140, 186, 214)),
    'ENERGY': ('orb', (120, 178, 226)),
    'SWAP_POS': ('rift', (168, 146, 216)),
    'PUSH_BAR': ('wave', (160, 200, 214)),
    'ALTERNATE': ('pillar', (222, 206, 150)),
}

FONT_CANDIDATES = [
    r'C:\Windows\Fonts\msyhbd.ttc',
    r'C:\Windows\Fonts\msyh.ttc',
    r'C:\Windows\Fonts\Dengb.ttf',
    r'C:\Windows\Fonts\Deng.ttf',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',
    '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc',
]


def load_font(size):
    """找一个能写中文的字体；找不到就返回 None（调用方退回数字条）。"""
    for path in FONT_CANDIDATES:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except OSError:
                continue
    return None


# ---------------------------------------------------------------- 基础绘制

"""
技能的效果类型。

art-names.json 里 effects 是 "TYPE/ATTR" 形态（例如 "DAMAGE/ATTACK"），
所以**要连 '/' 一起切**。只切 '+' 的话取到的是 "DAMAGE/ATTACK"，
查图形表必然落空 -> 所有技能都退回刀锋图形。
"""
def effect_type(info):
    raw = info.get('effects') or 'DAMAGE'
    t = raw.split('+')[0].split('/')[0]
    # v1 的 BUFF 在 v2 里叫 ADD_BUFF，归一化后键与像素用同一个口径
    return 'ADD_BUFF' if t == 'BUFF' else t


"""
主动 / 被动的冷暖偏移。

之前冷暖只体现在「键」上，图形颜色却完全一样——
于是主动技与被动技画出的是**同一张图**，只是清单上写着不同。
键与像素必须一致，否则「重复内容检查」会把这当成复制错误报出来（它报得没错）。
"""
def tone_shift(color, skill_type):
    if skill_type == 'PASSIVE':
        return (max(0, color[0] - 24), min(255, color[1] + 4), min(255, color[2] + 26))
    return (min(255, color[0] + 20), color[1], max(0, color[2] - 22))


def shade(color, delta):
    return tuple(max(0, min(255, c + delta)) for c in color)


def vgrad(size, top, bottom):
    """竖直渐变。"""
    w, h = size
    img = Image.new('RGB', size, top)
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / max(1, h - 1)
        d.line([(0, y), (w, y)],
               fill=tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)))
    return img


def radial_bg(size, color):
    """中心亮、四周暗的径向底。"""
    """
    <p>先在 64x64 上算再放大：逐像素算 768x1024 是纯 Python 循环，
    32 张立绘要跑好几分钟；先算小图再双三次放大，快 200 倍，
    而径向渐变本来就是平滑的，放大后看不出差别。
    """
    w, h = size
    sw, sh = 64, 64
    small = Image.new('RGB', (sw, sh))
    px = small.load()
    cx, cy = sw / 2.0, sh * 0.42
    maxd = (cx ** 2 + cy ** 2) ** 0.5
    for y in range(sh):
        for x in range(sw):
            d = ((x - cx) ** 2 + (y - cy) ** 2) ** 0.5
            t = min(1.0, d / maxd)
            k = 1.0 - t * 0.72
            px[x, y] = tuple(int(shade(color, -46 + 60 * k)[i]) for i in range(3))
    return small.resize((w, h), Image.BICUBIC)


def vignette(img, strength=0.55):
    """四边压暗，让主体更突出。"""
    w, h = img.size
    mask = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(mask)
    d.ellipse([-w * 0.18, -h * 0.18, w * 1.18, h * 1.18], fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(radius=max(2, min(w, h) // 12)))
    dark = Image.new('RGB', (w, h), (0, 0, 0))
    return Image.composite(img, Image.blend(img, dark, strength), mask)


def gem(draw, cx, cy, r, color):
    """稀有度宝石：菱形。"""
    draw.polygon([(cx, cy - r), (cx + r * 0.72, cy), (cx, cy + r), (cx - r * 0.72, cy)], fill=color)
    draw.polygon([(cx, cy - r), (cx + r * 0.72, cy), (cx, cy)], fill=shade(color, 40))


# ---------------------------------------------------------------- 程序化剪影

def silhouette(profession, size, body, accent):
    """按职业画一个能一眼分出职业的剪影。"""
    w, h = size
    img = Image.new('RGBA', size, (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx = w // 2
    head_r = int(min(w, h) * 0.11)
    head_y = int(h * 0.30)

    # 身体：梯形肩 + 长袍。肩线抬到头的下缘，让头**压**在肩上——
    # 头浮在肩膀上方是最容易被看出来的"程序感"。
    shoulder = int(w * 0.34)
    neck_y = head_y + int(head_r * 0.72)
    d.polygon([(cx - shoulder, h), (cx - int(shoulder * 0.55), neck_y),
               (cx + int(shoulder * 0.55), neck_y), (cx + shoulder, h)], fill=body)
    # 脖子
    d.rectangle([cx - int(head_r * 0.36), head_y, cx + int(head_r * 0.36), neck_y + 2],
                fill=shade(body, -30))
    # 头（画在身体之后，压住肩线）
    d.ellipse([cx - head_r, head_y - head_r, cx + head_r, head_y + head_r], fill=shade(body, 26))
    # 头巾 / 发髻：给剪影一个顶部轮廓，不然整个头是个纯圆
    d.chord([cx - head_r, head_y - head_r, cx + head_r, head_y + head_r],
            180, 360, fill=shade(body, -18))
    # 领口
    d.polygon([(cx - int(shoulder * 0.5), neck_y - 2),
               (cx, neck_y + int(head_r * 0.9)),
               (cx + int(shoulder * 0.5), neck_y - 2)], fill=shade(body, -40))

    if profession == 'WARRIOR':
        # 盔缨 + 长柄兵器
        d.polygon([(cx - head_r // 2, head_y - head_r), (cx + head_r // 2, head_y - head_r),
                   (cx, head_y - int(head_r * 2.0))], fill=accent)
        d.rectangle([cx + int(w * 0.26), head_y - int(h * 0.30),
                     cx + int(w * 0.26) + max(2, w // 34), h], fill=shade(body, -46))
        d.polygon([(cx + int(w * 0.26) - w // 22, head_y - int(h * 0.30)),
                   (cx + int(w * 0.26) + w // 10, head_y - int(h * 0.30)),
                   (cx + int(w * 0.26), head_y - int(h * 0.42))], fill=accent)
    elif profession == 'GUARD':
        # 肩甲 + 盾
        d.ellipse([cx - shoulder, head_y + int(head_r * 0.3),
                   cx - int(shoulder * 0.45), head_y + int(head_r * 1.6)], fill=shade(body, 22))
        d.ellipse([cx + int(shoulder * 0.45), head_y + int(head_r * 0.3),
                   cx + shoulder, head_y + int(head_r * 1.6)], fill=shade(body, 22))
        sw = int(w * 0.26)
        sx = cx + int(w * 0.20)
        sy = head_y + int(head_r * 1.4)
        d.polygon([(sx - sw // 2, sy), (sx + sw // 2, sy),
                   (sx + sw // 2, sy + int(sw * 1.05)), (sx, sy + int(sw * 1.3)),
                   (sx - sw // 2, sy + int(sw * 1.05))], fill=accent)
        # 盾缘 + 盾凸：一块纯色的板子看不出是盾
        d.polygon([(sx - sw // 2, sy), (sx + sw // 2, sy),
                   (sx + sw // 2, sy + int(sw * 1.05)), (sx, sy + int(sw * 1.3)),
                   (sx - sw // 2, sy + int(sw * 1.05))], outline=shade(accent, -50),
                  width=max(2, w // 90))
        d.ellipse([sx - sw // 5, sy + int(sw * 0.35), sx + sw // 5, sy + int(sw * 0.75)],
                  fill=shade(accent, 50))
    elif profession == 'STRATEGIST':
        # 纶巾 + 折扇
        d.polygon([(cx - head_r, head_y - int(head_r * 0.2)),
                   (cx + head_r, head_y - int(head_r * 0.2)),
                   (cx + int(head_r * 0.4), head_y - int(head_r * 1.5)),
                   (cx - int(head_r * 0.7), head_y - int(head_r * 1.2))], fill=accent)
        d.pieslice([cx - int(w * 0.40), head_y + int(head_r * 0.4),
                    cx - int(w * 0.06), head_y + int(head_r * 1.8)], 200, 340, fill=shade(accent, 30))
    elif profession == 'SUPPORT':
        # 道冠 + 药葫芦
        d.rectangle([cx - int(head_r * 0.8), head_y - int(head_r * 1.3),
                     cx + int(head_r * 0.8), head_y - int(head_r * 0.7)], fill=accent)
        gx = cx - int(w * 0.26)
        gy = head_y + int(head_r * 1.6)
        gr = int(w * 0.07)
        d.ellipse([gx - gr, gy - gr, gx + gr, gy + gr], fill=accent)
        d.ellipse([gx - gr // 2, gy + gr // 2, gx + gr // 2, gy + int(gr * 1.8)], fill=shade(accent, -26))
    elif profession == 'LORD':
        # 冕冠 + 宽袍
        d.polygon([(cx - head_r, head_y - int(head_r * 0.4)),
                   (cx + head_r, head_y - int(head_r * 0.4)),
                   (cx + head_r, head_y - int(head_r * 1.1)),
                   (cx + int(head_r * 0.4), head_y - int(head_r * 1.9)),
                   (cx - int(head_r * 0.4), head_y - int(head_r * 1.9)),
                   (cx - head_r, head_y - int(head_r * 1.1))], fill=accent)
    return img


def skill_glyph(kind, size, color):
    """技能图标的图形语言：每个效果类型一个可辨认的形状。"""
    w, h = size
    img = Image.new('RGBA', size, (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx, cy = w // 2, h // 2
    r = int(min(w, h) * 0.30)
    kind = kind or 'blade'
    if kind == 'blade':
        d.polygon([(cx - r, cy + r), (cx + r, cy - r), (cx + r // 3, cy + r)], fill=color)
        d.polygon([(cx - r - r // 3, cy + r), (cx - r, cy + r), (cx, cy)], fill=shade(color, -40))
    elif kind == 'bloom':
        for i in range(6):
            a = i * 60
            d.ellipse([cx - r // 2, cy - r // 2, cx + r // 2, cy + r // 2],
                      fill=shade(color, 0), outline=None)
        d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=color, width=max(2, r // 5))
    elif kind == 'rune':
        d.regular_polygon((cx, cy, r), 3, rotation=0, fill=color)
        d.regular_polygon((cx, cy, r // 2), 3, rotation=180, fill=shade(color, -60))
    elif kind == 'ring':
        d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=color, width=max(2, r // 4))
        d.ellipse([cx - r // 2, cy - r // 2, cx + r // 2, cy + r // 2], fill=shade(color, -50))
    elif kind == 'rise':
        d.polygon([(cx - r, cy + r), (cx + r, cy + r), (cx, cy - r)], fill=color)
        d.ellipse([cx - r // 3, cy - r // 2, cx + r // 3, cy + r // 6], fill=shade(color, 60))
    elif kind == 'shield':
        d.polygon([(cx - r, cy - r), (cx + r, cy - r), (cx + r, cy + r // 2),
                   (cx, cy + r), (cx - r, cy + r // 2)], fill=color)
    elif kind == 'orb':
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=color)
        d.ellipse([cx - r // 2, cy - r // 2, cx + r // 3, cy + r // 3], fill=shade(color, 70))
    elif kind == 'rift':
        d.polygon([(cx - r, cy - r), (cx - r // 3, cy), (cx - r, cy + r),
                   (cx + r, cy + r), (cx + r // 3, cy), (cx + r, cy - r)], fill=color)
        d.polygon([(cx - r // 4, cy - r // 2), (cx + r // 4, cy - r // 2),
                   (cx + r // 4, cy + r // 2), (cx - r // 4, cy + r // 2)], fill=(0, 0, 0, 0))
    elif kind == 'wave':
        for i in range(3):
            yy = cy - r // 2 + i * r // 2
            d.arc([cx - r, yy - r // 3, cx + r, yy + r // 3], 200, 340, fill=color,
                  width=max(2, r // 6))
    elif kind == 'pillar':
        d.polygon([(cx - r // 3, cy + r), (cx + r // 3, cy + r), (cx + r // 6, cy - r),
                   (cx - r // 6, cy - r)], fill=color)
    else:
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=color)
    return img


# ---------------------------------------------------------------- AI 图裁剪

def focal_square(img, size, focus_y=0.36):
    """裁成正方形并按偏上的焦点取（脸通常在上半部分）。"""
    w, h = img.size
    side = min(w, h)
    cx = w // 2
    cy = int(h * focus_y)
    top = max(0, min(h - side, cy - side // 2))
    left = max(0, min(w - side, cx - side // 2))
    return img.crop((left, top, left + side, top + side)).resize(size, Image.LANCZOS)


def cover(img, size, focus_y=0.34):
    """按目标尺寸铺满（cover），焦点偏上。"""
    w, h = img.size
    tw, th = size
    scale = max(tw / float(w), th / float(h))
    nw, nh = max(tw, int(w * scale + 1)), max(th, int(h * scale + 1))
    img = img.resize((nw, nh), Image.LANCZOS)
    left = max(0, (nw - tw) // 2)
    top = max(0, min(nh - th, int(nh * focus_y) - th // 2))
    return img.crop((left, top, left + tw, top + th))


# ---------------------------------------------------------------- 槽位渲染

def role_portrait(role, info, ai_dir):
    """角色的主体图：AI 图优先，没有就用程序化剪影。"""
    if ai_dir:
        p = os.path.join(ai_dir, 'role-%d.png' % role['roleId'])
        if os.path.exists(p):
            return Image.open(p).convert('RGB'), True
    camp = CAMP.get(info.get('camp'), CAMP['ANY'])
    # 同 archetype 的不同单位给一点点色偏：灰模阶段可以接受「同类型长得像」，
    # 但不能 7 个不同的怪共用一张图——玩家一眼就看出是同一个。
    camp = shade(camp, ((role.get('roleId', 0) % 7) - 3) * 4)
    size = (768, 1024)
    art = silhouette(info.get('profession', 'WARRIOR'), size, shade(camp, -34), shade(camp, 46))
    bg = radial_bg(size, camp).convert('RGBA')
    bg.alpha_composite(art)
    return bg.convert('RGB'), False


def render_role_card(role, info, portrait, has_ai):
    """武将卡面 256x340。"""
    w, h = 256, 340
    camp = CAMP.get(info.get('camp'), CAMP['ANY'])
    img = vgrad((w, h), shade(camp, -58), shade(camp, -24)).convert('RGBA')

    plate_h = 224
    plate = cover(portrait.convert('RGB'), (w, plate_h), 0.30)
    img.paste(plate, (0, 0))

    # 主体区压一层纵向暗调，把视线压回人物
    plate = plate.convert('RGBA')
    pl = Image.new('L', (w, plate_h), 0)
    pd = ImageDraw.Draw(pl)
    for yy in range(plate_h):
        pd.line([(0, yy), (w, yy)], fill=int(110 * (yy / float(plate_h)) ** 2))
    plate = Image.composite(Image.new('RGB', (w, plate_h), (0, 0, 0)), plate, pl)
    img.paste(plate.convert('RGB'), (0, 0))

    d = ImageDraw.Draw(img)
    # 顶部阵营色带
    d.rectangle([0, 0, w, 5], fill=camp)
    # 主体与底板之间的分隔
    d.rectangle([0, plate_h - 2, w, plate_h], fill=shade(camp, 30))

    # 底板（比主体明显暗，两块才分得开）
    d.rectangle([0, plate_h, w, h], fill=shade(camp, -74))
    font = load_font(19)
    if font is not None:
        name = info.get('name', '')
        d.text((12, plate_h + 8), name, font=font, fill=(236, 236, 240))
        small = load_font(12)
        d.text((12, plate_h + 32), 'ID %d' % role['roleId'], font=small, fill=(176, 178, 188))
    else:
        d.text((12, plate_h + 12), str(role['roleId']), fill=(236, 236, 240))

    # 稀有度宝石
    rarity = info.get('rarity', 0)
    gx = w - 16
    for i in range(max(1, min(6, rarity if rarity > 0 else 1))):
        gx -= 11
        gem(d, gx, plate_h + 26, 5, RARITY_GEM.get(rarity, (110, 110, 118)))

    img = vignette(img.convert('RGB'), 0.34)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, w - 1, h - 1], outline=shade(camp, 40), width=2)
    return img


def render_role_icon(role, info, portrait, has_ai):
    """武将图标 128x128。"""
    size = 128
    camp = CAMP.get(info.get('camp'), CAMP['ANY'])
    face = focal_square(portrait.convert('RGB'), (size, size), 0.30)
    img = vignette(face, 0.40).convert('RGBA')
    d = ImageDraw.Draw(img)
    rarity = info.get('rarity', 0)
    d.rectangle([0, 0, size - 1, size - 1], outline=RARITY_GEM.get(rarity, (110, 110, 118)), width=3)
    return img.convert('RGB')


def render_role_battle(role, info, portrait, has_ai):
    """武将立绘 256x256（战场用，带地影与阵营底）。"""
    size = 256
    camp = CAMP.get(info.get('camp'), CAMP['ANY'])
    bg = radial_bg((size, size), camp)
    body = focal_square(portrait.convert('RGB'), (size, size), 0.30)
    shadow = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.ellipse([size * 0.20, size * 0.80, size * 0.80, size * 0.94], fill=(0, 0, 0, 110))
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=7))
    bg = bg.convert('RGBA')
    bg.alpha_composite(shadow)
    bg.alpha_composite(body.convert('RGBA'))
    img = vignette(bg.convert('RGB'), 0.42)
    d = ImageDraw.Draw(img)
    # 外圈阵营色 + 内圈稀有度色：稀有度在三个槽位里都要看得出来，
    # 只在卡面上画宝石的话，battle 与 icon 就分不出六星和杂兵。
    d.rectangle([0, 0, size - 1, size - 1], outline=shade(camp, 40), width=3)
    d.rectangle([3, 3, size - 4, size - 4],
                outline=RARITY_GEM.get(info.get('rarity', 0), (110, 110, 118)), width=1)
    return img


def render_skill_icon(skill, info, art, has_ai):
    """技能图标 96x96。"""
    size = 96
    effect = effect_type(info)
    kind, color = SKILL_GLYPH.get(effect, SKILL_GLYPH['DAMAGE'])
    color = tone_shift(color, info.get('type'))
    tile = vgrad((size, size), (38, 40, 48), (22, 23, 28)).convert('RGBA')
    if has_ai:
        tile.alpha_composite(cover(art.convert('RGB'), (size, size)).convert('RGBA'))
    else:
        # 底层辉光：纯符号贴在深底上像贴纸，加一层同色辉光才有"发着光"的感觉
        glow = skill_glyph(kind, (size, size), shade(color, -40))
        glow = glow.filter(ImageFilter.GaussianBlur(radius=size // 14))
        tile.alpha_composite(glow)
        tile.alpha_composite(skill_glyph(kind, (size, size), color))
    d = ImageDraw.Draw(tile)
    d.rectangle([0, 0, size - 1, size - 1], outline=shade(color, -10), width=2)
    return vignette(tile.convert('RGB'), 0.28)


def render_skill_effect(skill, info, art, has_ai):
    """技能特效 256x256：图标主体 + 放射光束。"""
    size = 256
    effect = effect_type(info)
    kind, color = SKILL_GLYPH.get(effect, SKILL_GLYPH['DAMAGE'])
    color = tone_shift(color, info.get('type'))
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # 放射光束
    import math
    cx = cy = size // 2
    for i in range(12):
        a = math.radians(i * 30 + 8)
        x2 = cx + math.cos(a) * size * 0.52
        y2 = cy + math.sin(a) * size * 0.52
        d.line([(cx, cy), (x2, y2)], fill=color + (46,), width=size // 22)
    img = img.filter(ImageFilter.GaussianBlur(radius=size // 40))

    core = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    if has_ai:
        core.alpha_composite(cover(art.convert('RGB'), (int(size * 0.72),) * 2, 0.5).convert('RGBA'))
    else:
        core.alpha_composite(skill_glyph(kind, (int(size * 0.72),) * 2, color))
    img.alpha_composite(core)
    out = vignette(img.convert('RGB'), 0.52)
    return out


# ---------------------------------------------------------------- 主流程

def sha256_of(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(65536), b''):
            h.update(chunk)
    return h.hexdigest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--mode', choices=['procedural', 'ai'], default='procedural')
    ap.add_argument('--ai-dir', default=None)
    ap.add_argument('--root', default=os.path.dirname(os.path.dirname(os.path.dirname(
        os.path.abspath(__file__)))))
    args = ap.parse_args()

    root = args.root
    bundles = os.path.join(root, 'app', 'assets', 'bundles')
    contract_path = os.path.join(root, 'doc', 'assets', 'content-asset-contract.provisional.json')
    formal_path = os.path.join(root, 'doc', 'assets', 'content-asset-contract.json')
    if not os.path.exists(contract_path) and os.path.exists(formal_path):
        contract_path = formal_path
    names_path = os.path.join(root, 'serve', 'build', 'art-names.json')
    if not os.path.exists(names_path):
        print('[art] 缺少 %s（先跑 build-art-prompts.cjs）' % names_path)
        return 2

    contract = json.load(open(contract_path, encoding='utf-8'))
    names = json.load(open(names_path, encoding='utf-8'))
    role_info = {r['id']: r for r in names['roles']}
    skill_info = {s['id']: s for s in names['skills']}

    source = 'ai' if args.mode == 'ai' else 'procedural'
    registry = {'version': contract.get('version'), 'source': source, 'mode': args.mode,
                'files': {},
                # 逐文件来源：一次 ai 模式渲染里可能只有部分槽位有 AI 主体图，
                # 其余仍是程序化灰模。manifest 必须按文件读，不能整批按 source 打标。
                'fileSources': {},
                # 身份键：同一把键下的图**本来就该一样**（同阵营同职业的剪影、
                # 同效果类型的图标）。校验脚本据此区分「合理的相同」与「误复制」。
                'keys': {}}

    # ---- 通用 fallback（角色圆 / 技能方）
    for slot, kind, wh in (('roleIcon', 'role', (128, 128)), ('roleCard', 'role', (256, 340)),
                           ('roleBattle', 'role', (256, 256)), ('skillIcon', 'skill', (96, 96)),
                           ('skillEffect', 'skill', (256, 256))):
        rel = contract['fallback'][slot]
        path = os.path.join(bundles, rel.replace('/', os.sep))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        img = Image.new('RGB', wh, (66, 67, 73))
        dd = ImageDraw.Draw(img)
        cx, cy = wh[0] // 2, wh[1] // 2
        rr = int(min(wh) * 0.22)
        if kind == 'role':
            dd.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=(198, 199, 205))
        else:
            dd.rectangle([cx - rr, cy - rr, cx + rr, cy + rr], outline=(198, 199, 205), width=3)
        dd.rectangle([0, 0, wh[0] - 1, wh[1] - 1], outline=(146, 147, 154), width=2)
        img.save(path)
        registry['files'][rel] = sha256_of(path)
        registry['fileSources'][rel] = 'procedural'
        registry['keys'][rel] = 'fallback:' + slot

    # ---- 武将
    for role in contract['roles']:
        info = role_info.get(role['roleId'], {})
        portrait, has_ai = role_portrait(role, info, args.ai_dir)
        rkey = 'role:%s:%s:%s:%s:%s' % (info.get('camp'), info.get('profession'),
                                             info.get('rarity'), info.get('roleType'),
                                             (role.get('roleId', 0) % 7))
        for slot, fn, size in (('icon', render_role_icon, (128, 128)),
                               ('card', render_role_card, (256, 340)),
                               ('battle', render_role_battle, (256, 256))):
            rel = role['assets'][slot]
            path = os.path.join(bundles, rel.replace('/', os.sep))
            os.makedirs(os.path.dirname(path), exist_ok=True)
            img = fn(role, info, portrait, has_ai)
            if img.size != size:
                img = img.resize(size, Image.LANCZOS)
            img.save(path)
            registry['files'][rel] = sha256_of(path)
            registry['fileSources'][rel] = 'ai' if has_ai else 'procedural'
            registry['keys'][rel] = rkey

    # ---- 技能
    for skill in contract['skills']:
        if not skill.get('stage1'):
            continue
        info = skill_info.get(skill['skillId'], {})
        art = None
        has_ai = False
        if args.ai_dir:
            p = os.path.join(args.ai_dir, 'skill-%d.png' % skill['skillId'])
            if os.path.exists(p):
                art = Image.open(p).convert('RGB')
                has_ai = True
        if art is None:
            effect = effect_type(info)
            kind, color = SKILL_GLYPH.get(effect, SKILL_GLYPH['DAMAGE'])
            color = tone_shift(color, info.get('type'))
            art = Image.new('RGB', (256, 256), (24, 25, 30))
            art = Image.alpha_composite(art.convert('RGBA'),
                                       skill_glyph(kind, (256, 256), color)).convert('RGB')
        skey = 'skill:%s:%s' % (effect_type(info), info.get('type'))
        for slot, fn, size in (('icon', render_skill_icon, (96, 96)),
                               ('effect', render_skill_effect, (256, 256))):
            rel = skill['assets'][slot]
            path = os.path.join(bundles, rel.replace('/', os.sep))
            os.makedirs(os.path.dirname(path), exist_ok=True)
            img = fn(skill, info, art, has_ai)
            if img.size != size:
                img = img.resize(size, Image.LANCZOS)
            img.save(path)
            registry['files'][rel] = sha256_of(path)
            registry['fileSources'][rel] = 'ai' if has_ai else 'procedural'
            registry['keys'][rel] = skey

    reg_path = os.path.join(root, 'doc', 'assets', 'art-registry.json')
    os.makedirs(os.path.dirname(reg_path), exist_ok=True)
    with open(reg_path, 'w', encoding='utf-8') as f:
        json.dump(registry, f, ensure_ascii=False, indent=2, sort_keys=True)
        f.write('\n')
    print('[art][OK] %s 模式：渲染 %d 个文件，清单 %s'
          % (source, len(registry['files']), os.path.relpath(reg_path, root)))
    return 0


if __name__ == '__main__':
    sys.exit(main())
