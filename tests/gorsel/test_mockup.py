"""Görsel Ajans mock-up testleri: python3 -m unittest discover -s tests/gorsel"""
import random
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "gorsel"))
import mockup  # noqa: E402


def gercekci_foto(yol: Path, zemin=(244, 243, 240)):
    """Gerçek çekime benzer: kirli beyaz zemin, kenarlara doğru kararma, gürültü,
    yumuşak gölge, ürünün İÇİNDE beyaz parlama ve beyaz yazı."""
    w, h = 1600, 1200
    img = Image.new("RGB", (w, h), zemin)
    d = ImageDraw.Draw(img)
    for r in range(0, 600, 4):  # vinyet
        k = int(14 * r / 600)
        d.ellipse((w / 2 - 1100 + r, h / 2 - 900 + r, w / 2 + 1100 - r, h / 2 + 900 - r), outline=tuple(c - 14 + k for c in zemin), width=6)
    golge = Image.new("L", (w, h), 0)
    ImageDraw.Draw(golge).ellipse((520, 860, 1080, 930), fill=40)
    img.paste((205, 205, 205), mask=golge.filter(ImageFilter.GaussianBlur(25)))
    d.rounded_rectangle((560, 320, 1040, 880), radius=60, fill=(35, 35, 40))
    d.ellipse((700, 420, 900, 620), fill=(250, 250, 250))       # ürün içinde beyaz alan (korunmalı)
    d.text((640, 760), "12V", fill=(255, 255, 255))
    px = img.load()
    rnd = random.Random(1)
    for _ in range(40000):
        x, y = rnd.randrange(w), rnd.randrange(h)
        p = px[x, y]
        n = rnd.randint(-4, 4)
        px[x, y] = tuple(max(0, min(255, c + n)) for c in p)
    img.save(yol, quality=90)


class Mockup(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp())
        self.foto = self.d / "foto.jpg"
        gercekci_foto(self.foto)

    def test_zemin_temizlenir_urun_ici_beyaz_korunur(self):
        with Image.open(self.foto) as f:
            u = mockup.zemin_temizle(f)
        # Kırpılan ürün yaklaşık ürün kutusu boyutunda olmalı (480×560 ölçek 1600→1600)
        self.assertLess(u.width, 600)
        self.assertLess(u.height, 700)
        a = u.getchannel("A")
        # Ürünün ortasındaki beyaz daire şeffaf OLMAMALI (kenara bağlı değil)
        orta = (u.width // 2, int(u.height * 0.35))
        self.assertGreater(a.getpixel(orta), 200)
        # Köşe şeffaf olmalı (yuvarlatılmış köşe dışı)
        self.assertLess(a.getpixel((1, 1)), 60)

    def test_kanal_olculeri(self):
        r = mockup.uret(self.foto, self.d / "c", "Ngrohëse doreze", 30, 35, "E RE")
        beklenen = {"instagram_post": (1080, 1080), "instagram_story": (1080, 1920), "katalog": (1200, 1200)}
        for k, boyut in beklenen.items():
            with Image.open(r[k]) as im:
                self.assertEqual(im.size, boyut, k)
        with Image.open(r["katalog"]) as im:  # Meta kuralı: kenarlar düz beyaz
            self.assertEqual(im.getpixel((5, 5)), (255, 255, 255))

    def test_beyaz_olmayan_zemin_cerceveli_kullanilir(self):
        koyu = self.d / "koyu.jpg"
        Image.new("RGB", (800, 800), (60, 60, 60)).save(koyu)
        r = mockup.uret(koyu, self.d / "x", "a", 1)
        self.assertEqual(set(r), {"temiz", "instagram_post", "instagram_story", "katalog"})

    def test_fiyatsiz_mockup_uretilir(self):
        koyu = self.d / "koyu2.jpg"
        Image.new("RGB", (800, 600), (60, 60, 60)).save(koyu)
        r = mockup.uret(koyu, self.d / "y", "a", None)
        with Image.open(r["instagram_post"]) as im:
            self.assertEqual(im.size, (1080, 1080))

    def test_bos_fotograf_durdurur(self):
        bos = self.d / "bos.jpg"
        Image.new("RGB", (800, 800), (255, 255, 255)).save(bos)
        with self.assertRaises(mockup.Durdur):
            mockup.uret(bos, self.d / "y", "a", 1)

    def test_uzun_ad_tasmaz(self):
        r = mockup.uret(self.foto, self.d / "z", "Variator i përparmë komplet GY6 150 me rrota dhe bosht", 35)
        self.assertTrue(Path(r["instagram_post"]).exists())


if __name__ == "__main__":
    unittest.main()
