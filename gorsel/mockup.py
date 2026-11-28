"""Görsel Ajans — beyaz zeminde çekilmiş ürün fotoğrafından kanal mock-up'ları üretir.

Yapay zekâ kullanmaz (ücretsiz, tutarlı): beyaz zemini köşelerden taşma (flood fill) ile
temizler, ürünü kırpar ve marka şablonlarına yerleştirir.

  python3 gorsel/mockup.py --foto urun.jpg --ad "Ngrohëse doreze" --fiyat 30 --cikti cikti/gorsel/AKS-001 \
      [--eski-fiyat 35] [--bant "E RE" ] [--marka "Moto ERP"] [--renk "#e4572e"] [--alt "Pjesë dhe aksesorë"]

Üretilenler (kanal → dosya):
  temiz.png              şeffaf zeminli ürün (diğer işler için)
  kare.png    1080×1080  Instagram/Facebook gönderisi
  dikey.png   1080×1920  Instagram/TikTok hikâye ve reels kapağı
  katalog.jpg 1200×1200  WhatsApp/Meta katalog (Meta kuralı: düz beyaz zemin, yazı yok)
"""
import argparse
import json
import sys
from collections import deque
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

KOK = Path(__file__).resolve().parent
FONT = {"kalin": KOK / "fontlar/Inter-Bold.otf", "yari": KOK / "fontlar/Inter-SemiBold.otf", "normal": KOK / "fontlar/Inter-Regular.otf"}


class Durdur(Exception):
    pass


def renk(hex_: str):
    h = hex_.lstrip("#")
    if len(h) != 6:
        raise Durdur(f"Renk #rrggbb olmalı: {hex_}")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def font(tur: str, boyut: int):
    return ImageFont.truetype(str(FONT[tur]), boyut)


# ---------------------------------------------------------------- arka plan temizleme
def zemin_temizle(foto: Image.Image, tolerans: int = 28) -> Image.Image:
    """Kenarlardan başlayıp beyaza yakın, kenara BAĞLI pikselleri şeffaf yapar.
    Ürünün içindeki beyaz alanlar (kenara bağlı değilse) korunur."""
    img = ImageOps.exif_transpose(foto).convert("RGB")
    # Hız için 1600 px'e küçült
    img.thumbnail((1600, 1600))
    w, h = img.size
    px = img.load()
    # Zemin rengi: köşelerin ortalaması (tam beyaz olmayabilir)
    koseler = [px[2, 2], px[w - 3, 2], px[2, h - 3], px[w - 3, h - 3]]
    zr, zg, zb = (sum(k[i] for k in koseler) // 4 for i in range(3))
    if min(zr, zg, zb) < 170:
        raise Durdur("Zemin beyaz görünmüyor. Ürünü beyaz zeminde, iyi ışıkta çekin.")

    def zemin_mi(p):
        return abs(p[0] - zr) <= tolerans and abs(p[1] - zg) <= tolerans and abs(p[2] - zb) <= tolerans

    maske = bytearray(w * h)  # 1 = zemin
    kuyruk = deque()
    for x in range(w):
        kuyruk.extend(((x, 0), (x, h - 1)))
    for y in range(h):
        kuyruk.extend(((0, y), (w - 1, y)))
    while kuyruk:
        x, y = kuyruk.popleft()
        i = y * w + x
        if maske[i] or not zemin_mi(px[x, y]):
            continue
        maske[i] = 1
        if x > 0: kuyruk.append((x - 1, y))
        if x < w - 1: kuyruk.append((x + 1, y))
        if y > 0: kuyruk.append((x, y - 1))
        if y < h - 1: kuyruk.append((x, y + 1))

    alfa = Image.frombytes("L", (w, h), bytes(0 if m else 255 for m in maske))
    # Kenarları yumuşat, küçük gürültüyü temizle
    alfa = alfa.filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.GaussianBlur(1.2))
    kutu = alfa.point(lambda v: 255 if v > 40 else 0).getbbox()
    if not kutu:
        raise Durdur("Üründe nesne bulunamadı (fotoğraf tamamen beyaz mı?)")
    kx0, ky0, kx1, ky1 = kutu
    if (kx1 - kx0) * (ky1 - ky0) > 0.97 * w * h:
        raise Durdur("Ürün zeminden ayrılamadı: ürün kadrajı tamamen kaplıyor ya da zemin düz değil.")
    sonuc = img.convert("RGBA")
    sonuc.putalpha(alfa)
    return sonuc.crop(kutu)


# ---------------------------------------------------------------- çizim yardımcıları
def golge_ekle(tuval: Image.Image, urun: Image.Image, konum, yumusaklik=28, opaklik=70):
    golge = Image.new("RGBA", urun.size, (0, 0, 0, 0))
    a = urun.getchannel("A").point(lambda v: opaklik if v > 30 else 0)
    golge.putalpha(a)
    golge = golge.resize((urun.width, max(1, urun.height // 7)))
    katman = Image.new("RGBA", tuval.size, (0, 0, 0, 0))
    gx = konum[0]
    gy = konum[1] + urun.height - golge.height // 2
    katman.paste(golge, (gx, gy), golge)
    katman = katman.filter(ImageFilter.GaussianBlur(yumusaklik))
    tuval.alpha_composite(katman)


def yerlestir(tuval: Image.Image, urun: Image.Image, kutu, golge=True):
    """Ürünü kutu (x0,y0,x1,y1) içine oranını koruyarak ortalar."""
    x0, y0, x1, y1 = kutu
    u = urun.copy()
    u.thumbnail((x1 - x0, y1 - y0), Image.LANCZOS)
    konum = (x0 + (x1 - x0 - u.width) // 2, y0 + (y1 - y0 - u.height) // 2)
    if golge:
        golge_ekle(tuval, u, konum)
    tuval.alpha_composite(u, konum)


def metin_sigdir(ciz: ImageDraw.ImageDraw, metin: str, tur: str, boyut: int, genislik: int, min_boyut=28):
    """Metni genişliğe sığacak kadar küçültür; gerekirse iki satıra böler."""
    while boyut >= min_boyut:
        f = font(tur, boyut)
        if ciz.textlength(metin, font=f) <= genislik:
            return [metin], f
        kelimeler = metin.split()
        for i in range(len(kelimeler) - 1, 0, -1):
            s1, s2 = " ".join(kelimeler[:i]), " ".join(kelimeler[i:])
            if ciz.textlength(s1, font=f) <= genislik and ciz.textlength(s2, font=f) <= genislik:
                return [s1, s2], f
        boyut -= 4
    return [metin], font(tur, min_boyut)


def fiyat_yaz(f: float):
    return f"€{f:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".").replace(",00", "")


def zemin(boyut, vurgu):
    """Açık, sıcak bir degrade zemin + köşede marka rengi dairesi."""
    w, h = boyut
    t = Image.new("RGBA", boyut, (246, 244, 241, 255))
    d = ImageDraw.Draw(t)
    for y in range(h):
        k = int(10 * y / h)
        d.line([(0, y), (w, y)], fill=(246 - k, 244 - k, 241 - k, 255))
    daire = Image.new("RGBA", boyut, (0, 0, 0, 0))
    ImageDraw.Draw(daire).ellipse((int(w * 0.45), int(-h * 0.15), int(w * 1.35), int(h * 0.55)), fill=(*vurgu, 38))
    t.alpha_composite(daire.filter(ImageFilter.GaussianBlur(40)))
    return t


def fiyat_rozeti(t: Image.Image, merkez, fiyat: float | None, eski: float | None, vurgu, olcek=1.0):
    if fiyat is None:  # fiyat henüz girilmedi: rozet çizilmez
        return
    d = ImageDraw.Draw(t)
    f = font("kalin", int(64 * olcek))
    yazi = fiyat_yaz(fiyat)
    gw = d.textlength(yazi, font=f) + 70 * olcek
    gh = 110 * olcek
    x0, y0 = merkez[0] - gw / 2, merkez[1] - gh / 2
    d.rounded_rectangle((x0, y0, x0 + gw, y0 + gh), radius=gh / 2, fill=vurgu)
    d.text((merkez[0], merkez[1]), yazi, font=f, fill="white", anchor="mm")
    if eski and eski > fiyat:
        # Eski fiyat rozetin SOLUNDA, üstü çizili (ürün adıyla çakışmaz)
        fe = font("yari", int(44 * olcek))
        eyazi = fiyat_yaz(eski)
        ew = d.textlength(eyazi, font=fe)
        ex = x0 - 24 * olcek - ew / 2
        d.text((ex, merkez[1]), eyazi, font=fe, fill=(120, 120, 120), anchor="mm")
        d.line((ex - ew / 2, merkez[1], ex + ew / 2, merkez[1]), fill=(120, 120, 120), width=max(2, int(4 * olcek)))


def bant(t: Image.Image, metin: str, vurgu):
    d = ImageDraw.Draw(t)
    f = font("kalin", 40)
    w = d.textlength(metin.upper(), font=f) + 60
    d.rounded_rectangle((48, 48, 48 + w, 118), radius=14, fill=(20, 20, 24))
    d.text((48 + w / 2, 83), metin.upper(), font=f, fill="white", anchor="mm")


def alt_bilgi(t: Image.Image, marka: str, alt: str, vurgu, y):
    d = ImageDraw.Draw(t)
    w = t.width
    d.text((w / 2, y), marka, font=font("kalin", 40), fill=(20, 20, 24), anchor="mm")
    if alt:
        d.text((w / 2, y + 48), alt, font=font("normal", 28), fill=(90, 90, 96), anchor="mm")
    d.rectangle((w / 2 - 40, y - 46, w / 2 + 40, y - 40), fill=vurgu)


# ---------------------------------------------------------------- şablonlar
def ad_yaz(d: ImageDraw.ImageDraw, ad: str, boyut: int, genislik: int, alt_sinir: int, merkez_x: int):
    """Ürün adını alt sınırın hemen üstüne yazar; adın üst kenarını döndürür (yerleşim aşağıdan yukarı)."""
    satirlar, f = metin_sigdir(d, ad, "kalin", boyut, genislik)
    satir_h = f.size + 10
    ust = alt_sinir - satir_h * len(satirlar)
    for i, s_ in enumerate(satirlar):
        d.text((merkez_x, ust + satir_h * i + satir_h / 2), s_, font=f, fill=(20, 20, 24), anchor="mm")
    return ust


def kare(urun, ad, fiyat, eski, bant_metin, marka, alt, vurgu):
    t = zemin((1080, 1080), vurgu)
    d = ImageDraw.Draw(t)
    alt_bilgi(t, marka, alt, vurgu, 1000)          # en alt: marka (çizgi ~954)
    fiyat_rozeti(t, (540, 870), fiyat, eski, vurgu)  # rozet 815–925
    ad_ust = ad_yaz(d, ad, 64, 920, 795, 540)        # ad rozetin üstünde
    yerlestir(t, urun, (150, 140, 930, ad_ust - 30))
    if bant_metin:
        bant(t, bant_metin, vurgu)
    return t


def dikey(urun, ad, fiyat, eski, bant_metin, marka, alt, vurgu):
    t = zemin((1080, 1920), vurgu)
    d = ImageDraw.Draw(t)
    d.text((540, 200), marka, font=font("kalin", 52), fill=(20, 20, 24), anchor="mm")
    if alt:
        d.text((540, 262), alt, font=font("normal", 32), fill=(90, 90, 96), anchor="mm")
    # Alt %14 (y > 1650) hikâyede yanıt kutusu alanı: boş bırakılır
    fiyat_rozeti(t, (540, 1530), fiyat, eski, vurgu, olcek=1.25)
    ad_ust = ad_yaz(d, ad, 78, 940, 1430, 540)
    yerlestir(t, urun, (110, 330, 970, ad_ust - 50))
    if bant_metin:
        bant(t, bant_metin, vurgu)
    return t


def katalog(urun):
    """Meta/WhatsApp katalog: düz beyaz zemin, ürün ortada, yazı/logo YOK (Meta kuralı)."""
    t = Image.new("RGBA", (1200, 1200), (255, 255, 255, 255))
    yerlestir(t, urun, (120, 120, 1080, 1080), golge=False)
    return t.convert("RGB")


def cerceveli(ham: Image.Image) -> Image.Image:
    """Zemin temizlenemezse: fotoğrafın kendisi, en fazla 4:3 oranına kırpılmış, köşeleri yuvarlatılmış."""
    img = ImageOps.exif_transpose(ham).convert("RGB")
    w, h = img.size
    if w > h * 4 / 3:
        yeni = int(h * 4 / 3); img = img.crop(((w - yeni) // 2, 0, (w + yeni) // 2, h))
    elif h > w * 4 / 3:
        yeni = int(w * 4 / 3); img = img.crop((0, (h - yeni) // 2, w, (h + yeni) // 2))
    img.thumbnail((1400, 1400), Image.LANCZOS)
    maske = Image.new("L", img.size, 0)
    ImageDraw.Draw(maske).rounded_rectangle((0, 0, img.width - 1, img.height - 1), radius=max(12, img.width // 25), fill=255)
    sonuc = img.convert("RGBA")
    sonuc.putalpha(maske)
    return sonuc


def uret(foto: Path, cikti: Path, ad: str, fiyat: float | None, eski=None, bant_metin="", marka="Moto ERP", alt="", renk_hex="#e4572e"):
    vurgu = renk(renk_hex)
    with Image.open(foto) as ham:
        try:
            urun = zemin_temizle(ham)
        except Durdur as e:
            if "nesne bulunamadı" in str(e):
                raise
            print(f"UYARI: {e} Fotoğraf zemini temizlenmeden, çerçeveli kullanıldı.", file=sys.stderr)
            urun = cerceveli(ham)
    cikti.mkdir(parents=True, exist_ok=True)
    dosyalar = {}
    yol = cikti / "temiz.png"; urun.save(yol); dosyalar["temiz"] = str(yol)
    yol = cikti / "kare.png"; kare(urun, ad, fiyat, eski, bant_metin, marka, alt, vurgu).convert("RGB").save(yol, optimize=True); dosyalar["instagram_post"] = str(yol)
    yol = cikti / "dikey.png"; dikey(urun, ad, fiyat, eski, bant_metin, marka, alt, vurgu).convert("RGB").save(yol, optimize=True); dosyalar["instagram_story"] = str(yol)
    yol = cikti / "katalog.jpg"; katalog(urun).save(yol, quality=90); dosyalar["katalog"] = str(yol)
    return dosyalar


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="Beyaz zemin ürün fotoğrafından mock-up üretir")
    p.add_argument("--foto", required=True)
    p.add_argument("--ad", required=True, help="Görselde yazacak ürün adı (genelde Arnavutça)")
    p.add_argument("--fiyat", type=float, help="Yoksa fiyat rozeti çizilmez")
    p.add_argument("--eski-fiyat", type=float)
    p.add_argument("--bant", default="", help="Köşe bandı: ör. 'E RE' (yeni), '-20%'")
    p.add_argument("--marka", default="Moto ERP")
    p.add_argument("--alt", default="", help="Marka altı slogan")
    p.add_argument("--renk", default="#e4572e")
    p.add_argument("--cikti", required=True)
    a = p.parse_args()
    try:
        r = uret(Path(a.foto), Path(a.cikti), a.ad, a.fiyat, a.eski_fiyat, a.bant, a.marka, a.alt, a.renk)
    except Durdur as e:
        print(f"DURDU: {e}")
        sys.exit(2)
    print(json.dumps(r, ensure_ascii=False, indent=2))
