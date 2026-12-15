from PIL import Image, ImageDraw, ImageFilter
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "assets"
size = 512
scale = 4
w = size * scale
img = Image.new("RGBA", (w, w), (0, 0, 0, 0))

# Soft teal halo
halo = Image.new("RGBA", (w, w), (0, 0, 0, 0))
hd = ImageDraw.Draw(halo)
hd.ellipse((22*scale, 22*scale, (size-22)*scale, (size-22)*scale), fill=(104, 228, 196, 64))
halo = halo.filter(ImageFilter.GaussianBlur(28*scale))
img.alpha_composite(halo)

# Main dark glass circle
d = ImageDraw.Draw(img)
margin = 30 * scale
d.ellipse((margin, margin, w-margin, w-margin), fill=(11, 17, 27, 255))
d.ellipse((margin, margin, w-margin, w-margin), outline=(154, 246, 226, 85), width=2*scale)
# subtle top-left gloss
gloss = Image.new("RGBA", (w, w), (0, 0, 0, 0))
gd = ImageDraw.Draw(gloss)
gd.ellipse((margin+8*scale, margin+8*scale, w-margin-8*scale, w-margin-8*scale), fill=(104, 228, 196, 28))
gloss = gloss.filter(ImageFilter.GaussianBlur(20*scale))
mask = Image.new("L", (w, w), 0)
md = ImageDraw.Draw(mask)
md.ellipse((margin, margin, w-margin, w-margin), fill=255)
img = Image.composite(Image.alpha_composite(img, gloss), img, mask)

# Waveform bars
d = ImageDraw.Draw(img)
cx = w / 2
bars = [(-72, 76), (-38, 140), (0, 208), (38, 132), (72, 64)]
for dx, h in bars:
    x = cx + dx*scale
    half_h = h*scale/2
    width = 22*scale
    d.rounded_rectangle((x-width/2, w/2-half_h, x+width/2, w/2+half_h), radius=width/2, fill=(132, 244, 222, 245))

# Status dot
dot_r = 18*scale
dot_x = w - margin - 38*scale
dot_y = w - margin - 38*scale
d.ellipse((dot_x-dot_r, dot_y-dot_r, dot_x+dot_r, dot_y+dot_r), fill=(104, 228, 196, 255))

final = img.resize((size, size), Image.Resampling.LANCZOS)
final.save(OUT / "fuyi.png")
final.save(OUT / "fuyi.ico", sizes=[(256,256),(128,128),(64,64),(48,48),(32,32),(16,16)])
print("wrote", OUT / "fuyi.png", OUT / "fuyi.ico")

