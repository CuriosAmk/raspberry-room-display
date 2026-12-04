"""Create deterministic, independently drawn test fixtures (not production demo data)."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
import random

ROOT = Path(__file__).resolve().parent / "fixtures"
ROOT.mkdir(exist_ok=True)
random.seed(42)
W, H = 1200, 900


def floor_background():
    # Matte floor with low-contrast grain, similar to a real overhead phone photograph.
    image = Image.new("RGB", (W, H), (190, 174, 151))
    pixels = image.load()
    for y in range(H):
        for x in range(W):
            grain = int(5 * __import__('math').sin(y / 23) + random.gauss(0, 2.1))
            pixels[x, y] = tuple(max(0, min(255, c + grain)) for c in (190, 174, 151))
    draw = ImageDraw.Draw(image)
    for y in range(0, H, 150):
        draw.line((0, y, W, y + 3), fill=(175, 159, 137), width=2)
    return image


im = floor_background()

def shirt(box, color, hood=False, jacket=False):
    x, y, w, h = box
    layer = Image.new("RGBA", (W, H))
    dr = ImageDraw.Draw(layer)
    pts = [(x+.30*w,y+.10*h),(x+.42*w,y),(x+.58*w,y),(x+.70*w,y+.10*h),
           (x+.83*w,y+.13*h),(x+w,y+.40*h),(x+.83*w,y+.50*h),(x+.72*w,y+.34*h),
           (x+.74*w,y+h),(x+.26*w,y+h),(x+.28*w,y+.34*h),(x+.17*w,y+.50*h),
           (x,y+.40*h),(x+.17*w,y+.13*h)]
    dr.polygon(pts, fill=color+(255,))
    if jacket:
        dr.line((x+.5*w,y+.08*h,x+.5*w,y+h), fill=tuple(max(0,c-35) for c in color)+(255,), width=5)
        dr.line((x+.3*w,y+.65*h,x+.43*w,y+.65*h), fill=tuple(max(0,c-25) for c in color)+(255,), width=4)
        dr.line((x+.57*w,y+.65*h,x+.7*w,y+.65*h), fill=tuple(max(0,c-25) for c in color)+(255,), width=4)
    else:
        dr.arc((x+.40*w,y-.01*h,x+.60*w,y+.15*h),0,180,fill=tuple(max(0,c-30) for c in color)+(255,),width=5)
    if hood:
        dr.pieslice((x+.35*w,y-.11*h,x+.65*w,y+.18*h),180,360,fill=color+(255,))
        dr.arc((x+.38*w,y-.07*h,x+.62*w,y+.13*h),180,360,fill=tuple(max(0,c-30) for c in color)+(255,),width=4)
    # Quiet fabric seams create a photographic rather than flat icon texture.
    for yy in range(int(y+.2*h),int(y+h),12):
        dr.line((x+.3*w,yy,x+.7*w,yy), fill=tuple(min(255,c+3) for c in color)+(70,), width=1)
    im.paste(layer,(0,0),layer)

def trousers(box, color):
    x,y,w,h=box
    layer=Image.new("RGBA",(W,H)); dr=ImageDraw.Draw(layer)
    pts=[(x+.1*w,y),(x+.9*w,y),(x+.86*w,y+.18*h),(x+.78*w,y+h),
         (x+.53*w,y+h),(x+.49*w,y+.35*h),(x+.44*w,y+h),(x+.16*w,y+h),(x+.13*w,y+.2*h)]
    dr.polygon(pts,fill=color+(255,))
    dr.line((x+.1*w,y+.08*h,x+.9*w,y+.08*h),fill=tuple(max(0,c-30) for c in color)+(255,),width=5)
    dr.line((x+.5*w,y+.08*h,x+.49*w,y+.35*h),fill=tuple(max(0,c-25) for c in color)+(255,),width=3)
    for yy in range(int(y+.2*h),int(y+h),15):
        dr.line((x+.18*w,yy,x+.8*w,yy),fill=tuple(min(255,c+3) for c in color)+(70,),width=1)
    im.paste(layer,(0,0),layer)

shirt((60,80,275,300),(37,65,87))
trousers((450,60,230,390),(55,58,61))
shirt((830,105,290,320),(75,91,63),hood=True)
shirt((65,525,310,300),(139,72,52),jacket=True)
trousers((505,500,240,350),(151,138,111))
shirt((870,520,245,285),(102,72,117))
im.save(ROOT / "multi-clothes.jpg",quality=94)

# Two independent one-garment photos exercise the multi-file picker path.
im = floor_background()
shirt((390,125,420,650),(37,65,87))
im.save(ROOT / "single-tshirt.jpg", quality=94)
im = floor_background()
trousers((400,100,400,720),(55,58,61))
im.save(ROOT / "single-jeans.jpg", quality=94)

# A separate style reference with a clear warm/neutral palette.
ref=Image.new("RGB",(700,850),(223,216,203)); rd=ImageDraw.Draw(ref)
rd.rectangle((100,80,600,770),fill=(224,218,207))
rd.polygon([(230,170),(310,120),(390,120),(470,170),(530,370),(440,410),(415,315),(420,480),(280,480),(285,315),(260,410),(170,370)],fill=(70,75,65))
rd.polygon([(275,480),(425,480),(455,760),(360,760),(350,550),(335,760),(245,760)],fill=(111,82,61))
ref.save(ROOT / "style-reference.jpg",quality=92)
print(ROOT / "multi-clothes.jpg")
