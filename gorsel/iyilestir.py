"""Görsel Ajans — küçük/bozuk ürün fotoğrafını panel ve katalog için düzenler.

Yapay zekâ kullanmaz (ücretsiz, ürünü değiştirmez; detay uydurmaz):
  1. Beyaz kenar boşluğunu kırpar; kenardaki tek tük kir/nokta kırpmayı bozmaz.
  2. Kirli beyaz zemini (JPEG lekesi, gri ton) saf beyaza çeker.
  3. Hafif JPEG blok yumuşatma + Lanczos ile büyütme + ölçülü keskinleştirme.
  4. Ürünü 1200×1200 beyaz kareye eşit boşlukla ortalar (tüm katalog aynı görünür).

  python3 gorsel/iyilestir.py --foto ham.jpg --cikti temiz.jpg [--boyut 1200] [--json]
"""
import argparse
import json
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageFilter, ImageOps

BEYAZ_ESIK = 232      # bu değerin altındaki piksel "ürün" sayılır
BOSLUK = 0.07         # karenin her kenarında bırakılan boşluk oranı
EN_FAZLA_BUYUTME = 3.0


class Durdur(Exception):
    pass


def icerik_kutusu(img: Image.Image) -> tuple[int, int, int, int]:
    """Ürünün kapladığı alan. Küçük, kopuk noktalar (tarama kiri) hesaba katılmaz."""
    # Renkli ama açık pikseller de ürün sayılsın: kanalların en küçüğü
    r, g, b = img.split()
    en_kucuk = ImageChops.darker(ImageChops.darker(r, g), b)
    maske = en_kucuk.point(lambda p: 255 if p < BEYAZ_ESIK else 0)
    temiz = maske.filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(5))
    kutu = temiz.getbbox() or maske.getbbox()
    if not kutu:
        raise Durdur("Fotoğrafta ürün bulunamadı (tamamen beyaz).")
    # Açma işlemi ince kenarları kesmiş olabilir: kutuyu biraz genişlet, gerçek maskeyle daralt
    pay = max(4, round(max(img.size) * 0.01))
    x0, y0, x1, y1 = kutu
    genis = (max(0, x0 - pay), max(0, y0 - pay), min(img.width, x1 + pay), min(img.height, y1 + pay))
    ic = maske.crop(genis).getbbox()
    return (genis[0] + ic[0], genis[1] + ic[1], genis[0] + ic[2], genis[1] + ic[3]) if ic else kutu


def zemini_beyazlat(img: Image.Image, alt: int = 240, ust: int = 252) -> Image.Image:
    """Neredeyse beyaz pikselleri yumuşak geçişle saf beyaza çeker (hale bırakmaz)."""
    r, g, b = img.split()
    en_kucuk = ImageChops.darker(ImageChops.darker(r, g), b)
    agirlik = en_kucuk.point(lambda p: 0 if p <= alt else 255 if p >= ust else round((p - alt) * 255 / (ust - alt)))
    return Image.composite(Image.new("RGB", img.size, "white"), img, agirlik)


def iyilestir(foto: Path, cikti: Path, boyut: int = 1200) -> dict:
    try:
        ham = ImageOps.exif_transpose(Image.open(foto))
    except Exception as e:  # noqa: BLE001
        raise Durdur(f"Fotoğraf açılamadı: {e}")
    if ham.mode in ("RGBA", "LA", "P"):
        ham = ham.convert("RGBA")
        zem = Image.new("RGBA", ham.size, "white")
        ham = Image.alpha_composite(zem, ham)
    img = ham.convert("RGB")
    ilk = img.size

    kutu = icerik_kutusu(img)
    img = img.crop(kutu)

    hedef = round(boyut * (1 - 2 * BOSLUK))
    olcek = min(hedef / img.width, hedef / img.height, EN_FAZLA_BUYUTME)
    if olcek > 1:
        # JPEG 8×8 blok izlerini büyütmeden önce çok hafif yumuşat, sonra büyüt ve keskinleştir
        img = img.filter(ImageFilter.GaussianBlur(0.6))
        img = img.resize((round(img.width * olcek), round(img.height * olcek)), Image.LANCZOS)
        img = img.filter(ImageFilter.UnsharpMask(radius=max(1.5, olcek * 0.9), percent=90, threshold=2))
    elif olcek < 1:
        img = img.resize((round(img.width * olcek), round(img.height * olcek)), Image.LANCZOS)
    img = zemini_beyazlat(img)

    tuval = Image.new("RGB", (boyut, boyut), "white")
    tuval.paste(img, ((boyut - img.width) // 2, (boyut - img.height) // 2))
    cikti.parent.mkdir(parents=True, exist_ok=True)
    tuval.save(cikti, "JPEG", quality=90, subsampling=0, optimize=True, progressive=True)
    return {"cikti": str(cikti), "ilk_boyut": list(ilk), "urun_boyut": [img.width, img.height], "buyutme": round(olcek, 2),
            "dusuk_cozunurluk": max(kutu[2] - kutu[0], kutu[3] - kutu[1]) < 500}


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--foto", required=True, type=Path)
    a.add_argument("--cikti", required=True, type=Path)
    a.add_argument("--boyut", type=int, default=1200)
    a.add_argument("--json", action="store_true")
    g = a.parse_args()
    try:
        s = iyilestir(g.foto, g.cikti, g.boyut)
    except Durdur as e:
        print(f"DURDU: {e}", file=sys.stderr)
        sys.exit(2)
    print(json.dumps(s, ensure_ascii=False) if g.json else f"{s['cikti']} ({s['ilk_boyut'][0]}×{s['ilk_boyut'][1]} → {g.boyut}×{g.boyut}, büyütme ×{s['buyutme']})")


if __name__ == "__main__":
    main()
