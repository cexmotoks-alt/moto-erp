import { describe, expect, it } from "vitest";
import { icerikDenetle, satisDenetle, sonuc } from "./denetim";

const kalem = { kod: "AKS-001", ad: "Elcik Isıtma", aktif: true, depo: 10, adet: 2, fiyat_eur: 30, liste_fiyat_eur: 30, ortalama_maliyet_eur: 13.7 };

describe("satış denetimi", () => {
  it("normal satış geçer", () => expect(sonuc(satisDenetle([kalem], { tur: "pesin", toplam_eur: 60 }))).toBe("GEÇTİ"));
  it("stok yetmezse kalır", () => expect(sonuc(satisDenetle([{ ...kalem, adet: 11 }], { tur: "pesin", toplam_eur: 330 }))).toBe("KALDI"));
  it("maliyet altı fiyat kalır", () => expect(satisDenetle([{ ...kalem, fiyat_eur: 10 }], { tur: "pesin", toplam_eur: 20 }).map((b) => b.mesaj).join()).toMatch(/zararına/));
  it("liste fiyatından çok farklıysa uyarır ama geçer", () => {
    const b = satisDenetle([{ ...kalem, fiyat_eur: 20 }], { tur: "pesin", toplam_eur: 40 });
    expect(sonuc(b)).toBe("GEÇTİ");
    expect(b[0].seviye).toBe("UYARI");
  });
  it("konsinye satışta bayideki stok sayılır", () => {
    expect(sonuc(satisDenetle([{ ...kalem, depo: 0, konsinye_bayide: 3 }], { tur: "konsinye_satis", toplam_eur: 60 }))).toBe("GEÇTİ");
    expect(sonuc(satisDenetle([{ ...kalem, depo: 99, konsinye_bayide: 1 }], { tur: "konsinye_satis", toplam_eur: 60 }))).toBe("KALDI");
  });
  it("aktif olmayan ürün kalır", () => expect(sonuc(satisDenetle([{ ...kalem, aktif: false }], { tur: "pesin", toplam_eur: 60 }))).toBe("KALDI"));
});

describe("içerik denetimi", () => {
  const urun = { liste_fiyat_eur: 30, aktif: true, stok: 5 };
  it("doğru fiyatlı metin geçer", () => expect(sonuc(icerikDenetle({ kanal: "instagram_post", dil: "sq", metin: "Ngrohëse doreze vetëm 30 € 🔥" }, urun))).toBe("GEÇTİ"));
  it("yanlış fiyat kalır", () => expect(sonuc(icerikDenetle({ kanal: "instagram_post", dil: "sq", metin: "Vetëm 25€!" }, urun))).toBe("KALDI"));
  it("story sınırı aşılırsa kalır", () => expect(sonuc(icerikDenetle({ kanal: "instagram_story", dil: "sq", metin: "x".repeat(300) }, urun))).toBe("KALDI"));
  it("doğrulanmamış iddia uyarır", () => expect(icerikDenetle({ kanal: "tiktok", dil: "tr", metin: "Garantili ve orijinal ürün" }, urun).filter((b) => b.seviye === "UYARI").length).toBe(2));
  it("satışta olmayan ürün içeriği kalır", () => expect(sonuc(icerikDenetle({ kanal: "tiktok", dil: "tr", metin: "Yeni ürün" }, { ...urun, aktif: false }))).toBe("KALDI"));
});
