import { describe, expect, it } from "vitest";
import { bayiFiyati, Durdur, gelmisMaliyet, marjHesapla, masrafPaylastir, ortalamaMaliyet, satisFiyati } from "./maliyet";
import { siparisOnHesap } from "./on-hesap";

const kurlar = { TRY: 50, USD: 1.1 };

describe("gelmiş maliyet (eski siparis_kontrol testleriyle aynı)", () => {
  it("100 USD, TR menşe, KDV açık: navlun %8, banka %1, KDV %18", () => {
    const m = gelmisMaliyet({ birimFiyat: 10, para: "USD", adet: 10, mense: "TR", kurlar, parametreler: { kdvUygula: true } });
    const mal = 100 / 1.1;
    const toplam = mal + mal * 0.08 + mal * 0.01 + (mal + mal * 0.08) * 0.18;
    expect(m.toplam).toBeCloseTo(toplam, 6);
    expect(m.tahminler.join(" ")).toMatch(/TAHMİN/);
  });

  it("KDV kapalıyken KDV eklenmez, Çin için uyarı verir", () => {
    const m = gelmisMaliyet({ birimFiyat: 2.1, para: "USD", adet: 50, mense: "CN", kurlar });
    expect(m.kdv).toBe(0);
    expect(m.uyarilar.join(" ")).toMatch(/KDV EKLENMEDİ/);
  });

  it("kur yoksa durur", () => {
    expect(() => gelmisMaliyet({ birimFiyat: 1, para: "CNY", adet: 1, mense: "CN", kurlar })).toThrow(Durdur);
    expect(() => gelmisMaliyet({ birimFiyat: 1, para: "CNY", adet: 1, mense: "CN", kurlar })).toThrow(/CNY kuru yok/);
  });

  it("belge gerektiren kategoride hukuk uyarısı", () => {
    const m = gelmisMaliyet({ birimFiyat: 1, para: "EUR", adet: 1, mense: "CN", kurlar, parametreler: { belgeGerekli: true } });
    expect(m.uyarilar.join(" ")).toMatch(/HUKUK TEYİDİ YOK/);
  });
});

describe("masraf paylaştırma (veritabanı mal_kabul ile aynı)", () => {
  it("tek sipariş: 10×10 €, 8 geldi, masraf 21 → 15,125 €", () => {
    const [k] = masrafPaylastir([{ id: "a", adet: 10, gelen: 8, birimFiyat: 10, para: "EUR", kur: 1 }], 21);
    expect(k.birimMaliyetEur).toBeCloseTo(15.125, 6);
    expect(k.eksik).toBe(2);
  });

  it("karma sevkiyat değer payı: A 3,00 €, B 11,25 €", () => {
    const r = masrafPaylastir([
      { id: "A", adet: 10, birimFiyat: 100, para: "TRY", kur: 50 },
      { id: "B", adet: 10, gelen: 8, birimFiyat: 300, para: "TRY", kur: 50 },
    ], 40);
    expect(r[0].birimMaliyetEur).toBeCloseTo(3, 6);
    expect(r[1].birimMaliyetEur).toBeCloseTo(11.25, 6);
  });
});

describe("fiyat ve marj", () => {
  it("satış fiyatı ve marj birbirinin tersi", () => {
    const f = satisFiyati(8.4, 0.35);
    expect(f).toBeCloseTo(12.923, 3);
    expect(marjHesapla(f, 8.4)).toBeCloseTo(0.35, 6);
    expect(() => satisFiyati(1, 1)).toThrow(Durdur);
  });
  it("ortalama maliyet ve bayi fiyatı", () => {
    expect(ortalamaMaliyet([{ adet: 10, birimMaliyetEur: 1 }, { adet: 30, birimMaliyetEur: 2 }])).toBeCloseTo(1.75, 6);
    expect(bayiFiyati(30, 0.2)).toBe(24);
  });
});

describe("sipariş ön-hesap", () => {
  const temel = { birimFiyat: 10, para: "EUR" as const, adet: 10, mense: "TR" as const, kurlar, acikAlacakEur: 0, bugun: "2026-11-28" };
  it("kasa eksiye düşerse uyarır; yaklaşan ödeme düşülür", () => {
    const r = siparisOnHesap({ ...temel, kasa: { EUR: 150 }, odemeler: [{ kod: "ODE-0001", alacakli: "Kira", tutar: 60, para: "EUR", vade: "2026-12-05" }] });
    expect(r.yaklasanOdemelerEur).toBe(60);
    expect(r.odemeSonrasiKasaEur).toBeLessThan(0);
    expect(r.uyarilar.join(" ")).toMatch(/EKSİYE/);
  });
  it("ödeme verisi yoksa söyler; TL kasa kurla çevrilir", () => {
    const r = siparisOnHesap({ ...temel, kasa: { TRY: 50000 }, odemeler: [] });
    expect(r.kasaEur).toBe(1000);
    expect(r.uyarilar.join(" ")).toMatch(/ÖDEME VERİSİ YOK/);
  });
});
