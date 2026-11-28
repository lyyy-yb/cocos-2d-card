#!/usr/bin/env python3
"""UI 框架层素材渲染（简约国漫，ART-STYLE §7）。PIL 程序化绘制，可复现，零 AI。
用法：python tools/asset-pipeline/ui-render.py --out app/assets/bundles/ui/atlas
全部 2x 输出；再由 Cocos sliced 九宫格引用。"""
import argparse, os
from PIL import Image, ImageDraw

# ART-STYLE §7.1 色板
INK_TOP=(35,45,54); INK_BOT=(27,36,44); PAGE=(20,25,31)
JADE=(79,168,160); GOLD=(212,176,106); GRAY=(85,92,99); RED=(226,72,60)
WHITE=(255,255,255); RARITY={'r0':(107,115,123),'r4':(79,168,160),'r5':(212,176,106),'r6':(154,110,212)}

def vgrad(w,h,top,bot):
    im=Image.new('RGB',(w,h)); d=ImageDraw.Draw(im)
    for y in range(h):
        t=y/(h-1)
        d.line([(0,y),(w,y)],fill=tuple(int(top[i]+(bot[i]-top[i])*t) for i in range(3)))
    return im

def rrect(d,box,r,outline=None,width=0,fill=None):
    d.rounded_rectangle(box,radius=r,outline=outline,width=width,fill=fill)

def highlight(im,ratio=0.10,alpha=15):
    """顶部一道白 6% 高光条（圆角内）。"""
    w,h=im.size; ov=Image.new('RGBA',(w,h),(0,0,0,0)); d=ImageDraw.Draw(ov)
    d.rounded_rectangle([6,6,w-6,int(h*ratio)],radius=14,fill=(255,255,255,alpha))
    im.paste(Image.alpha_composite(im.convert('RGBA'),ov).convert('RGB'),(0,0))
    return im

def panel(w,h,outline,accent_line=None,name=''):
    im=vgrad(w,h,INK_TOP,INK_BOT)
    d=ImageDraw.Draw(im)
    rrect(d,[6,6,w-6,h-6],24,outline=outline,width=4)
    if accent_line:  # 顶部金线
        d.line([(40,26),(w-40,26)],fill=GOLD,width=4)
    return im

def button(kind,w=480,h=160):
    im=Image.new('RGB',(w,h)); d=ImageDraw.Draw(im)
    if kind=='primary':
        d.rounded_rectangle([4,4,w-4,h-4],radius=24,fill=GOLD,outline=(240,214,160),width=3)
        d.rounded_rectangle([12,10,w-12,int(h*0.42)],radius=16,fill=(228,196,130))
    elif kind=='normal':
        d.rounded_rectangle([4,4,w-4,h-4],radius=24,fill=(32,42,52),outline=JADE,width=3)
        d.rounded_rectangle([12,10,w-12,int(h*0.42)],radius=16,fill=(44,58,70))
    else:
        d.rounded_rectangle([4,4,w-4,h-4],radius=24,fill=(60,66,72),outline=GRAY,width=3)
    return im

def card_frame(tag,w=400,h=560):
    col=RARITY[tag]
    im=vgrad(w,h,INK_TOP,(23,30,38)); d=ImageDraw.Draw(im)
    rrect(d,[6,6,w-6,h-6],24,outline=col,width=6)
    d.rectangle([6,6,w-6,40],fill=col)          # 顶部稀有度色带
    d.rectangle([14,34,w-14,40],fill=(20,25,31)) # 色带下缘切线
    d.line([(20,60),(w-20,60)],fill=col,width=2) # 内框装饰线
    return im

def badge():
    im=Image.new('RGB',(80,80),(32,42,52)); d=ImageDraw.Draw(im)
    d.rounded_rectangle([2,2,78,78],radius=20,outline=JADE,width=3)
    return im

def red_dot():
    im=Image.new('RGB',(48,48),RED); d=ImageDraw.Draw(im)
    d.ellipse([2,2,46,46],fill=RED,outline=WHITE,width=3)
    return im

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--out',default='app/assets/bundles/ui/atlas')
    a=ap.parse_args(); out=a.out; os.makedirs(out,exist_ok=True)
    emit={
      'panel-main':  panel(1500,1800,JADE,GOLD),
      'panel-dialog':panel(1240,880,JADE,None),
      'btn-primary': button('primary'), 'btn-normal': button('normal'), 'btn-disabled': button('disabled'),
      'hud-bar':     highlight(vgrad(1500,240,INK_TOP,INK_BOT)), 'tabbar': highlight(vgrad(1500,280,INK_TOP,INK_BOT)),
      'texture-plain':vgrad(512,512,(26,33,40),(24,31,38)),
      'badge-slot':  badge(), 'red-dot': red_dot(),
      'title-bar':   panel(800,120,JADE,GOLD),
    }
    for tag,col in RARITY.items(): emit[f'card-{tag}']=card_frame(tag)
    for name,im in emit.items():
        im.save(os.path.join(out,f'{name}.png'))
    print(f'[ui-render] {len(emit)} 张程序化素材 → {out}')
if __name__=='__main__': main()
