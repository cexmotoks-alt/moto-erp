"""Görsel iyileştirme testleri: python3 -m unittest discover -s tests/gorsel"""
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "gorsel"))
import iyilestir  # noqa: E402


def kucuk_foto(yol: Path):
    """Katalogdan kesilmiş gibi: 300×180, düzensiz beyaz kenar, kenarda tek kir noktası, kirli zemin."""
    img = Image.new("RGB", (300, 180), (247, 247, 245))
    d = ImageDraw.Draw(img)
    d.rectangle((40, 30, 200, 150), fill=(30, 30, 30))
    d.rectangle((60, 60, 180, 90), fill=(220, 40, 30))
    d.point((295, 175), fill=(0, 0, 0))  # tarama kiri
    img.save(yol, quality=60)


class IyilestirTest(unittest.TestCase):
    def setUp(self):
        self.k = Path(tempfile.mkdtemp())
        self.foto = self.k / "ham.jpg"
        kucuk_foto(self.foto)

    def test_kare_beyaz_ve_ortali(self):
        s = iyilestir.iyilestir(self.foto, self.k / "temiz.jpg", 1200)
        img = Image.open(self.k / "temiz.jpg").convert("RGB")
        self.assertEqual(img.size, (1200, 1200))
        for kose in [(0, 0), (1199, 0), (0, 1199), (1199, 1199)]:
            self.assertGreaterEqual(min(img.getpixel(kose)), 250, "zemin saf beyaza çekilmeli")
        # kir noktası kırpmayı bozmamalı: ürün (160×120) yatayda karenin %86'sını doldurur ve ortalanır
        x0, y0, x1, y1 = Image.eval(img.convert("L"), lambda p: 255 if p < 200 else 0).getbbox()
        self.assertAlmostEqual((x0 + x1) / 2, 600, delta=15)
        self.assertAlmostEqual((y0 + y1) / 2, 600, delta=15)
        self.assertLessEqual(s["buyutme"], iyilestir.EN_FAZLA_BUYUTME)
        self.assertTrue(s["dusuk_cozunurluk"])

    def test_renk_korunur(self):
        iyilestir.iyilestir(self.foto, self.k / "temiz.jpg", 1200)
        r, g, b = Image.open(self.k / "temiz.jpg").convert("RGB").getpixel((600, 560))
        self.assertGreater(r, 170); self.assertLess(g, 90)

    def test_bos_foto_durur(self):
        Image.new("RGB", (100, 100), "white").save(self.k / "bos.jpg")
        with self.assertRaises(iyilestir.Durdur):
            iyilestir.iyilestir(self.k / "bos.jpg", self.k / "x.jpg")


if __name__ == "__main__":
    unittest.main()
