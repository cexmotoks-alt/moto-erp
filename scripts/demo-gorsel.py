"""Demo için beyaz zeminli sahte ürün fotoğrafları üretir (gerçek ürün değildir).
Kullanım: python3 scripts/demo-gorsel.py <klasör> <ad1> <ad2> ...
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw

RENKLER = [(228, 87, 46), (40, 40, 48), (31, 138, 76), (52, 101, 164), (168, 107, 0), (120, 60, 140)]


def ciz(yol: Path, i: int):
    img = Image.new("RGB", (1200, 1200), (255, 255, 255))
    d = ImageDraw.Draw(img)
    r = RENKLER[i % len(RENKLER)]
    sekil = i % 3
    if sekil == 0:      # kask benzeri
        d.ellipse((300, 260, 900, 860), fill=r)
        d.rectangle((300, 560, 900, 860), fill=(255, 255, 255))
        d.rectangle((330, 520, 870, 600), fill=(30, 30, 30))
    elif sekil == 1:    # kutu/parça
        d.rounded_rectangle((330, 380, 870, 820), radius=40, fill=r)
        d.ellipse((480, 500, 720, 740), fill=(235, 235, 235))
    else:               # kayış/halka
        d.ellipse((280, 280, 920, 920), outline=r, width=90)
    d.ellipse((350, 900, 850, 960), fill=(238, 238, 238))  # gölge
    img.save(yol, "JPEG", quality=88)


if __name__ == "__main__":
    klasor = Path(sys.argv[1])
    klasor.mkdir(parents=True, exist_ok=True)
    for i, ad in enumerate(sys.argv[2:]):
        ciz(klasor / f"{ad}.jpg", i)
